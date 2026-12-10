/**
 * Wallet address screening client.
 *
 * On wallet connect (and on the `?account=` view-as path), `useAddressScreening`
 * calls this against a Cloudflare Worker that lives in a SEPARATE repo. This module
 * is the single source of truth for the request/response contract — change it here
 * if the worker changes.
 *
 * Contract:
 *   Request:  POST ${VITE_SCREENING_ENDPOINT}  (JSON body { address: <lowercased-addr> })
 *   Response: 200 { flagged: boolean }   // true = on the list; threat detail is not exposed
 *
 * "Allowed" means strictly `flagged === false`. Everything else is BLOCKED
 * (fail-closed): `flagged === true` resolves to `false`, and a missing or invalid
 * endpoint, non-2xx, malformed body, network error or timeout rejects. The caller
 * blocks on any rejection. There is deliberately no path where an error or
 * unexpected shape lets a wallet through.
 *
 * The worker gates abuse with a CORS Origin allowlist + per-IP rate limiting, so the
 * app's origin must be allowlisted on the worker side (else requests fail closed).
 */
import { SCREENING_URL } from '../../envVars';

export const SCREENING_TIMEOUT_MS = 10_000;

/** A screening failure. Network errors and aborts by the caller's signal are rethrown as they are. */
export class ScreeningError extends Error {
  kind: 'config' | 'http' | 'malformed' | 'timeout';

  constructor(kind: ScreeningError['kind'], message: string) {
    super(message);
    this.name = 'ScreeningError';
    this.kind = kind;
  }
}

function isHttpUrl(value: string | undefined): boolean {
  try {
    return ['http:', 'https:'].includes(new URL(value ?? '').protocol);
  } catch {
    return false;
  }
}

/**
 * Screens an address against the screening endpoint. Resolves to `true` only for
 * `{ flagged: false }`, to `false` for `{ flagged: true }`, and rejects on any failure.
 */
export async function screenAddress(address: string, signal?: AbortSignal): Promise<boolean> {
  if (!isHttpUrl(SCREENING_URL)) {
    throw new ScreeningError('config', `VITE_SCREENING_ENDPOINT is not an http(s) URL: "${SCREENING_URL ?? ''}"`);
  }

  const controller = new AbortController();

  const abort = () => controller.abort();

  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    abort();
  }, SCREENING_TIMEOUT_MS);

  signal?.addEventListener('abort', abort);

  try {
    const res = await fetch(SCREENING_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address: address.toLowerCase() }),
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new ScreeningError('http', `Screening endpoint returned HTTP ${res.status}`);
    }

    const data = await res.json().catch(() => undefined);

    if (typeof data?.flagged !== 'boolean') {
      throw new ScreeningError('malformed', 'Screening response is not JSON with a boolean "flagged" field');
    }

    return !data.flagged;
  } catch (error) {
    if (timedOut) {
      throw new ScreeningError('timeout', `Screening request timed out after ${SCREENING_TIMEOUT_MS} ms`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

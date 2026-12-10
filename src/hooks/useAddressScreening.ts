import { useQuery } from '@tanstack/react-query';

import { isSanctioned } from '@helpers/sanctions';
import { screenAddress } from '@helpers/screening';

import { SCREENING_DISABLED, SCREENING_URL } from '../../envVars';

export type ScreeningStatus = 'idle' | 'checking' | 'allowed' | 'blocked';

async function screen(address: string, signal: AbortSignal): Promise<boolean> {
  if (SCREENING_DISABLED) {
    console.warn('Address screening is disabled on the local dev server (no VITE_SCREENING_ENDPOINT set).');
    return true;
  }

  if (isSanctioned(address)) {
    return false;
  }

  try {
    return await screenAddress(address, signal);
  } catch (error) {
    if (!signal.aborted) {
      console.error('Screening failed (fail-closed):', error);
    }
    throw error;
  }
}

/**
 * Screens `address` fail-closed. Caller exposes the account only on 'allowed'.
 * `address` MUST be the raw (pre-gate) address to avoid a gating feedback loop.
 *
 * The order is: the local dev server bypass (see `SCREENING_DISABLED` in envVars.ts), which
 * skips every check, then the local sanctions list, then the screening endpoint.
 */
export function useAddressScreening(address: string | undefined): ScreeningStatus {
  const normalized = address?.toLowerCase();

  const query = useQuery({
    queryKey: ['address-screening', normalized, SCREENING_URL],
    queryFn: ({ signal }) => screen(normalized as string, signal),
    enabled: !!normalized,
    // Every connection screens anew: nothing is retried, kept or reused once the address is gone.
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  if (!normalized) {
    return 'idle';
  }
  // A refetch must not show the previous result.
  if (query.isPending || query.isFetching) {
    return 'checking';
  }
  // A failed refetch keeps the previous data, so check the status too.
  return query.isSuccess && query.data ? 'allowed' : 'blocked';
}

import { SCREENING_TIMEOUT_MS, ScreeningError, screenAddress } from '@helpers/screening';

import { SCREENING_URL } from '../../envVars';
import { rest, server } from '../../handlers/server';

const ADDR = '0x0000000000000000000000000000000000000aa1';

async function expectFailure(promise: Promise<boolean>, kind: ScreeningError['kind']) {
  await expect(promise).rejects.toBeInstanceOf(ScreeningError);
  await expect(promise).rejects.toHaveProperty('kind', kind);
}

describe('screenAddress', () => {
  // The worker returns { flagged: boolean }. "allowed" means NOT flagged.
  it('returns true on 200 { flagged: false }', async () => {
    server.use(rest.post(SCREENING_URL, (_req, res, ctx) => res(ctx.json({ flagged: false }))));
    await expect(screenAddress(ADDR)).resolves.toBe(true);
  });

  it('returns false on 200 { flagged: true }', async () => {
    server.use(rest.post(SCREENING_URL, (_req, res, ctx) => res(ctx.json({ flagged: true }))));
    await expect(screenAddress(ADDR)).resolves.toBe(false);
  });

  it('rejects as malformed when the body lacks a boolean flagged field', async () => {
    server.use(rest.post(SCREENING_URL, (_req, res, ctx) => res(ctx.json({}))));
    await expectFailure(screenAddress(ADDR), 'malformed');
  });

  it('rejects as malformed when the body is not JSON', async () => {
    server.use(rest.post(SCREENING_URL, (_req, res, ctx) => res(ctx.body('not json'))));
    await expectFailure(screenAddress(ADDR), 'malformed');
  });

  it('rejects as http on non-2xx', async () => {
    server.use(rest.post(SCREENING_URL, (_req, res, ctx) => res(ctx.status(500))));
    await expectFailure(screenAddress(ADDR), 'http');
  });

  it('rethrows a network error as it is', async () => {
    server.use(rest.post(SCREENING_URL, (_req, res) => res.networkError('boom')));
    const promise = screenAddress(ADDR);
    await expect(promise).rejects.toThrow();
    await expect(promise).rejects.not.toBeInstanceOf(ScreeningError);
  });

  // NOTE: MSW + the whatwg-fetch polyfill does NOT honor AbortController, so a
  // ctx.delay-based timeout test is non-deterministic. Drive the real timeout/abort
  // wiring by controlling fetch directly with fake timers.
  it('rejects as timeout when the request runs past the timeout', async () => {
    jest.useFakeTimers();
    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          const signal = (init as RequestInit).signal;
          signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    const promise = screenAddress(ADDR);
    jest.advanceTimersByTime(SCREENING_TIMEOUT_MS);
    await expectFailure(promise, 'timeout');
    fetchSpy.mockRestore();
    jest.useRealTimers();
  });

  it.each([undefined, 'localhost:8787'])(
    'rejects as config without fetching when the endpoint is %p',
    async (endpoint) => {
      let isolated!: typeof import('@helpers/screening');
      jest.isolateModules(() => {
        jest.doMock('../../envVars', () => ({ SCREENING_URL: endpoint }));
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        isolated = require('@helpers/screening');
      });
      const fetchSpy = jest.spyOn(global, 'fetch');
      const promise = isolated.screenAddress(ADDR);
      await expect(promise).rejects.toBeInstanceOf(isolated.ScreeningError);
      await expect(promise).rejects.toHaveProperty('kind', 'config');
      expect(fetchSpy).not.toHaveBeenCalled();
      fetchSpy.mockRestore();
    },
  );
});

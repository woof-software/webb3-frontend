import { waitFor } from '@testing-library/react';

import { screenAddress } from '@helpers/screening';

import { renderAddressScreening } from '../mocks/renderAddressScreening';

jest.mock('@helpers/screening');

const mockScreen = screenAddress as jest.MockedFunction<typeof screenAddress>;

const SANCTIONED = '0x8589427373D6D84E98730D7795D8f6f8731FDA16';
const CLEAN = '0x0000000000000000000000000000000000000aa1';

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('useAddressScreening', () => {
  it('returns idle for undefined address', () => {
    const { result } = renderAddressScreening(undefined);
    expect(result.current).toBe('idle');
    expect(mockScreen).not.toHaveBeenCalled();
  });

  it('blocks a sanctioned address without calling the endpoint', async () => {
    const { result } = renderAddressScreening(SANCTIONED);
    await waitFor(() => expect(result.current).toBe('blocked'));
    expect(mockScreen).not.toHaveBeenCalled();
  });

  it('allows a clean address that the endpoint approves, screening it lowercased', async () => {
    mockScreen.mockResolvedValue(true);
    const { result } = renderAddressScreening('0x0000000000000000000000000000000000000AA1');
    expect(result.current).toBe('checking');
    await waitFor(() => expect(result.current).toBe('allowed'));
    expect(mockScreen).toHaveBeenCalledWith(CLEAN, expect.any(AbortSignal));
  });

  it('blocks when the endpoint disallows', async () => {
    mockScreen.mockResolvedValue(false);
    const { result } = renderAddressScreening(CLEAN);
    await waitFor(() => expect(result.current).toBe('blocked'));
  });

  it('blocks when the endpoint request fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockScreen.mockRejectedValue(new Error('boom'));
    const { result } = renderAddressScreening(CLEAN);
    await waitFor(() => expect(result.current).toBe('blocked'));
    expect(console.error).toHaveBeenCalledWith('Screening failed (fail-closed):', new Error('boom'));
  });

  it('cancels and ignores a stale result after the address changes', async () => {
    // eslint-disable-next-line @typescript-eslint/no-empty-function
    let resolveFirst: (v: boolean) => void = () => {};
    let firstSignal: AbortSignal | undefined;
    mockScreen.mockImplementationOnce((_address, signal) => {
      firstSignal = signal;
      return new Promise((r) => (resolveFirst = r));
    });
    mockScreen.mockResolvedValueOnce(true);
    const other = '0x0000000000000000000000000000000000000bb2';

    const { result, rerender } = renderAddressScreening(CLEAN);
    rerender({ address: other });
    await waitFor(() => expect(result.current).toBe('allowed')); // second address resolved true
    expect(firstSignal?.aborted).toBe(true);
    resolveFirst(false); // stale first result arrives late
    expect(result.current).toBe('allowed'); // must NOT flip to blocked
  });

  it('screens the same address again after a reconnect', async () => {
    mockScreen.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const { result, rerender } = renderAddressScreening(CLEAN);
    await waitFor(() => expect(result.current).toBe('allowed'));

    rerender({ address: undefined });
    expect(result.current).toBe('idle');

    rerender({ address: CLEAN });
    expect(result.current).toBe('checking');
    await waitFor(() => expect(result.current).toBe('blocked'));
    expect(mockScreen).toHaveBeenCalledTimes(2);
  });
});

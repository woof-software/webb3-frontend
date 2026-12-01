import { JsonRpcProvider } from '@ethersproject/providers';
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { Provider } from 'ethers-multicall';
import { useEffect, useRef, useState } from 'react';

import { WrappedMarket } from '@constants/wrappedMarkets';
import { LendingRoute, WriteBlockReason } from '@helpers/lendingRoute';
import { REFRESH_INTERVAL } from '@helpers/numbers';
import {
  BlockWait,
  DEFAULT_BLOCK_WAIT,
  readWrappedPosition,
  waitForBlock,
  WrappedPosition,
} from '@helpers/wrappedPositions';
import { SettledTransaction, Transaction } from '@types';

export type WrappedPositionReader = (
  provider: JsonRpcProvider,
  market: WrappedMarket,
  account: string
) => Promise<WrappedPosition>;

export type WrappedPositionState =
  | { status: 'not-applicable' }
  | { status: 'unavailable'; reason: WriteBlockReason }
  | { status: 'loading' }
  | { status: 'loaded'; position: WrappedPosition }
  | { status: 'error'; message: string };

export const WRAPPED_POSITION_READ_FAILED =
  'Your wrapped position could not be loaded. Check your connection and try again.';

const readWithMulticall: WrappedPositionReader = (provider, market, account) =>
  readWrappedPosition(new Provider(provider, market.chainId), market, account);

/**
 * A `refreshToken` that changes whenever a transaction is added or settles. A settled transaction,
 * such as a confirmed approval or supply, changes the shares, wallet balance or allowance. The
 * settled list is capped, so the token names its newest transaction as well as its length.
 */
export function positionRefreshToken(
  transactions: readonly Transaction[],
  settledTransactions: readonly SettledTransaction[]
): string {
  const newest = settledTransactions[settledTransactions.length - 1];
  return `${transactions.length}|${settledTransactions.length}|${newest?.id ?? ''}`;
}

/**
 * Reads the connected account's position in the selected market's wrapper, on the wrapped
 * route only. Each read belongs to the route key it started under. The key covers the market,
 * the wrapper, the connector, the account, the chain and the connection status. A result that
 * arrives after the key changed is dropped. A new key shows as loading until its own read
 * finishes, so one wallet's position never appears under another. A return to an earlier key
 * counts as a new key, so the key's earlier position does not reappear.
 */
export function useWrappedPosition({
  route,
  account,
  provider,
  refreshToken,
  minBlock,
  blockWait = DEFAULT_BLOCK_WAIT,
  read = readWithMulticall,
}: {
  route: LendingRoute;
  account: string | undefined;
  provider: JsonRpcProvider | undefined;
  /** Any value that changes whenever the position needs reading again, such as after a transaction. */
  refreshToken?: unknown;
  /**
   * The block a read waits for, such as the block of a wrapper transaction that just settled. A
   * read waits for the provider to reach it, and reads anyway after `blockWait`: the timed refresh
   * corrects a read that was still behind.
   */
  minBlock?: number;
  blockWait?: BlockWait;
  read?: WrappedPositionReader;
}): { state: WrappedPositionState; retry: () => void } {
  const queryClient = useQueryClient();
  const [attempt, setAttempt] = useState(0);

  const market = route.kind === 'wrapped' ? route.market : undefined;
  const isReadable =
    route.kind === 'wrapped' &&
    route.reads.isEligible &&
    route.validationKey !== undefined &&
    market !== undefined &&
    account !== undefined &&
    provider !== undefined;
  const readKey = isReadable ? route.validationKey : undefined;

  // A retry is a new key, so it shows loading instead of the error
  const queryKey = ['wrappedPosition', readKey, attempt];

  // The timed refetch never cancels a read in flight, so a read slower than the interval still finishes
  const { data, isError, refetch } = useQuery({
    queryKey,
    queryFn: isReadable
      ? async () => {
          if (minBlock !== undefined) {
            await waitForBlock(provider, minBlock, blockWait);
          }
          return read(provider, market, account).catch((error) => {
            console.error('Wrapped position read failed:', error);
            throw error;
          });
        }
      : skipToken,
    refetchInterval: REFRESH_INTERVAL,
    retry: false,
  });

  // A return to an earlier key reads again from loading, so the key's old position never reappears
  useEffect(() => () => queryClient.removeQueries({ queryKey, exact: true }), [readKey, attempt]);

  // A transaction's refresh doesn't cancel a read in flight either: it reads again once that read finishes
  const lastRefreshToken = useRef(refreshToken);

  useEffect(() => {
    if (Object.is(lastRefreshToken.current, refreshToken)) return;

    lastRefreshToken.current = refreshToken;

    if (readKey === undefined) {
      return;
    }

    const isReading = queryClient.isFetching({ queryKey, exact: true }) > 0;

    refetch({ cancelRefetch: false }).then(() => {
      if (isReading) {
        refetch({ cancelRefetch: false });
      }
    });
  }, [refreshToken]);

  const retry = () => setAttempt((value) => value + 1);

  let state: WrappedPositionState;
  if (route.kind !== 'wrapped') {
    state = { status: 'not-applicable' };
  } else if (!route.reads.isEligible) {
    state =
      route.reads.reason === 'validation-pending'
        ? { status: 'loading' }
        : { status: 'unavailable', reason: route.reads.reason };
  } else if (isError) {
    state = { status: 'error', message: WRAPPED_POSITION_READ_FAILED };
  } else if (data !== undefined) {
    state = { status: 'loaded', position: data };
  } else {
    state = { status: 'loading' };
  }

  return { state, retry };
}

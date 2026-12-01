import { JsonRpcProvider } from '@ethersproject/providers';
import { notifyManager } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { BigNumber } from 'ethers';

import { Web3 } from '@contexts/Web3Context';
import { withCometStateSource } from '@helpers/cometStateSource';
import { CometStateResponse } from '@helpers/sleuth/types';
import { useCometState } from '@hooks/useCometState';
import { queryCometData } from '@hooks/useSelectedMarket';
import { MarketData, MarketDataState, RewardsState, StateType, Transaction, TransactionState } from '@types';

import { mockMarket } from '../mocks/mockMarket';
import { mockWeb3NoWallet } from '../mocks/mockWeb3';
import { queryWrapper } from '../mocks/queryWrapper';

// React Query delivers results on a timer by default, and these tests check the state right after a read settles
notifyManager.setScheduler((callback) => callback());

// uuid ships ESM only, which Jest does not load here.
jest.mock('uuid', () => ({ v4: () => 'transaction' }));

jest.mock('@hooks/useSelectedMarket', () => ({
  ...jest.requireActual('@hooks/useSelectedMarket'),
  queryCometData: jest.fn(),
}));

// The per-account query goes through Sleuth. It never answers unless a test sets an answer, so
// only the queries the tests resolve can update the state.
const mockSleuthFetch = jest.fn();
jest.mock('@helpers/sleuth/sleuth', () => {
  const Sleuth = jest.fn().mockImplementation(() => ({ fetch: (...args: unknown[]) => mockSleuthFetch(...args) }));
  return { Sleuth: Object.assign(Sleuth, { querySol: jest.fn(() => 'query') }) };
});

const mockQueryCometData = queryCometData as jest.Mock;

// A rate model whose per-second rate is `perSecondRate` at any utilization.
const rateModel = (perSecondRate: number) => ({
  kink: BigNumber.from(0),
  perSecondInterestRateBase: BigNumber.from(perSecondRate),
  perSecondInterestRateSlopeLow: BigNumber.from(0),
  perSecondInterestRateSlopeHigh: BigNumber.from(0),
});

// The seconds in a 365-day year, written out so that expected values do not depend on the
// constant in the code under test.
const SECONDS_PER_YEAR = 31_536_000n;

// The hook's `earnAPR` equals `supplyRatePerSecond * SECONDS_PER_YEAR`.
const cometResponse = (supplyRatePerSecond: number) =>
  ({
    totalSupply: BigNumber.from(0),
    totalBorrow: BigNumber.from(0),
    nativeAssetInDollars: BigNumber.from(0),
    utilization: BigNumber.from(0),
    factorScale: BigNumber.from(10).pow(18),
    borrowRateModel: rateModel(0),
    supplyRateModel: rateModel(supplyRatePerSecond),
    collateralAssets: [],
    baseAsset: {
      baseAsset: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
      symbol: 'USDC',
      name: 'USD Coin',
      decimals: BigNumber.from(6),
      minBorrow: BigNumber.from(0),
      priceFeed: '0x0000000000000000000000000000000000000001',
      balanceOfComet: BigNumber.from(0),
      price: BigNumber.from(100_000_000),
    },
  } satisfies Partial<CometStateResponse>);

const cometResponseWithAccount = (baseBalance: number) => {
  const response = cometResponse(0);
  return {
    ...response,
    bulkerAllowance: BigNumber.from(0),
    baseAsset: {
      ...response.baseAsset,
      allowance: BigNumber.from(0),
      balance: BigNumber.from(baseBalance),
      bulkerAllowance: BigNumber.from(0),
      walletBalance: BigNumber.from(0),
    },
  };
};

const MARKET_A: MarketData = mockMarket({ marketAddress: '0x00000000000000000000000000000000000000aa' });
const MARKET_B: MarketData = mockMarket({ marketAddress: '0x00000000000000000000000000000000000000bb' });
const WEB3: Web3 = {
  ...mockWeb3NoWallet,
  read: {
    ...mockWeb3NoWallet.read,
    account: undefined,
    chainId: MARKET_A.chainInformation.chainId,
    provider: { connection: { url: 'http://localhost' } } as unknown as JsonRpcProvider,
  },
};
const REWARDS: RewardsState = [StateType.Loading];
const PENDING: Transaction[] = [];
/** A broadcast transaction, which holds back state updates until it settles. */
const PENDING_TRANSACTION = {
  id: 'pending',
  key: '0xc3d688B66703497DAA19211EEdff47f25384cdc3',
  networkId: 1,
  networkName: 'homestead',
  description: 'Supply USDC',
  nonce: 7,
  account: '0x0000000000000000000000000000000000000aa1',
  state: TransactionState.Pending,
  hash: `0x${'ab'.repeat(32)}`,
} as Transaction;

describe('useCometState', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockQueryCometData.mockReset();
    mockSleuthFetch.mockReset();
    mockSleuthFetch.mockReturnValue(new Promise(() => undefined));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('drops a held-back result for a market that is no longer selected', async () => {
    mockQueryCometData.mockResolvedValue(cometResponse(111));
    const { result, rerender } = renderHook(
      ({ market, transactions }: { market: MarketDataState; transactions: Transaction[] }) =>
        useCometState(WEB3, market, transactions, REWARDS),
      {
        initialProps: { market: [StateType.Hydrated, MARKET_A] as MarketDataState, transactions: [PENDING_TRANSACTION] },
        wrapper: queryWrapper(),
      }
    );

    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(mockQueryCometData).toHaveBeenCalledTimes(1);
    expect(result.current[0]).toBe(StateType.Loading);

    // The user switches markets while market A's result waits for a transaction to settle.
    mockQueryCometData.mockReturnValue(new Promise(() => undefined));
    rerender({ market: [StateType.Hydrated, MARKET_B], transactions: [PENDING_TRANSACTION] });
    expect(result.current[0]).toBe(StateType.Loading);

    await act(async () => {
      rerender({ market: [StateType.Hydrated, MARKET_B], transactions: [] });
    });
    expect(result.current[0]).toBe(StateType.Loading);
  });

  it('applies a held-back result for the market still selected', async () => {
    mockQueryCometData.mockResolvedValue(cometResponse(111));
    const { result, rerender } = renderHook(
      ({ transactions }: { transactions: Transaction[] }) =>
        useCometState(WEB3, [StateType.Hydrated, MARKET_A], transactions, REWARDS),
      { initialProps: { transactions: [PENDING_TRANSACTION] }, wrapper: queryWrapper() }
    );

    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    await act(async () => {
      rerender({ transactions: [] });
    });

    expect(result.current[0]).toBe(StateType.NoWallet);
    expect(result.current[1]?.earnAPR).toBe(111n * SECONDS_PER_YEAR);
  });

  it('drops a held-back result read for an account that is no longer connected', async () => {
    mockQueryCometData.mockResolvedValue(cometResponse(111));
    const { result, rerender } = renderHook(
      ({ web3, transactions }: { web3: Web3; transactions: Transaction[] }) =>
        useCometState(web3, [StateType.Hydrated, MARKET_A], transactions, REWARDS),
      { initialProps: { web3: WEB3, transactions: [PENDING_TRANSACTION] }, wrapper: queryWrapper() }
    );

    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(mockQueryCometData).toHaveBeenCalledTimes(1);
    expect(result.current[0]).toBe(StateType.Loading);

    // An account connects while the result read without one waits for a transaction to settle.
    const web3WithAccount = { ...WEB3, read: { ...WEB3.read, account: '0x00000000000000000000000000000000000000b2' } };
    rerender({ web3: web3WithAccount, transactions: [PENDING_TRANSACTION] });
    await act(async () => {
      rerender({ web3: web3WithAccount, transactions: [] });
    });

    expect(result.current[0]).toBe(StateType.Loading);
  });

  it('records the market and account each state was read for', async () => {
    const accountA = '0x00000000000000000000000000000000000000a1';
    const accountB = '0x00000000000000000000000000000000000000b2';
    mockSleuthFetch.mockResolvedValueOnce(cometResponseWithAccount(-100_000_000));
    const withAccount = (account: string): Web3 => ({ ...WEB3, read: { ...WEB3.read, account } });
    const { result, rerender } = renderHook(
      ({ web3 }: { web3: Web3 }) => useCometState(web3, [StateType.Hydrated, MARKET_A], PENDING, REWARDS),
      { initialProps: { web3: withAccount(accountA) }, wrapper: queryWrapper() }
    );

    await act(async () => {
      await Promise.resolve();
    });
    const stateA = result.current;
    expect(stateA[0]).toBe(StateType.Hydrated);
    expect(withCometStateSource(stateA)).toEqual({
      market: { chainId: MARKET_A.chainInformation.chainId, cometAddress: MARKET_A.marketAddress },
      account: accountA,
      state: stateA,
    });

    // Account B connects. Its read is still pending, so the hook keeps account A's state, which
    // still names account A.
    rerender({ web3: withAccount(accountB) });
    expect(result.current).toBe(stateA);
    expect(withCometStateSource(result.current).account).toBe(accountA);
  });

  it('records no account for a state read without one', async () => {
    mockQueryCometData.mockResolvedValue(cometResponse(111));
    const { result } = renderHook(() => useCometState(WEB3, [StateType.Hydrated, MARKET_A], PENDING, REWARDS), {
      wrapper: queryWrapper(),
    });

    await act(async () => {
      jest.advanceTimersByTime(500);
    });

    expect(withCometStateSource(result.current)).toMatchObject({
      market: { chainId: MARKET_A.chainInformation.chainId, cometAddress: MARKET_A.marketAddress },
      account: undefined,
    });
  });
});

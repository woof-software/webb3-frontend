import { keepPreviousData, skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { getAddress } from 'ethers/lib/utils';
import { useEffect } from 'react';

import type { Web3 } from '@contexts/Web3Context';
import { convertApiResponse } from '@helpers/functions';
import { getMarketsByNetwork } from '@helpers/markets';
import { PRICE_PRECISION, REWARDS_API_REFRESH_INTERVAL } from '@helpers/numbers';
import { getAccountRewardsStateEndpoint, getMarketRewardsStateEndpoint } from '@helpers/urls';
import { useMarkets } from '@hooks/useMarkets';
import {
  AccountRewardsState,
  MarketsByNetwork,
  MarketData,
  RewardsState,
  RewardsTokenState,
  StateType,
  ChainInformation,
  Transaction,
} from '@types';

type RewardsStateResponse = {
  chainId: number;
  baseAsset: {
    address: string;
    decimals: number;
    minBorrow: string;
    description: string;
    priceFeed: string;
    symbol: string;
  };
  comet: {
    address: string;
  };
  cometRewards: {
    address: string;
  };
  rewardAsset: { address: string; decimals: number; description: string; price: string; symbol: string };
};

type RewardsWithAccountStateResponse = RewardsStateResponse & {
  amountOwed: string;
  borrowBalance: string;
  supplyBalance: string;
  walletBalance: string;
};

type MarketsWithPriceFeeds = [
  string, // chainId
  {
    chainInformation: ChainInformation;
    markets: MarketData[];
  }
][];

function areRewardsSupported(chainInformation: ChainInformation) {
  return chainInformation.extraPriceFeeds.rewards && Object.keys(chainInformation.extraPriceFeeds.rewards).length > 0;
}

export function useRewardsState(web3: Web3, transactions: Transaction[]): RewardsState {
  const queryClient = useQueryClient();
  const [marketsStateType, marketsState] = useMarkets();

  const markets = marketsStateType === StateType.Hydrated ? marketsState.markets : undefined;
  const account = web3.write.account;

  const { data, isError } = useQuery({
    queryKey: ['rewards', account],
    queryFn: markets ? () => getState(getMarketsByNetwork(markets), account) : skipToken,
    // Without a wallet the rewards don't change, so only an account's rewards are polled
    refetchInterval: account ? REWARDS_API_REFRESH_INTERVAL : false,
    placeholderData: keepPreviousData,
  });

  // Refresh once every pending transaction has settled
  const hasPendingTransactions = transactions.length > 0;

  useEffect(() => {
    if (!hasPendingTransactions) queryClient.invalidateQueries({ queryKey: ['rewards'] });
  }, [hasPendingTransactions]);

  if (data) {
    return data;
  }

  if (isError) {
    return [account ? StateType.Hydrated : StateType.NoWallet, []];
  }

  return [StateType.Loading];
}

const getState = async (marketsByNetwork: MarketsByNetwork, maybeAccount?: string): Promise<RewardsState> => {
  const marketsWithPriceFeeds: MarketsWithPriceFeeds = Object.entries(marketsByNetwork).filter(
    ([, { chainInformation }]) => {
      return areRewardsSupported(chainInformation);
    }
  );

  if (maybeAccount === undefined) {
    const rewardsStateResponse = await fetch(getMarketRewardsStateEndpoint());
    const rewardsState = await rewardsStateResponse.json();

    const sanitizedRewardState: RewardsTokenState[] = rewardsState.map(convertApiResponse).map(sanitizeRewardState);
    const responses = getRewardStatesPerChain(sanitizedRewardState, marketsWithPriceFeeds);

    return [StateType.NoWallet, responses];
  } else {
    const rewardStateResponse = await fetch(getAccountRewardsStateEndpoint(maybeAccount));
    const rewardState = await rewardStateResponse.json();
    const sanitizedRewardState: AccountRewardsState[] = rewardState
      .map(convertApiResponse)
      .map(sanitizeRewardWithAccountState);

    const responses = getRewardStatesPerChain(sanitizedRewardState, marketsWithPriceFeeds);
    return [StateType.Hydrated, responses];
  }
};

/**
 * Convert responses from the API into a format that is easier to work with
 * on the rest of the frontend
 * 1. Convert the formatted string amounts to BigInts
 * 2. Convert the non-checksummed addresses to checksummed addresses
 * @param rewardState
 * @returns
 */
function sanitizeRewardState(rewardState: RewardsStateResponse) {
  // Floor to be safe. The API may return more decimal places than we need
  const minBorrow = BigInt(Math.floor(Number(rewardState.baseAsset.minBorrow) * 10 ** rewardState.baseAsset.decimals));
  const rewardAssetPrice = BigInt(Math.floor(Number(rewardState.rewardAsset.price) * 10 ** PRICE_PRECISION));

  return {
    baseAsset: {
      address: getAddress(rewardState.baseAsset.address),
      decimals: rewardState.baseAsset.decimals,
      minBorrow: minBorrow,
      name: rewardState.baseAsset.description,
      priceFeed: getAddress(rewardState.baseAsset.priceFeed),
      symbol: rewardState.baseAsset.symbol,
    },
    chainId: rewardState.chainId,
    comet: getAddress(rewardState.comet.address),
    cometRewards: getAddress(rewardState.cometRewards.address),
    rewardAsset: {
      address: getAddress(rewardState.rewardAsset.address),
      decimals: rewardState.rewardAsset.decimals,
      name: rewardState.rewardAsset.description,
      price: rewardAssetPrice,
      symbol: rewardState.rewardAsset.symbol,
    },
  };
}

function sanitizeRewardWithAccountState(rewardState: RewardsWithAccountStateResponse) {
  const amountOwed = BigInt(Math.floor(Number(rewardState.amountOwed) * 10 ** rewardState.rewardAsset.decimals));
  const borrowBalance = BigInt(Math.floor(Number(rewardState.borrowBalance) * 10 ** rewardState.baseAsset.decimals));
  const supplyBalance = BigInt(Math.floor(Number(rewardState.supplyBalance) * 10 ** rewardState.baseAsset.decimals));
  const walletBalance = BigInt(Math.floor(Number(rewardState.walletBalance) * 10 ** rewardState.rewardAsset.decimals));

  return {
    ...sanitizeRewardState(rewardState),
    amountOwed: amountOwed,
    borrowBalance: borrowBalance,
    supplyBalance: supplyBalance,
    walletBalance: walletBalance,
  };
}

/**
 * Converts the array of reward states into an array containing chainId and chain information as well
 * @param rewardStates: Reward states from the API. Could be either AccountRewardsState or RewardsTokenState
 * @param marketsWithPriceFeeds: Markets with price feeds
 * @returns
 */
function getRewardStatesPerChain<T extends { chainId: number }>(
  rewardStates: T[],
  marketsWithPriceFeeds: MarketsWithPriceFeeds
): [string, { chainInformation: ChainInformation; rewardsStates: T[] }][] {
  return marketsWithPriceFeeds.map(([chainId, { chainInformation }]) => {
    const rewardsStates = rewardStates.filter((rewardState) => {
      return rewardState.chainId === Number(chainId);
    });

    return [
      chainId,
      {
        chainInformation,
        rewardsStates,
      },
    ];
  });
}

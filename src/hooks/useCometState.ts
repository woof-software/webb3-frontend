import { StaticJsonRpcProvider } from '@ethersproject/providers';
import { skipToken, useQuery } from '@tanstack/react-query';
import { ConnectionInfo } from 'ethers/lib/utils';
import { Provider } from 'ethers-multicall';
import { useEffect, useState } from 'react';

import type { Web3 } from '@contexts/Web3Context';
import { getAssetDisplayName, getAssetDisplaySymbol } from '@helpers/assets';
import { adjustCollateralPrice, getBaseAssetDollarPrice, getBaseAssetPriceFeed } from '@helpers/baseAssetPrice';
import { recordCometStateSource } from '@helpers/cometStateSource';
import { aprAt, RateModel } from '@helpers/interestRates';
import { shouldKeepCollateralAsset } from '@helpers/legacyCollateral';
import { getCapacity, getCollateralValue, MAX_UINT256, REFRESH_INTERVAL } from '@helpers/numbers';
import { getMarketRewardsAPRs } from '@helpers/rewards';
import CometQuery from '@helpers/sleuth/out/CometQuery.sol/CometQuery.json';
import { Sleuth } from '@helpers/sleuth/sleuth';
import {
  CometStateResponse,
  CometWithAccountStateQuery,
  CometWithAccountStateResponse,
  RateModelResponse,
} from '@helpers/sleuth/types';
import { getStETHAccountState, isStETH, isWrappedStETH } from '@helpers/steth';
import { delaysCometRefresh } from '@hooks/useTransactionManager';
import {
  CometState,
  CometStateHydrated,
  CometStateNoWallet,
  MarketData,
  MarketDataLoaded,
  MarketDataState,
  ProtocolAndAccountState,
  RewardsState,
  StateType,
  TokenWithAccountState,
  Transaction
} from '@types';


import { getSleuthOptions, queryCometData, sanitizeCollateralAssetName } from './useSelectedMarket';

const LOADING: CometState = [StateType.Loading, undefined];

export function useCometState(
  web3: Web3,
  marketState: MarketDataState,
  transactions: Transaction[],
  rewards: RewardsState
): CometState {
  const market = marketState[1];

  const { account, chainId, provider } = web3.read;

  const isReadable = market !== undefined && provider !== undefined && chainId === market.chainInformation.chainId;

  const marketId = market && `${market.chainInformation.chainId}:${market.marketAddress}`;

  // The state carries the rewards APRs, so the rewards are in the key and new ones read it again
  const { data, refetch } = useQuery({
    queryKey: ['cometState', marketId, account, rewards],
    queryKeyHashFn: (key) => JSON.stringify(key, (_, value) => (typeof value === 'bigint' ? value.toString() : value)),
    queryFn: isReadable
      ? async () => {
          let state: CometState;

          if (account) {
            const cometResponse = await queryCometDataWithAccount(provider.connection, market, account);

            state = formatCometStateHydrated(cometResponse, market, rewards);

            const ethcallProvider = new Provider(provider, market.chainInformation.chainId);

            await maybeHydrateStEthCollateral(state, market, account, ethcallProvider);
          } else {
            const cometResponse = await queryCometData(provider.connection, market);

            state = formatCometStateNoWallet(cometResponse, market, rewards);
          }
          // Hide legacy collateral assets per Comet (Linear COM-18). A removed asset is still shown when the
          // account holds a positive collateral balance of it, so existing positions remain visible and withdrawable.
          state[1].collateralAssets = state[1].collateralAssets.filter((asset) => {
            const balance = 'balance' in asset ? (asset.balance as bigint) : 0n;
            return shouldKeepCollateralAsset(
              market.chainInformation.chainId,
              market.baseAsset.symbol,
              asset.symbol,
              balance
            );
          });
          // The app keeps this state across an account switch until the next read arrives, so it
          // carries the market and account it was read for.
          recordCometStateSource(
            state,
            { chainId: market.chainInformation.chainId, cometAddress: market.marketAddress },
            account
          );
          return state;
        }
      : skipToken,
    refetchInterval: REFRESH_INTERVAL,
    // Each read's state object carries its source record, so it is kept as the read made it
    structuralSharing: false,
  });

  // The refresh barrier: while a transaction that delays refreshes is pending, the shown state stays as it
  // was. A new market shows as loading at once, and a new account keeps the old state until its own read.
  const isDelayed = transactions.some(delaysCometRefresh);

  // A read made while transactions were pending can predate them, so the state is read again once they settle
  useEffect(() => {
    if (!isDelayed && isReadable) {
      refetch();
    }
  }, [isDelayed]);

  const [shown, setShown] = useState<{ marketId?: string; state: CometState }>({ marketId, state: LOADING });

  const freshState = isDelayed ? undefined : data;

  if (shown.marketId !== marketId || (freshState && freshState !== shown.state)) {
    setShown({ marketId, state: freshState ?? LOADING });
  }

  return shown.state;
}

const QUERY_WITH_ACCOUNT = Sleuth.querySol(CometQuery, { queryFunctionName: 'queryWithAccount' });
export const queryCometDataWithAccount = (
  providerConnection: string | ConnectionInfo,
  market: MarketData | MarketDataLoaded,
  account: string
): Promise<CometWithAccountStateResponse> => {
  const provider = new StaticJsonRpcProvider(providerConnection);
  const sleuth = new Sleuth(provider, getSleuthOptions(market.chainInformation.chainId));

  const nativeTokenToUsdPriceFeed = getBaseAssetPriceFeed(market);

  const wrappedNativeTokenSymbol = `W${market.chainInformation.nativeToken.symbol}`;
  return sleuth.fetch<CometWithAccountStateResponse, CometWithAccountStateQuery>(QUERY_WITH_ACCOUNT, [
    market.marketAddress,
    nativeTokenToUsdPriceFeed,
    account,
    market.bulkerAddress,
    wrappedNativeTokenSymbol,
  ]);
};

type CometAPRs = {
  borrowAPR: bigint;
  earnAPR: bigint;
};

// The APRs at the market's current utilization, from the rate model the Sleuth query returns
const getCometAPRs = ({
  utilization,
  factorScale,
  borrowRateModel,
  supplyRateModel,
}: CometStateResponse | CometWithAccountStateResponse): CometAPRs => {
  const toRateModel = (rateModel: RateModelResponse): RateModel => ({
    kink: rateModel.kink.toBigInt(),
    base: rateModel.perSecondInterestRateBase.toBigInt(),
    slopeLow: rateModel.perSecondInterestRateSlopeLow.toBigInt(),
    slopeHigh: rateModel.perSecondInterestRateSlopeHigh.toBigInt(),
  });

  return {
    borrowAPR: aprAt(utilization.toBigInt(), toRateModel(borrowRateModel), factorScale.toBigInt()),
    earnAPR: aprAt(utilization.toBigInt(), toRateModel(supplyRateModel), factorScale.toBigInt()),
  };
};

const formatCometStateHydrated = (
  cometResponse: CometWithAccountStateResponse,
  market: MarketData | MarketDataLoaded,
  rewards: RewardsState,
): CometStateHydrated => {
  const { borrowAPR, earnAPR } = getCometAPRs(cometResponse);
  const wrappedNativeTokenSymbol = `W${market.chainInformation.nativeToken.symbol}`;

  const collateralAssets: TokenWithAccountState[] = cometResponse.collateralAssets.map((assetInfo) => {
    return {
      address: assetInfo.collateralAsset,
      allowance: assetInfo.symbol === wrappedNativeTokenSymbol ? MAX_UINT256 : assetInfo.allowance.toBigInt(),
      balance: assetInfo.balance.toBigInt(),
      bulkerAllowance:
        assetInfo.symbol === wrappedNativeTokenSymbol ? MAX_UINT256 : assetInfo.bulkerAllowance.toBigInt(),
      walletBalance: assetInfo.walletBalance.toBigInt(),
      priceFeed: assetInfo.priceFeed,
      symbol: getAssetDisplaySymbol(assetInfo.collateralAsset, assetInfo.symbol, market.chainInformation),
      decimals: assetInfo.decimals.toNumber(),
      name: getAssetDisplayName(
        assetInfo.collateralAsset,
        sanitizeCollateralAssetName(assetInfo.name),
        market.chainInformation
      ),
      collateralFactor: assetInfo.collateralFactor.toBigInt(),
      liquidateCollateralFactor: assetInfo.liquidateCollateralFactor.toBigInt(),
      liquidationFactor: assetInfo.liquidationFactor.toBigInt(),
      supplyCap: assetInfo.supplyCap.toBigInt(),
      totalSupply: assetInfo.totalSupply.toBigInt(),
      price: adjustCollateralPrice(
        cometResponse.baseAsset.symbol,
        cometResponse.baseAsset.price.toBigInt(),
        assetInfo.price.toBigInt()
      ),
    };
  });

  const baseAssetDollarPrice = getBaseAssetDollarPrice(cometResponse, market);
  
  const totalBaseSupplyInDollars = (cometResponse.totalSupply.toBigInt() * baseAssetDollarPrice.toBigInt()) /
      10n ** BigInt(cometResponse.baseAsset.decimals.toNumber());

  const totalBaseBorrowInDollars = (cometResponse.totalBorrow.toBigInt() * baseAssetDollarPrice.toBigInt()) /
    10n ** BigInt(cometResponse.baseAsset.decimals.toNumber());

  const state: ProtocolAndAccountState = {
    collateralAssets: collateralAssets,
    totalBaseSupplyUsd: totalBaseSupplyInDollars,
    baseAsset: {
      address: cometResponse.baseAsset.baseAsset,
      symbol: getAssetDisplaySymbol(
        cometResponse.baseAsset.baseAsset,
        cometResponse.baseAsset.symbol,
        market.chainInformation
      ),
      decimals: cometResponse.baseAsset.decimals.toNumber(),
      minBorrow: cometResponse.baseAsset.minBorrow.toBigInt(),
      name: getAssetDisplayName(
        cometResponse.baseAsset.baseAsset,
        cometResponse.baseAsset.name,
        market.chainInformation
      ),
      priceFeed: cometResponse.baseAsset.priceFeed,
      balanceOfComet: cometResponse.baseAsset.balanceOfComet.toBigInt(),
      price: cometResponse.baseAsset.price.toBigInt(),
      baseAssetPriceInDollars: baseAssetDollarPrice.toBigInt(),
      allowance:
        cometResponse.baseAsset.symbol === wrappedNativeTokenSymbol
          ? MAX_UINT256
          : cometResponse.baseAsset.allowance.toBigInt(),
      balance: cometResponse.baseAsset.balance.toBigInt(),
      borrowCapacity: getCapacity(
        'borrow',
        cometResponse.baseAsset.decimals.toNumber(),
        cometResponse.baseAsset.price.toBigInt(),
        cometResponse.baseAsset.symbol,
        collateralAssets
      ),
      bulkerAllowance:
        cometResponse.baseAsset.symbol === wrappedNativeTokenSymbol
          ? MAX_UINT256
          : cometResponse.baseAsset.bulkerAllowance.toBigInt(),
      walletBalance: cometResponse.baseAsset.walletBalance.toBigInt(),
    },
    collateralValue: getCollateralValue(collateralAssets),
    liquidationCapacity: getCapacity(
      'liquidation',
      cometResponse.baseAsset.decimals.toNumber(),
      cometResponse.baseAsset.price.toBigInt(),
      cometResponse.baseAsset.symbol,
      collateralAssets
    ),
    isBulkerAllowed: cometResponse.bulkerAllowance.gt(0),
    borrowAPR,
    earnAPR,
    ...getMarketRewardsAPRs(market, rewards, totalBaseSupplyInDollars, totalBaseBorrowInDollars),
    isRewardsLoading: rewards[0] === StateType.Loading
  };

  return [StateType.Hydrated, state];
};

const maybeHydrateStEthCollateral = async (
  cometStateFormatted: CometStateHydrated,
  market: MarketData | MarketDataLoaded,
  account: string,
  provider: Provider
): Promise<void> => {
  const extraCollateralAssetsWithAccountState: TokenWithAccountState[] =
    market.chainInformation.unwrappedCollateralAssets !== undefined
      ? await Promise.all(
          cometStateFormatted[1].collateralAssets
            .filter((asset) => market.chainInformation.unwrappedCollateralAssets[asset.address] !== undefined)
            .map(async (asset) => {
              const unwrappedAsset = market.chainInformation.unwrappedCollateralAssets[asset.address];
              if (isWrappedStETH(asset.symbol) && isStETH(unwrappedAsset.symbol)) {
                //The initial values will be updated when we getStEthAccountState
                let tokenWithAccountState: TokenWithAccountState;
                tokenWithAccountState = {
                  ...asset,
                  allowance: asset.allowance,
                  balance: 0n,
                  bulkerAllowance: 0n,
                  walletBalance: 0n,
                };

                tokenWithAccountState = await getStETHAccountState(
                  account,
                  tokenWithAccountState,
                  unwrappedAsset,
                  market.bulkerAddress,
                  provider
                );
                return tokenWithAccountState;
              } else {
                console.error('Unknown handling for extra collateral asset: ', unwrappedAsset);
                return Promise.reject();
              }
            })
        )
      : ([] as TokenWithAccountState[]);
  cometStateFormatted[1].collateralAssets = cometStateFormatted[1].collateralAssets.concat(
    extraCollateralAssetsWithAccountState
  );
};

const formatCometStateNoWallet = (
  cometResponse: CometStateResponse,
  market: MarketData | MarketDataLoaded,
  rewards: RewardsState
): CometStateNoWallet => {
  const { borrowAPR, earnAPR } = getCometAPRs(cometResponse);
  const baseAssetDollarPrice = getBaseAssetDollarPrice(cometResponse, market);

  const totalBaseSupplyInDollars = (cometResponse.totalSupply.toBigInt() * baseAssetDollarPrice.toBigInt()) /
    10n ** BigInt(cometResponse.baseAsset.decimals.toNumber());

  const totalBaseBorrowInDollars = (cometResponse.totalBorrow.toBigInt() * baseAssetDollarPrice.toBigInt()) /
    10n ** BigInt(cometResponse.baseAsset.decimals.toNumber());

  const state = {
    collateralAssets: cometResponse.collateralAssets.map((assetInfo) => ({
      address: assetInfo.collateralAsset,
      priceFeed: assetInfo.priceFeed,
      symbol: getAssetDisplaySymbol(assetInfo.collateralAsset, assetInfo.symbol, market.chainInformation),
      decimals: assetInfo.decimals.toNumber(),
      name: getAssetDisplayName(
        assetInfo.collateralAsset,
        sanitizeCollateralAssetName(assetInfo.name),
        market.chainInformation
      ),
      collateralFactor: assetInfo.collateralFactor.toBigInt(),
      liquidateCollateralFactor: assetInfo.liquidateCollateralFactor.toBigInt(),
      liquidationFactor: assetInfo.liquidationFactor.toBigInt(),
      supplyCap: assetInfo.supplyCap.toBigInt(),
      totalSupply: assetInfo.totalSupply.toBigInt(),
      price: adjustCollateralPrice(
        cometResponse.baseAsset.symbol,
        cometResponse.baseAsset.price.toBigInt(),
        assetInfo.price.toBigInt()
      ),
    })),
    totalBaseSupplyUsd: totalBaseSupplyInDollars,
    baseAsset: {
      address: cometResponse.baseAsset.baseAsset,
      symbol: getAssetDisplaySymbol(
        cometResponse.baseAsset.baseAsset,
        cometResponse.baseAsset.symbol,
        market.chainInformation
      ),
      decimals: cometResponse.baseAsset.decimals.toNumber(),
      minBorrow: cometResponse.baseAsset.minBorrow.toBigInt(),
      name: getAssetDisplayName(
        cometResponse.baseAsset.baseAsset,
        cometResponse.baseAsset.name,
        market.chainInformation
      ),
      priceFeed: cometResponse.baseAsset.priceFeed,
      balanceOfComet: cometResponse.baseAsset.balanceOfComet.toBigInt(),
      price: cometResponse.baseAsset.price.toBigInt(),
      baseAssetPriceInDollars: baseAssetDollarPrice.toBigInt(),
    },
    borrowAPR,
    earnAPR,
    ...getMarketRewardsAPRs(market, rewards, totalBaseSupplyInDollars, totalBaseBorrowInDollars),
    isRewardsLoading: rewards[0] === StateType.Loading
  };

  return [StateType.NoWallet, state];
};

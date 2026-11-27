import { BigNumber } from '@ethersproject/bignumber';
import { JsonRpcProvider, StaticJsonRpcProvider } from '@ethersproject/providers';
import { parseUnits } from '@ethersproject/units';
import { skipToken, useQuery } from '@tanstack/react-query';
import { Contract, Provider } from 'ethers-multicall';
import { useContext } from 'react';

import RewardsStateContext from '@contexts/RewardsStateContext';
import type { Web3 } from '@contexts/Web3Context';
import Comet from '@helpers/abis/Comet';
import ERC20 from '@helpers/abis/ERC20';
import { adjustCollateralPrice, getBaseAssetPriceFeed } from '@helpers/baseAssetPrice';
import { aprAt, RateModel } from '@helpers/interestRates';
import { isV2Market } from '@helpers/markets';
import { FACTOR_PRECISION } from '@helpers/numbers';
import { getMarketRewardsAPRs, MarketRewardsAPRs } from '@helpers/rewards';
import { getMarketDataUrlForMarket } from '@helpers/urls';
import { getV2State } from '@hooks/useV2MarketState';
import {
  MarketData,
  MarketDataLoaded,
  MarketDataState,
  MarketHistoricalBucket,
  MarketState,
  ProtocolAndMarketsState,
  StateType,
  TokenWithMarketState,
  V2ProtocolState,
  V3MarketApiBucket
} from '@types';


const MARKETS_REFRESH_INTERVAL = 300_000; // 5 mins

type ProtocolAndMarketsStateWithoutRewards = Omit<
  ProtocolAndMarketsState,
  keyof MarketRewardsAPRs | 'isRewardsLoading'
>;

type MarketStateWithoutRewards =
  | [StateType.Loading]
  | [StateType.Hydrated, ProtocolAndMarketsStateWithoutRewards | V2ProtocolState];

export function useMarketsState(web3: Web3, marketState: MarketDataState): MarketState {
  const rewardsState = useContext(RewardsStateContext);
  const provider = web3.read.provider;
  const market = marketState[0] === StateType.Hydrated ? marketState[1] : undefined;

  const { data = [StateType.Loading] } = useQuery({
    // The type is in the key, so a market refetches once its config loads
    queryKey: ['marketState', market?.chainInformation.chainId, market?.marketAddress, market?.type],
    queryFn: provider && market ? () => getState(provider, market) : skipToken,
    refetchInterval: MARKETS_REFRESH_INTERVAL,
  });

  const [stateType, protocolState] = data;

  if (stateType === StateType.Loading || !market) {
    return [StateType.Loading];
  }

  if (protocolState.type !== 'ProtocolAndMarketState') {
    return [stateType, protocolState];
  }

  const { baseAsset, totalBaseSupplyUsd, totalBorrow } = protocolState;

  const totalBorrowUsd = (totalBorrow * baseAsset.baseAssetPriceInDollars) / 10n ** BigInt(baseAsset.decimals);

  return [
    stateType,
    {
      ...protocolState,
      ...getMarketRewardsAPRs(market, rewardsState, totalBaseSupplyUsd, totalBorrowUsd),
      isRewardsLoading: rewardsState[0] === StateType.Loading,
    },
  ];
}

const getState = async (
  rawProvider: JsonRpcProvider,
  market: MarketData | MarketDataLoaded
): Promise<MarketStateWithoutRewards> => {
  if (isV2Market(market)) {
    return getV2State();
  }

  if (market.type === 'MarketData') return [StateType.Loading];

  const provider = new StaticJsonRpcProvider(rawProvider.connection);
  const ethcallProvider = new Provider(provider, market.chainInformation.chainId);

  const cometContract = new Contract(market.marketAddress, Comet);

  const [utilization, factorScaleBN]: [BigNumber, BigNumber] = await ethcallProvider.all([
    cometContract.getUtilization(),
    cometContract.factorScale(),
  ]);

  const factorScale = Number(factorScaleBN);
  const utilizationDescale = factorScale / 1e2;

  const utilizationIntervals = [...Array(101).keys()].map((n) => BigInt(n * utilizationDescale));

  const baseAssetDollarPriceFeed = getBaseAssetPriceFeed(market);

  const [
    reserves,
    totalSupplyBN,
    totalBorrowBN,
    targetReserves,
    baseTokenPriceInDollars,
    borrowKink,
    borrowBase,
    borrowSlopeLow,
    borrowSlopeHigh,
    supplyKink,
    supplyBase,
    supplySlopeLow,
    supplySlopeHigh,
  ]: BigNumber[] = await ethcallProvider.all([
    cometContract.getReserves(),
    cometContract.totalSupply(),
    cometContract.totalBorrow(),
    cometContract.targetReserves(),
    cometContract.getPrice(baseAssetDollarPriceFeed),
    cometContract.borrowKink(),
    cometContract.borrowPerSecondInterestRateBase(),
    cometContract.borrowPerSecondInterestRateSlopeLow(),
    cometContract.borrowPerSecondInterestRateSlopeHigh(),
    cometContract.supplyKink(),
    cometContract.supplyPerSecondInterestRateBase(),
    cometContract.supplyPerSecondInterestRateSlopeLow(),
    cometContract.supplyPerSecondInterestRateSlopeHigh(),
  ]);

  const rateFactorScale = factorScaleBN.toBigInt();
  const borrowRateModel: RateModel = {
    kink: borrowKink.toBigInt(),
    base: borrowBase.toBigInt(),
    slopeLow: borrowSlopeLow.toBigInt(),
    slopeHigh: borrowSlopeHigh.toBigInt(),
  };
  const supplyRateModel: RateModel = {
    kink: supplyKink.toBigInt(),
    base: supplyBase.toBigInt(),
    slopeLow: supplySlopeLow.toBigInt(),
    slopeHigh: supplySlopeHigh.toBigInt(),
  };

  const borrowRates: [bigint, bigint][] = utilizationIntervals.map((interval) => [
    interval,
    aprAt(interval, borrowRateModel, rateFactorScale),
  ]);
  const supplyRates: [bigint, bigint][] = utilizationIntervals.map((interval) => [
    interval,
    aprAt(interval, supplyRateModel, rateFactorScale),
  ]);

  const baseTokenContract = new Contract(market.baseAsset.address, ERC20);

  const priceCalls = market.collateralAssets.map((asset) => cometContract.getPrice(asset.priceFeed));
  const totalsCollateralCalls = market.collateralAssets.map((asset) => cometContract.totalsCollateral(asset.address));
  const collateralReservesCalls = market.collateralAssets.map((asset) =>
    cometContract.getCollateralReserves(asset.address)
  );

  const [baseTokenPrice, baseAssetBalanceOfComet, ...combinedCalls] = await ethcallProvider.all([
    cometContract.getPrice(market.baseAsset.priceFeed),
    baseTokenContract.balanceOf(market.marketAddress),
    ...totalsCollateralCalls,
    ...collateralReservesCalls,
  ]);

  // A reverting price feed reverts the whole multicall, so collateral prices are read on their own
  // and, if that fails, one by one, with a reverting feed priced at 0 like in the Sleuth query
  const collateralPrices: BigNumber[] = await ethcallProvider
    .all(priceCalls)
    .catch(() =>
      Promise.all(
        priceCalls.map((call) =>
          ethcallProvider
            .all([call])
            .then(([price]) => price as BigNumber)
            .catch(() => BigNumber.from(0))
        )
      )
    );

  const numAssets = market.collateralAssets.length;

  const prices = collateralPrices.map((price) => price.toBigInt());
  const totalSupplies = combinedCalls.slice(0, numAssets).map((tc) => tc.totalSupplyAsset.toBigInt());
  const collateralReserves = combinedCalls.slice(numAssets, numAssets * 2).map((cr) => cr.toBigInt());

  const baseAssetPrice = baseTokenPrice.toBigInt();

  const borrowAPR = aprAt(utilization.toBigInt(), borrowRateModel, rateFactorScale);
  const earnAPR = aprAt(utilization.toBigInt(), supplyRateModel, rateFactorScale);

  const totalSupply = totalSupplyBN.toBigInt();
  const totalBorrow = totalBorrowBN.toBigInt();

  const collateralAssets: TokenWithMarketState[] = await Promise.all(
    market.collateralAssets.map(async (asset, index) => {
      const liquidationPenalty = BigInt(1e18) - asset.liquidationFactor;
      const tokenWithState: TokenWithMarketState = {
        ...asset,
        liquidationPenalty,
        price: adjustCollateralPrice(market.baseAsset.symbol, baseAssetPrice, prices[index]),
        reserves: collateralReserves[index],
        totalSupply: totalSupplies[index],
      };

      return tokenWithState;
    })
  );

  let marketHistoryAsBuckets: MarketHistoricalBucket[] = [];
  try {
    const response = await fetch(getMarketDataUrlForMarket(market) + '/historical/summary');

    const responsePayload: V3MarketApiBucket[] = await response.json();
    marketHistoryAsBuckets = responsePayload
      .map((v3HistoryBucket) => {
        return {
          blockTimestamp: Number(v3HistoryBucket.timestamp * 1000),
          supplyTotal: Number(v3HistoryBucket.total_collateral_value),
          borrowTotal: Number(v3HistoryBucket.total_borrow_value),
          supplyRate: parseUnits(v3HistoryBucket.supply_apr, FACTOR_PRECISION).toBigInt(),
          borrowRate: parseUnits(v3HistoryBucket.borrow_apr, FACTOR_PRECISION).toBigInt(),
        };
      })
      .sort((a, b) => (a.blockTimestamp > b.blockTimestamp ? 1 : -1));
  } catch (e) {
    console.error('Error fetching historical market data: ', e);
  }

  const baseAssetWithState: ProtocolAndMarketsState['baseAsset'] = {
    ...market.baseAsset,
    balanceOfComet: baseAssetBalanceOfComet.toBigInt(),
    price: baseAssetPrice,
    baseAssetPriceInDollars: baseTokenPriceInDollars.toBigInt(),
  };

  const totalSupplyValueInDollars = (totalSupply * baseAssetWithState.baseAssetPriceInDollars) / 10n ** BigInt(baseAssetWithState.decimals);

  const state: ProtocolAndMarketsStateWithoutRewards = {
    baseAsset: baseAssetWithState,
    borrowRates,
    collateralAssets,
    cometAddress: market.marketAddress,
    totalBaseSupplyUsd: totalSupplyValueInDollars,
    factorScale,
    marketHistory: marketHistoryAsBuckets,
    reserves: reserves.toBigInt(),
    supplyRates,
    targetReserves: targetReserves.toBigInt(),
    totalBorrow,
    totalSupply,
    utilization: utilization.toBigInt(),
    type: 'ProtocolAndMarketState',
    borrowAPR: borrowAPR,
    earnAPR: earnAPR,
  };
  return [StateType.Hydrated, state];
};

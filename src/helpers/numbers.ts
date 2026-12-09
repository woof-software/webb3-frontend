import { DAYS_PER_YEAR } from '@helpers/constants';
import { BaseAssetWithAccountState, Currency, MeterRiskLevel, TokenWithAccountState } from '@types';

import { adjustValueForAeroAsset } from './baseAssetPrice';

export const FACTOR_PRECISION = 18;
export const PRICE_PRECISION = 8;
export const BASE_FACTOR = BigInt(10 ** FACTOR_PRECISION);
export const PRICE_SCALE = BigInt(10 ** PRICE_PRECISION);
export const BORROW_MAX_SCALE = 0.9999;
export const MAX_UINT256 = BigInt('115792089237316195423570985008687907853269984665640564039457584007913129639935');
export const REFRESH_INTERVAL = 40_000;
export const REWARDS_API_REFRESH_INTERVAL = 120_000;
export const TRX_REFRESH_INTERVAL = 20_000;

export const shouldShowValueInBaseAsset = (baseAssetSymbol: Currency, currencyFlag: Currency) => {
  return baseAssetSymbol === currencyFlag;
};

// TODO: Refactor getTokenValue
// This function considers currency toggle state and return the balance value either in baseAsset or usd value
export const getTokenValue = (
  value: bigint,
  currency: Currency,
  baseAssetPriceInDollarBitInt: bigint,
  baseAssetSymbol: string
) => {
  const baseAssetPriceInDollars = Number(baseAssetPriceInDollarBitInt) / 10 ** 8;
  let v = Number(value);
  if (currency === Currency.USD && baseAssetSymbol === 'RON') {
    return value;
  } else if (currency === Currency.USD && baseAssetSymbol !== 'USDC') {
    v *= baseAssetPriceInDollars;
    return BigInt(Math.round(v));
  } else if (currency === Currency.USDC && baseAssetSymbol === 'USDC') {
    v /= baseAssetPriceInDollars;
    return BigInt(Math.round(v));
  } else if (currency === Currency.RON && baseAssetSymbol === 'RON') {
    v *= baseAssetPriceInDollars;
    return BigInt(Math.round(v));
  }
  return value;
};

export const getValueInDollars = (value: bigint, baseAsset: BaseAssetWithAccountState) => {
  const { baseAssetPriceInDollars: baseAssetPriceInDollarBitInt, symbol } = baseAsset;
  const baseAssetPriceInDollars = Number(baseAssetPriceInDollarBitInt) / 10 ** 8;
  const v = Number(value);
  if (symbol === 'USDC') return value;
  if (symbol === 'AERO' || symbol === 'RON') return BigInt(Math.round(v));
  return BigInt(Math.round(v * baseAssetPriceInDollars));
};

export const getValueInBaseAsset = (value: bigint, baseAsset: BaseAssetWithAccountState) => {
  const { baseAssetPriceInDollars: baseAssetPriceInDollarBitInt, symbol } = baseAsset;
  const baseAssetPriceInDollars = Number(baseAssetPriceInDollarBitInt) / 10 ** 8;
  const v = Number(value);

  if (symbol === 'USDC') return BigInt(Math.round(v / baseAssetPriceInDollars));
  return value;
};

/** Converts a number, such as a value from the API, to a bigint with the given decimals, as Format takes. */
export const toBigInt = (value: number, decimals: number) => BigInt(Math.round(value * 10 ** decimals));

export const getCapacity = (
  capacity: 'borrow' | 'liquidation',
  baseAssetDecimals: number,
  baseAssetPrice: bigint,
  baseAssetSymbol: string,
  collateralAssets: TokenWithAccountState[]
): bigint => {
  const sum = collateralAssets.reduce(
    (acc, { balance, collateralFactor, decimals, liquidateCollateralFactor, price }) => {
      const dollarValue = (balance * price) / BigInt(10 ** decimals);
      const factor = capacity === 'borrow' ? collateralFactor : liquidateCollateralFactor;
      const borrowValue = (dollarValue * factor) / BASE_FACTOR;
      return acc + borrowValue;
    },
    BigInt(0)
  );
  return (sum * BigInt(10 ** baseAssetDecimals)) / adjustValueForAeroAsset(BigInt(1), baseAssetSymbol, baseAssetPrice);
};

export const getRewardsAPR = (
  compPerDay: bigint,
  rewardsAssetPrice: bigint,
  totalBase: bigint,
) => {
  if (totalBase <= 0n) return 0n;

  return (rewardsAssetPrice * compPerDay * DAYS_PER_YEAR) / totalBase;
};

export const getCollateralValue = (collateralAssets: TokenWithAccountState[]): bigint => {
  return collateralAssets.reduce(
    (acc, { balance, decimals, price }) => acc + (balance * price) / BigInt(10 ** decimals),
    BigInt(0)
  );
};

export const getLiquidationPoint = (collateralValue: bigint, riskPercentage: number): bigint => {
  return (collateralValue * BigInt(Math.min(100, riskPercentage))) / 100n;
};

export const getRiskLevelAndPercentage = (numerator: bigint, denominator: bigint): [MeterRiskLevel, number, string] => {
  const percentage = denominator === 0n ? 0 : Math.round(Number((numerator * 10_000n) / denominator) / 100);
  let riskLevel: MeterRiskLevel;

  if (percentage > 80) {
    riskLevel = MeterRiskLevel.High;
  } else if (percentage > 60) {
    riskLevel = MeterRiskLevel.Medium;
  } else {
    riskLevel = MeterRiskLevel.Low;
  }

  const percentageFill = percentage > 100 ? '100%' : percentage < 0 ? '0%' : `${percentage}%`;
  return [riskLevel, percentage, percentageFill];
};

export function exp(i: number, d = 0, r = 6): bigint {
  return (BigInt(Math.floor(i * 10 ** Number(r))) * 10n ** BigInt(d)) / 10n ** BigInt(r);
}

export const takePercentage = (x: bigint, percentage: number): bigint => {
  const percentageFactor = exp(percentage, FACTOR_PRECISION);
  return (x * percentageFactor) / BASE_FACTOR;
};

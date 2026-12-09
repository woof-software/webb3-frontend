import { formatUnits } from '@ethersproject/units';

import { Currency } from '@types';

import { BASE_FACTOR, FACTOR_PRECISION, PRICE_PRECISION, PRICE_SCALE } from './numbers';

/** `compact` (default) shortens values from 100K: 1.17M instead of 1,170,000. */
export type View = 'standard' | 'compact';

type AmountOptions = { view?: View; roundUp?: boolean };

const COMPACT_FROM = 100_000n;

// From 0.99995 a price rounds to 1 with 4 significant digits, so it is shown as $1.00.
const PRICE_ROUNDS_TO_ONE = PRICE_SCALE - PRICE_SCALE / 20_000n;

// The value goes to Intl as a decimal string, so it is rounded once and without float error.
const formatDecimal = (
  value: bigint,
  decimals: number,
  options: Intl.NumberFormatOptions
) => {
  return new Intl.NumberFormat('en-US', options).format(formatUnits(value, decimals) as `${number}`);
};

/**
 * Formats a token amount. Rounds down, or up with `roundUp` (debt).
 * @example
 * amount(0n, 6) -> '0'
 * amount(16_543_210n, 9) -> '0.01654'
 * amount(99n, 6) -> '< 0.0001'
 * amount(104_560_000n, 6) -> '104.56'
 * amount(3_004_180_000n, 6) -> '3,004.18'
 * amount(1_170_000_000_000n, 6) -> '1.17M'
 * amount(1_170_000_000_000n, 6, { view: 'standard' }) -> '1,170,000'
 */
export const amount = (
  value: bigint,
  decimals: number,
  { view = 'compact', roundUp = false }: AmountOptions = {}
) => {
  const unit = 10n ** BigInt(decimals);

  if (value > 0n && value * 10_000n < unit) {
    return '< 0.0001';
  }

  const options: Intl.NumberFormatOptions = { roundingMode: roundUp ? 'ceil' : 'floor' };

  if (view === 'compact' && value >= COMPACT_FROM * unit) {
    options.notation = 'compact';
    options.maximumFractionDigits = 2;
  } else if (value >= 1000n * unit) {
    options.maximumFractionDigits = 2;
  } else if (value >= unit) {
    options.maximumFractionDigits = 4;
  } else {
    options.maximumSignificantDigits = 4;
    options.maximumFractionDigits = 6;
    options.roundingPriority = 'lessPrecision';
  }

  return formatDecimal(value, decimals, options);
};

/**
 * Formats a USD value. Rounds down, or up with `roundUp` (debt).
 * @example
 * usd(0n, 8) -> '$0'
 * usd(99n, 8) -> '< $0.01'
 * usd(125_000_000_000n, 8) -> '$1,250.00'
 * usd(10_450_000_000_000n, 8) -> '$104.5K'
 * usd(10_450_000_000_000n, 8, { view: 'standard' }) -> '$104,500.00'
 */
export const usd = (
  value: bigint,
  decimals: number,
  { view = 'compact', roundUp = false }: AmountOptions = {}
) => {
  const unit = 10n ** BigInt(decimals);

  if (value === 0n) {
    return '$0';
  }

  if (value > 0n && value * 100n < unit) {
    return '< $0.01';
  }

  const options: Intl.NumberFormatOptions = {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
    roundingMode: roundUp ? 'ceil' : 'floor',
  };

  if (view === 'compact' && value >= COMPACT_FROM * unit) {
    options.notation = 'compact';
  } else {
    options.minimumFractionDigits = 2;
  }

  return formatDecimal(value, decimals, options);
};

/**
 * Formats a decimal string, such as an amount from the transaction history API, as amount() does
 * in the standard view. Returns a string that is not a plain decimal as it is.
 * @example
 * decimalAmount('1028361.3153') -> '1,028,361.31'
 * decimalAmount('500.00') -> '500'
 */
export const decimalAmount = (value: string) => {
  if (!/^\d+(\.\d+)?$/.test(value)) {
    return value;
  }

  const [whole, fraction = ''] = value.split('.');
  return amount(BigInt(whole + fraction), fraction.length, { view: 'standard' });
};

/**
 * Formats a value in the selected currency: USD as usd(), any other currency as amount() with its symbol.
 * @example
 * inCurrency(125_000_000_000n, 8, Currency.USD) -> '$1,250.00'
 * inCurrency(1_250_000_000n, 6, Currency.WETH) -> '1,250 WETH'
 */
export const inCurrency = (
  value: bigint,
  decimals: number,
  currency: Currency,
  options?: AmountOptions
) => {
  if (currency === Currency.USD) {
    return usd(value, decimals, options);
  }

  return `${amount(value, decimals, options)} ${currency}`;
};

/**
 * Formats a price with PRICE_PRECISION decimals in the selected currency: USD with `$`, any other
 * currency with its symbol. Rounds to the nearest value.
 * @example
 * price(125_000_000_000n) -> '$1,250.00'
 * price(99_996_000n) -> '$1.00'
 * price(4_321_490n) -> '$0.04321'
 * price(41_200n, Currency.WETH) -> '0.000412 WETH'
 */
export const price = (
  value: bigint,
  currency = Currency.USD
) => {
  const options: Intl.NumberFormatOptions = {};

  if (value >= PRICE_ROUNDS_TO_ONE) {
    options.minimumFractionDigits = 2;
    options.maximumFractionDigits = 2;
  } else {
    options.maximumSignificantDigits = 4;
  }

  if (currency === Currency.USD) {
    return formatDecimal(value, PRICE_PRECISION, { ...options, style: 'currency', currency: 'USD' });
  }

  return `${formatDecimal(value, PRICE_PRECISION, options)} ${currency}`;
};

/**
 * Formats a rate (APR, utilization) with FACTOR_PRECISION decimals. Rounds to the nearest value.
 * @example
 * rate(0n) -> '0%'
 * rate(10n ** 13n) -> '< 0.01%'
 * rate(45_600_000_000_000_000n) -> '4.56%'
 */
export const rate = (value: bigint) => {
  if (value === 0n) {
    return '0%';
  }

  if (value > 0n && value * 10_000n < BASE_FACTOR) {
    return '< 0.01%';
  }

  return formatDecimal(value, FACTOR_PRECISION, {
    style: 'percent',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
};

/**
 * Formats a collateral, liquidation or penalty factor with FACTOR_PRECISION decimals.
 * Rounds down: a rounded-up factor would make a position look safer than it is.
 * @example
 * factor(780_000_000_000_000_000n) -> '78%'
 * factor(775_000_000_000_000_000n) -> '77.5%'
 */
export const factor = (value: bigint) => {
  return formatDecimal(
    value,
    FACTOR_PRECISION,
    {
      style: 'percent',
      maximumFractionDigits: 2,
      roundingMode: 'floor'
    }
  );
};

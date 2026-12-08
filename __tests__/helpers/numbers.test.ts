import {
  getTokenValue,
  getValueInDollars,
  getValueInBaseAsset,
  shouldShowValueInBaseAsset,
  PRICE_PRECISION, getRewardsAPR, FACTOR_PRECISION
} from '@helpers/numbers';
import { Currency } from '@types';

describe('getRewardsAPR', () => {
  it('computes APR at FACTOR_PRECISION from compPerDay (wei/day) and price/totalBase at PRICE_PRECISION', () => {
    const compPerDay = 100n * 10n ** 18n;
    const rewardsAssetPrice = 60n * 10n ** BigInt(PRICE_PRECISION);
    const totalBase = 10_000_000n * 10n ** BigInt(PRICE_PRECISION);

    const result = getRewardsAPR(compPerDay, rewardsAssetPrice, totalBase);

    const expectedApr = (100 * 60 * 365) / 10_000_000;
    const expected = BigInt(Math.round(expectedApr * 10 ** FACTOR_PRECISION));

    expect(result).toBe(expected);
  });

  it('returns 0n when totalBase is zero or negative (guards against division by zero)', () => {
    expect(getRewardsAPR(100n, 100n, 0n)).toBe(0n);
    expect(getRewardsAPR(100n, 100n, -1n)).toBe(0n);
  });

  it('is not symmetric in rewardsAssetPrice vs totalBase — catches accidental argument swap', () => {
    const a = getRewardsAPR(100n, 200n, 1_000_000n);
    const b = getRewardsAPR(100n, 1_000_000n, 200n); // swapped
    expect(a).not.toBe(b);
  });
});

describe('getTokenValue', () => {
  it('should return the ETH balance value in USD when toggled currency is USD ', () => {
    const result = getTokenValue(2n, Currency.USD, 150000000000n, 'ETH');
    expect(result).toEqual(3000n);
  });

  it('should return the ETH balance value in ETH when toggled currency is ETH ', () => {
    const result = getTokenValue(2n, Currency.ETH, 150000000000n, 'ETH');
    expect(result).toEqual(2n);
  });

  it('should return the USDC balance value in USDC when toggled currency is USDC', () => {
    const result = getTokenValue(20000000000000n, Currency.USDC, 100000020n, 'USDC');
    expect(result).toEqual(19999996000001n);
  });

  it('should return the USDC balance value in USD when toggled currency is USD', () => {
    const result = getTokenValue(200000000n, Currency.USDC, 100000020n, 'USD');
    expect(result).toEqual(200000000n);
  });
});

describe('getValueInDollars', () => {
  const baseAssetInUSDC = {
    address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    allowance: 0n,
    balance: 0n,
    balanceOfComet: 50157546183503n,
    baseAssetPriceInDollars: 100020042n,
    borrowCapacity: 0n,
    bulkerAllowance: 0n,
    decimals: 6,
    minBorrow: 100000000n,
    name: 'USD Coin',
    price: 100020042n,
    priceFeed: '0x8fFfFfd4AfB6115b954Bd326cbe7B4BA576818f6',
    symbol: 'USDC',
    walletBalance: 0n,
  };

  const baseAssetInETH = {
    address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    allowance: 115792089237316195423570985008687907853269984665640564039457584007913129639935n,
    balance: 0n,
    balanceOfComet: 5474895387241805566984n,
    baseAssetPriceInDollars: 149356000000n,
    borrowCapacity: 0n,
    bulkerAllowance: 115792089237316195423570985008687907853269984665640564039457584007913129639935n,
    decimals: 18,
    minBorrow: 100000000000000000n,
    name: 'Ether',
    price: 100020042n,
    priceFeed: '0xD72ac1bCE9177CFe7aEb5d0516a38c88a64cE0AB',
    symbol: 'ETH',
    walletBalance: 0n,
  };

  it('should return the value in dollars when base asset is USDC', () => {
    const result = getValueInDollars(BigInt(1.2345e8), baseAssetInUSDC);
    expect(result).toEqual(123450000n);
  });

  it('should return the value in dollars when base asset is ETH', () => {
    const result = getValueInDollars(BigInt(1.2345e8), baseAssetInETH);
    expect(result).toEqual(184379982000n);
  });
});

describe('getValueInBaseAsset', () => {
  const baseAssetInUSDC = {
    address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    allowance: 0n,
    balance: 0n,
    balanceOfComet: 50157546183503n,
    baseAssetPriceInDollars: 100020042n,
    borrowCapacity: 0n,
    bulkerAllowance: 0n,
    decimals: 6,
    minBorrow: 100000000n,
    name: 'USD Coin',
    price: 100020042n,
    priceFeed: '0x8fFfFfd4AfB6115b954Bd326cbe7B4BA576818f6',
    symbol: 'USDC',
    walletBalance: 0n,
  };

  const baseAssetInETH = {
    address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    allowance: 115792089237316195423570985008687907853269984665640564039457584007913129639935n,
    balance: 0n,
    balanceOfComet: 5474895387241805566984n,
    baseAssetPriceInDollars: 149356000000n,
    borrowCapacity: 0n,
    bulkerAllowance: 115792089237316195423570985008687907853269984665640564039457584007913129639935n,
    decimals: 18,
    minBorrow: 100000000000000000n,
    name: 'Ether',
    price: 100020042n,
    priceFeed: '0xD72ac1bCE9177CFe7aEb5d0516a38c88a64cE0AB',
    symbol: 'ETH',
    walletBalance: 0n,
  };

  it('should return the value in USDC when base asset is USDC', () => {
    const result = getValueInBaseAsset(BigInt(1.2345e8), baseAssetInUSDC);
    expect(result).toEqual(123425263n);
  });

  it('should return the value in ETH when base asset is ETH', () => {
    const result = getValueInBaseAsset(BigInt(1.2345e8), baseAssetInETH);
    expect(result).toEqual(123450000n);
  });
});

describe('shouldShowValueInBaseAsset', () => {
  it('should return should display in base asset flag true', () => {
    const result = shouldShowValueInBaseAsset(Currency.ETH, Currency.ETH);
    expect(result).toEqual(true);
  });

  it('should return should display in base asset flag true', () => {
    const result = shouldShowValueInBaseAsset(Currency.USDC, Currency.USDC);
    expect(result).toEqual(true);
  });

  it('should return should display in base asset flag false', () => {
    const result = shouldShowValueInBaseAsset(Currency.USD, Currency.ETH);
    expect(result).toEqual(false);
  });

  it('should return should display in base asset flag false', () => {
    const result = shouldShowValueInBaseAsset(Currency.USD, Currency.USDC);
    expect(result).toEqual(false);
  });
});

import * as Format from '@helpers/format';
import { Currency } from '@types';

describe('Format.amount', () => {
  it.each([
    [0n, 8, '0'],
    [1_650_000n, 8, '0.0165'],
    [16_543_210n, 9, '0.01654'],
    [123_456n, 6, '0.1234'],
    [123_456n, 9, '0.000123'],
    [99n, 6, '< 0.0001'],
    [104_560_000n, 6, '104.56'],
    [1_999_999_999n, 6, '1,999.99'],
  ])('formats %p with %p decimals as %p', (value, decimals, expected) => {
    expect(Format.amount(value, decimals)).toBe(expected);
  });

  it('rounds debt up', () => {
    expect(Format.amount(104_560_001n, 6, { roundUp: true })).toBe('104.5601');
    expect(Format.amount(1_000_001n, 9, { roundUp: true })).toBe('0.001001');
  });

  it('shortens values from 100K by default', () => {
    expect(Format.amount(99_999_990_000n, 6)).toBe('99,999.99');
    expect(Format.amount(104_500_000_000n, 6)).toBe('104.5K');
    expect(Format.amount(1_179_999_000_000n, 6)).toBe('1.17M');
    expect(Format.amount(1_179_999_000_000n, 6, { roundUp: true })).toBe('1.18M');
  });

  it('keeps the full value in the standard view', () => {
    expect(Format.amount(44_500_000_123_456n, 6, { view: 'standard' })).toBe('44,500,000.12');
  });
});

describe('Format.usd', () => {
  it.each([
    [0n, '$0'],
    [99n, '< $0.01'],
    [125_000_000n, '$1.25'],
    [125_099_999_999n, '$1,250.99'],
  ])('formats %p as %p', (value, expected) => {
    expect(Format.usd(value, 8)).toBe(expected);
  });

  it('rounds debt up', () => {
    expect(Format.usd(125_000_001n, 8, { roundUp: true })).toBe('$1.26');
  });

  it('shortens values from 100K by default', () => {
    expect(Format.usd(10_450_000_000_000n, 8)).toBe('$104.5K');
    expect(Format.usd(9_999_900_000_000n, 8)).toBe('$99,999.00');
  });

  it('keeps the full value in the standard view', () => {
    expect(Format.usd(10_450_000_000_000n, 8, { view: 'standard' })).toBe('$104,500.00');
  });
});

describe('Format.decimalAmount', () => {
  it('formats a decimal string as an amount', () => {
    expect(Format.decimalAmount('1028361.3153')).toBe('1,028,361.31');
    expect(Format.decimalAmount('500.00')).toBe('500');
    expect(Format.decimalAmount('12.08275')).toBe('12.0827');
    expect(Format.decimalAmount('0.00000004')).toBe('< 0.0001');
  });

  it('returns a string that is not a plain decimal as it is', () => {
    expect(Format.decimalAmount('12,000.000')).toBe('12,000.000');
  });
});

describe('Format.inCurrency', () => {
  it('formats USD as a dollar value and other currencies as an amount with the symbol', () => {
    expect(Format.inCurrency(10_450_000_000_000n, 8, Currency.USD)).toBe('$104.5K');
    expect(Format.inCurrency(1_250_000_000n, 6, Currency.WETH)).toBe('1,250 WETH');
    expect(Format.inCurrency(1_250_000_001n, 6, Currency.WETH, { roundUp: true })).toBe('1,250.01 WETH');
  });
});

describe('Format.price', () => {
  it.each([
    [0n, '$0'],
    [125_000_000_000n, '$1,250.00'],
    [125_000_500_000n, '$1,250.01'],
    [4_321_490n, '$0.04321'],
    [50_000_000n, '$0.5'],
  ])('formats %p as %p', (value, expected) => {
    expect(Format.price(value)).toBe(expected);
  });

  it('formats a price in another currency with its symbol', () => {
    expect(Format.price(41_200n, Currency.WETH)).toBe('0.000412 WETH');
    expect(Format.price(2_543_210_000n, Currency.WETH)).toBe('25.43 WETH');
  });
});

describe('Format.rate', () => {
  it.each([
    [0n, '0%'],
    [10n ** 13n, '< 0.01%'],
    [45_650_000_000_000_000n, '4.57%'],
    [100_000_000_000_000_000n, '10.00%'],
    [-45_600_000_000_000_000n, '-4.56%'],
  ])('formats %p as %p', (value, expected) => {
    expect(Format.rate(value)).toBe(expected);
  });
});

describe('Format.factor', () => {
  it.each([
    [0n, '0%'],
    [780_000_000_000_000_000n, '78%'],
    [775_000_000_000_000_000n, '77.5%'],
    [825_599_000_000_000_000n, '82.55%'],
  ])('formats %p as %p', (value, expected) => {
    expect(Format.factor(value)).toBe(expected);
  });
});

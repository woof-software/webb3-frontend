import NumberWithMutedFraction from '@components/NumberWithMutedFraction';
import * as Format from '@helpers/format';
import { getCapacity, getTokenValue } from '@helpers/numbers';
import { BaseAssetWithAccountState, Currency, TokenWithAccountState } from '@types';

type UnwrappedAssetTooltipContentProps = {
  asset: TokenWithAccountState;
  baseAsset: BaseAssetWithAccountState;
  wrappedAsset: TokenWithAccountState;
  currency: Currency;
};

const UnwrappedAssetTooltipContent = ({
  asset,
  baseAsset,
  wrappedAsset,
  currency,
}: UnwrappedAssetTooltipContentProps) => {
  const assetWithAccountState = asset;
  const { symbol, baseAssetPriceInDollars } = baseAsset;
  const oraclePriceInDollars = getTokenValue(asset.price, currency, baseAssetPriceInDollars, symbol);
  const price = Format.price(oraclePriceInDollars, currency);

  const walletBalance = Format.amount(assetWithAccountState.walletBalance, assetWithAccountState.decimals);

  const rawBorrowPotential = getCapacity('borrow', baseAsset.decimals, baseAsset.price, baseAsset.symbol, [
    { ...assetWithAccountState, balance: assetWithAccountState.walletBalance },
  ]);
  const borrowPotentialValue = getTokenValue(rawBorrowPotential, currency, baseAssetPriceInDollars, symbol);
  const borrowPotential = Format.inCurrency(borrowPotentialValue, baseAsset.decimals, currency, { view: 'standard' });

  let wrappedAssetPrice = '';
  let exchangeRate = '1';
  if (wrappedAsset !== undefined) {
    const wrappedAssetPriceInDollars = getTokenValue(
      wrappedAsset.price,
      currency,
      baseAssetPriceInDollars,
      wrappedAsset.symbol
    );
    wrappedAssetPrice = Format.price(wrappedAssetPriceInDollars, currency);

    // A reverting price feed prices the wrapped asset at 0, which would divide by zero
    const wstEthPerStEth =
      wrappedAsset.price && (asset.price * BigInt(10 ** wrappedAsset.decimals)) / wrappedAsset.price;
    exchangeRate = Format.amount(wstEthPerStEth, wrappedAsset.decimals, { view: 'standard' });
  }

  const getContent = () => (
    <>
      <div className="tooltip__definition-list__item">
        <dt>Oracle Price</dt>
        <dd>{price}</dd>
      </div>
      <div className="tooltip__definition-list__item tooltip__definition-list--short-description">
        <dt>Exchange Rate</dt>
        <dd>
          1&nbsp;
          <span className="text-color--3">{asset.symbol} =</span>
          &nbsp;<NumberWithMutedFraction value={exchangeRate} />
          <span className="text-color--3"> {wrappedAsset?.symbol}</span>
        </dd>
      </div>
      <div className="tooltip__definition-list__item yield-bearing-asset-msg">
        {'Rebasing tokens are automatically wrapped when supplied to Compound to enable yield on protocol balances.'}
      </div>
      {wrappedAsset && (
        <>
          <div className="divider"></div>
          <div className="tooltip__definition-list__item">
            <dt>{wrappedAsset.symbol} Oracle Price</dt>
            <dd>{wrappedAssetPrice}</dd>
          </div>
          <div className="tooltip__definition-list__item">
            <dt>{wrappedAsset.symbol} Collateral Factor</dt>
            <dd>{Format.factor(asset.collateralFactor)}</dd>
          </div>
          <div className="tooltip__definition-list__item">
            <dt>{wrappedAsset.symbol} Liquidation Factor</dt>
            <dd>{Format.factor(wrappedAsset.liquidateCollateralFactor)}</dd>
          </div>
        </>
      )}
      <div className="divider"></div>
      <div className="tooltip__definition-list__item">
        <dt>Wallet Balance</dt>
        <dd>{walletBalance}</dd>
      </div>
      <div className="tooltip__definition-list__item">
        <dt>Borrow Potential</dt>
        <dd>{borrowPotential}</dd>
      </div>
    </>
  );

  return (
    <div className="tooltip__content L4">
      <h4 className="tooltip__header body--emphasized text-color--1">{asset.name}</h4>
      <dl className="tooltip__definition-list body">{getContent()}</dl>
    </div>
  );
};

export default UnwrappedAssetTooltipContent;

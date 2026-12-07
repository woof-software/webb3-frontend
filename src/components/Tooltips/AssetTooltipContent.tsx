import * as Format from '@helpers/format';
import { getCapacity, PRICE_PRECISION, getTokenValue } from '@helpers/numbers';
import { BaseAssetWithAccountState, Currency, TokenWithAccountState, TokenWithState } from '@types';

type AssetTooltipContentProps = {
  asset: TokenWithState | TokenWithAccountState;
  baseAsset?: BaseAssetWithAccountState;
  currency: Currency;
  isHydrated?: boolean;
};

const AssetTooltipContent = ({ asset, baseAsset, currency, isHydrated = false }: AssetTooltipContentProps) => {
  let price = Format.amount(asset.price, PRICE_PRECISION, { view: 'standard' });

  let getContent = (price: string) => (
    <>
      <div className="tooltip__definition-list__item">
        <dt>Oracle Price</dt>
        <dd>{price}</dd>
      </div>
      <div className="tooltip__definition-list__item">
        <dt>Collateral Factor</dt>
        <dd>{Format.factor(asset.collateralFactor)}</dd>
      </div>
      <div className="tooltip__definition-list__item">
        <dt>Liquidation Factor</dt>
        <dd>{Format.factor(asset.liquidateCollateralFactor)}</dd>
      </div>
    </>
  );

  if (baseAsset !== undefined && isHydrated) {
    const assetWithAccountState = asset as TokenWithAccountState;
    const { symbol, baseAssetPriceInDollars } = baseAsset;
    const oraclePriceInDollars = getTokenValue(asset.price, currency, baseAssetPriceInDollars, symbol);
    price = Format.price(oraclePriceInDollars, currency);

    const balance = Format.amount(assetWithAccountState.balance, assetWithAccountState.decimals);
    const rawBorrowCapacity = getCapacity('borrow', baseAsset.decimals, baseAsset.price, baseAsset.symbol, [
      assetWithAccountState,
    ]);
    const borrowCapacityValue = getTokenValue(rawBorrowCapacity, currency, baseAssetPriceInDollars, symbol);
    const borrowCapacity = Format.inCurrency(borrowCapacityValue, baseAsset.decimals, currency, { view: 'standard' });
    const walletBalance = Format.amount(assetWithAccountState.walletBalance, assetWithAccountState.decimals);

    const rawBorrowPotential = getCapacity('borrow', baseAsset.decimals, baseAsset.price, baseAsset.symbol, [
      { ...assetWithAccountState, balance: assetWithAccountState.walletBalance },
    ]);
    const borrowPotentialValue = getTokenValue(rawBorrowPotential, currency, baseAssetPriceInDollars, symbol);
    const borrowPotential = Format.inCurrency(borrowPotentialValue, baseAsset.decimals, currency, { view: 'standard' });

    getContent = (price) => (
      <>
        <div className="tooltip__definition-list__item">
          <dt>Oracle Price</dt>
          <dd>{price}</dd>
        </div>
        <div className="tooltip__definition-list__item">
          <dt>Collateral Factor</dt>
          <dd>{Format.factor(asset.collateralFactor)}</dd>
        </div>
        <div className="tooltip__definition-list__item">
          <dt>Liquidation Factor</dt>
          <dd>{Format.factor(asset.liquidateCollateralFactor)}</dd>
        </div>
        <div className="divider"></div>
        <div className="tooltip__definition-list__item">
          <dt>Protocol Balance</dt>
          <dd>{balance}</dd>
        </div>
        <div className="tooltip__definition-list__item">
          <dt>Borrow Capacity</dt>
          <dd>{borrowCapacity}</dd>
        </div>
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
  }

  return (
    <div className="tooltip__content L4">
      <h4 className="tooltip__header body--emphasized text-color--1">{asset.name}</h4>
      <dl className="tooltip__definition-list body">{getContent(price)}</dl>
    </div>
  );
};

export default AssetTooltipContent;

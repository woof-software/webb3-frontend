import MarketNetworkIcon from '@components/MarketNetworkIcon';
import NumberWithMutedFraction from '@components/NumberWithMutedFraction';
import { useCurrencyContext } from '@contexts/CurrencyContext';

export const Balance = ({ value }: { value: string }) => {
  const { baseAssetSymbol, counterCurrency } = useCurrencyContext();
  return (
    <div className="meta">
      {counterCurrency !== 'USD' && <MarketNetworkIcon icon={baseAssetSymbol} />}
      <NumberWithMutedFraction
        value={value}
        fractionClassName={`text-color--${counterCurrency === 'USD' ? '1' : '2'}`}
      />
    </div>
  );
};

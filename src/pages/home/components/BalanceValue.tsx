import { SwitchToggle } from '@components/Icons/SwitchToggle';
import MarketNetworkIcon from '@components/MarketNetworkIcon';
import NumberWithMutedFraction from '@components/NumberWithMutedFraction';
import { useCurrencyContext } from '@contexts/CurrencyContext';

export const BalanceValue = ({ value }: { value: string }) => {
  const { currency, showCurrencyToggle } = useCurrencyContext();
  return (
    <h1 className="L0 heading heading--emphasized">
      {showCurrencyToggle && <SwitchToggle className="toggle" />}
      {currency !== 'USD' && (
        <span className="toggle-icon-wrapper">
          <MarketNetworkIcon icon={currency} />
        </span>
      )}
      <NumberWithMutedFraction value={value} fractionClassName={`text-color--${currency === 'USD' ? '1' : '2'}`} />
    </h1>
  );
};

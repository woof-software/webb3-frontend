type NumberWithMutedFractionProps = {
  value: string;
  fractionClassName?: string;
};

const NumberWithMutedFraction = (props: NumberWithMutedFractionProps) => {
  const {value, fractionClassName = 'text-color--3'} = props;
  const [whole, fraction] = value.split('.');

  return (
    <>
      {whole}
      {fraction !== undefined && <span className={fractionClassName}>.{fraction}</span>}
    </>
  );
};

export default NumberWithMutedFraction;

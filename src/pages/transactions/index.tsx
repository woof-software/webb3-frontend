import { format } from 'date-fns';
import { ReactElement, useCallback, useEffect, useRef } from 'react';

import { CircleExclamation, Wallet } from '@components/Icons';
import { Web3 } from '@contexts/Web3Context';
import { useMarkets } from '@hooks/useMarkets';
import { useTransactionHistory } from '@hooks/useTransactionHistory';
import { StateType, TransactionHistoryItem } from '@types';

import TransactionRowByMonth from './components/TransactionRowByMonth';
import TransactionRowLoader from './components/TransactionRowLoader';

const EmptyTransactions = ({ account }: { account: boolean }) => (
  <>
    {account ? (
      <div className="unit-transaction__info">
        <div className="unit-transaction__info__empty-icon">
          <CircleExclamation className="svg--icon--3" />
        </div>
        <div className="transaction__text-holder" aria-label="No transactions">
          <p className="L4 body--emphasized text-color--3">No transactions found</p>
          <p className="L4 meta text-color--3 ">for this address</p>
        </div>
      </div>
    ) : (
      <div className="unit-transaction__info">
        <div className="unit-transaction__info__empty-icon">
          <Wallet className="svg--icon--3" />
        </div>
        <div className="transaction__text-holder">
          <p className="L4 body--emphasized text-color--3" aria-label="No wallet">
            No wallet connected
          </p>
          <p className="L4 meta text-color--3" aria-label="Connect wallet">
            Connect a wallet to view transactions
          </p>
        </div>
      </div>
    )}
    <div className="transaction-history__month__end transaction-history__month__end--full">
      <div className="divider"></div>
      <div className="transaction-history__month__end__text">
        <span className="L4 meta text-color--3">End</span>
      </div>
    </div>
  </>
);

const aggregateTransactionDataByMonth = (
  items: TransactionHistoryItem[]
): { [key: string]: TransactionHistoryItem[] } => {
  return items.reduce((acc: { [key: string]: TransactionHistoryItem[] }, item) => {
    const monthString = format(new Date(item.timestamp * 1000), 'MMM yyyy');
    acc[monthString] = acc[monthString] || [];
    acc[monthString].push(item);
    return acc;
  }, {});
};

const TransactionHistory = ({ web3 }: { web3: Web3 }) => {
  const [marketsStateType] = useMarkets();
  const { state, hasNextPage, fetchNextPage } = useTransactionHistory(web3);
  const [transactionsStateType, transactionsState] = state;

  const observer = useRef<IntersectionObserver | null>(null);

  const loadMoreElementRef = useCallback(
    (node: HTMLDivElement | null) => {
      observer.current?.disconnect();

      if (node) {
        observer.current = new IntersectionObserver((entries) => entries[0].isIntersecting && fetchNextPage());
        observer.current.observe(node);
      }
    },
    [fetchNextPage]
  );

  useEffect(() => {
    return () => observer?.current?.disconnect();
  }, []);

  let content: ReactElement = <></>;
  if (transactionsStateType === StateType.Loading || marketsStateType === StateType.Loading) {
    content = <TransactionRowLoader key={`transaction-loader`} count={5} />;
  } else if (transactionsStateType === StateType.NoWallet) {
    content = <EmptyTransactions account={false} />;
  } else if (transactionsStateType === StateType.Hydrated && transactionsState?.items.length === 0) {
    content = <EmptyTransactions account={true} />;
  } else if (transactionsState && transactionsState.itemCount > 0) {
    const aggregatedData = aggregateTransactionDataByMonth(transactionsState?.items);
    const { account } = transactionsState;
    content = (
      <>
        {Object.keys(aggregatedData).map((month, index) => {
          return (
            <TransactionRowByMonth
              key={`${index}-${month.split(' ').join('-')}`}
              month={month}
              transactions={aggregatedData[month] || []}
              account={account}
            />
          );
        })}
        {hasNextPage ? (
          <div ref={loadMoreElementRef}>
            <TransactionRowLoader count={3} />
          </div>
        ) : (
          <div className="transaction-history__month__end">
            <div className="divider"></div>
            <div className="transaction-history__month__end__text">
              <span className="L4 meta text-color--3">End</span>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="page transactions">
      <div className="hero-panel text-color--1">
        <h1 className="L0 heading heading--emphasized">
          <span>Transactions</span>
        </h1>
      </div>
      <div className="grid-container">
        <div className="transactions__content grid-column--7">{content}</div>
        <div className="transactions__sidebar grid-column--4">{/* filters place holder */}</div>
      </div>
    </div>
  );
};

export default TransactionHistory;

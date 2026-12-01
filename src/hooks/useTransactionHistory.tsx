import { skipToken, useInfiniteQuery } from '@tanstack/react-query';

import { CircleMinus, CirclePlus, CircleRightArrow } from '@components/Icons';
import { Web3 } from '@contexts/Web3Context';
import { getShortAddress } from '@helpers/address';
import { convertApiResponse } from '@helpers/functions';
import { getTransactionHistoryEndpoint } from '@helpers/urls';
import {
  StateType,
  TransactionActionType,
  TransactionHistoryApiResponse,
  TransactionHistoryItem,
  TransactionsState,
} from '@types';

export const LIMIT = 30;
export const TRANSACTION_HISTORY_QUERY_KEY = 'transactionHistory';
const TRANSACTIONS_REFRESH_INTERVAL = 300_000; // 5 mins

export function shortenAddress(address: string) {
  if (address.startsWith('0x')) return getShortAddress(address);
  return address;
}

export function getInitiatedByText({ initiatedBy }: TransactionHistoryItem) {
  if (initiatedBy.displayName) {
    return initiatedBy.displayName;
  } else {
    return shortenAddress(initiatedBy.address);
  }
}

export function getInitiatedByDescriptor({
  account,
  transaction,
}: {
  account: string;
  transaction: TransactionHistoryItem;
}) {
  return account?.toLowerCase() === transaction.initiatedBy.address.toLowerCase() ? (
    <></>
  ) : (
    <>
      <span className="transaction__text-holder__dot-seperator"> •{/* U+02022 */}</span>
      <span>Initiated by {getInitiatedByText(transaction)}</span>
    </>
  );
}

export function iconForTransactionActionType(actionType: TransactionActionType) {
  switch (actionType) {
    case TransactionActionType.BORROW:
      return <CirclePlus className="svg--borrow transaction-history-actions__with-mask" />;
    case TransactionActionType.REPAY:
      return <CircleMinus className="svg--borrow transaction-history-actions__with-mask" />;
    case TransactionActionType.REFUND:
    case TransactionActionType.SUPPLY:
      return <CirclePlus className="svg--supply transaction-history-actions__with-mask" />;
    case TransactionActionType.WITHDRAW:
      return <CircleMinus className="svg--supply transaction-history-actions__with-mask" />;
    case TransactionActionType.CLAIM:
      return <CirclePlus className="svg--claim transaction-history-actions__with-mask" />;
    case TransactionActionType.SEIZED:
      return <CircleMinus className="svg--seize transaction-history-actions__with-mask" />;
    case TransactionActionType.TRANSFER:
      return <CircleRightArrow className="svg--transfer transaction-history-actions__with-mask" />;
  }
}

export const convertTransactionTypeToPassiveVerb = (txActionType: TransactionActionType) => {
  switch (txActionType) {
    case TransactionActionType.BORROW:
      return 'Borrowed';
    case TransactionActionType.REPAY:
      return 'Repaid';
    case TransactionActionType.WITHDRAW:
      return 'Withdrew';
    case TransactionActionType.REFUND:
    case TransactionActionType.SUPPLY:
      return 'Supplied';
    case TransactionActionType.CLAIM:
      return 'Claimed';
    case TransactionActionType.SEIZED:
      return 'Seized';
    // case TransactionActionType.LIQUIDATE: // liquidation is an item type not an action type
    //   return 'Liquidated';
    case TransactionActionType.TRANSFER:
      return 'Transferred';
  }
};

const fetchTransactions = async (account: string, cursor: string) => {
  const response = await fetch(getTransactionHistoryEndpoint(account, cursor));
  if (!response.ok) {
    throw new Error(`Error fetching transaction history: ${response.status}`);
  }
  const rawData = await response.json();
  return convertApiResponse(rawData) as TransactionHistoryApiResponse;
};

export const useTransactionHistory = (web3: Web3) => {
  const account = web3.write.account;

  const { data, hasNextPage, fetchNextPage } = useInfiniteQuery({
    queryKey: [TRANSACTION_HISTORY_QUERY_KEY, account],
    queryFn: account ? ({ pageParam }) => fetchTransactions(account, pageParam) : skipToken,
    initialPageParam: '',
    getNextPageParam: (lastPage) => (lastPage.done ? undefined : lastPage.cursor),
    // Polled to catch transactions made outside the app
    refetchInterval: TRANSACTIONS_REFRESH_INTERVAL,
  });

  let state: TransactionsState = [StateType.Loading];

  if (!account) {
    state = [StateType.NoWallet];
  } else if (data) {
    const lastPage = data.pages[data.pages.length - 1];
    const items = data.pages.flatMap((page) => page.items).sort((a, b) => b.timestamp - a.timestamp);

    state = [StateType.Hydrated, { ...lastPage, account, itemCount: items.length, items }];
  }

  return { state, hasNextPage, fetchNextPage };
};

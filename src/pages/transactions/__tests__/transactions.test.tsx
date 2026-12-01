import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

import '@testing-library/jest-dom';
import { Web3 } from '@contexts/Web3Context';
import { getTransactionHistoryEndpoint } from '@helpers/urls';
import { TransactionHistoryItem } from '@types';

import TransactionHistory from '..';
import { MockMarketsProvider } from '../../../../__tests__/mocks/mockMarkets';
import { mockUnitTransactionTransfer } from '../../../../__tests__/mocks/mockTransactions';
import { mockWeb3, mockWeb3NoWallet } from '../../../../__tests__/mocks/mockWeb3';
import { rest, server } from '../../../../handlers/server';

const renderTransactionsPage = (web3: Web3, marketsLoading = false) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['?market=usdc-mainnet']}>
        <MockMarketsProvider isLoading={marketsLoading}>
          <TransactionHistory web3={web3}></TransactionHistory>
        </MockMarketsProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
};

const serveTransactionHistory = (items: TransactionHistoryItem[]) =>
  server.use(
    rest.get(getTransactionHistoryEndpoint('0x124', ''), (_req, res, ctx) =>
      res(ctx.json({ items, cursor: 'next', done: false }))
    )
  );

describe('Transaction History Page', () => {
  let originalObserver: typeof IntersectionObserver;
  beforeEach(() => {
    originalObserver = window.IntersectionObserver;
    // IntersectionObserver isn't available in test environment
    const mockIntersectionObserver = jest.fn();
    mockIntersectionObserver.mockReturnValue({
      observe: () => jest.fn(),
      unobserve: () => jest.fn(),
      disconnect: () => jest.fn(),
    });
    window.IntersectionObserver = mockIntersectionObserver;
  });

  afterEach(() => {
    try {
      cleanup();
    } finally {
      // The observer must remain installed through React's unmount callbacks.
      window.IntersectionObserver = originalObserver;
    }
  });

  test('renders Transaction History loading state', async () => {
    renderTransactionsPage(mockWeb3);
    expect(await screen.getAllByLabelText('Transaction loader').length).toBe(5);
    expect(await screen.getAllByLabelText('Transaction title loader').length).toBe(5);
    expect(await screen.getAllByLabelText('Transaction description loader').length).toBe(5);
  });

  test('renders the loading state while the market list is loading', async () => {
    renderTransactionsPage(mockWeb3NoWallet, true);
    expect(screen.getAllByLabelText('Transaction loader').length).toBe(5);
    expect(screen.queryByText('No wallet connected')).not.toBeInTheDocument();
  });

  test('renders Transaction History no wallet', async () => {
    renderTransactionsPage(mockWeb3NoWallet);
    expect(await screen.findByText('No wallet connected')).toBeVisible();
    expect(await screen.getAllByLabelText('No wallet').length).toBe(1);
    expect(await screen.getAllByLabelText('Connect wallet').length).toBe(1);
    expect(await screen.findByText('Connect a wallet to view transactions')).toBeInTheDocument();
  });

  test('renders Transaction History no transactions', async () => {
    serveTransactionHistory([]);
    renderTransactionsPage(mockWeb3);

    expect((await screen.findAllByLabelText('No transactions')).length).toBe(1);
    expect(await screen.findByText('No transactions found')).toBeInTheDocument();
  });

  test('renders Transaction History items from the API', async () => {
    serveTransactionHistory([mockUnitTransactionTransfer]);

    const { container } = renderTransactionsPage(mockWeb3);

    expect(await screen.findByText('Initiated by DeFi Saver')).toBeVisible();
    expect(await screen.getByText('Transferred 379.0006 ETH')).toBeInTheDocument();
    expect(container.getElementsByClassName('transaction-history__month').length).toBe(2);
  });

  test('renders Transaction History loader, then the transactions', async () => {
    const { container } = renderTransactionsPage(mockWeb3);
    expect(container.getElementsByClassName('placeholder-content__description').length).toBe(5);

    expect(await screen.findByText('Borrowed 379.0006 ETH')).toBeInTheDocument();
    expect(await screen.findByText('Initiated by DeFi Saver')).toBeInTheDocument();
    expect(await screen.findByText('Mar 03')).toBeInTheDocument();
  });
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { ReactNode } from 'react';

import { useAddressScreening } from '@hooks/useAddressScreening';

export function renderAddressScreening(address: string | undefined) {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(({ address }: { address: string | undefined }) => useAddressScreening(address), {
    initialProps: { address },
    wrapper,
  });
}

import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import { UserPrefsProvider } from './context/UserPrefsContext';
import { fontUrl } from './utils/url';
import './index.css';

// Inject BASE_URL-aware WOFF2 @font-face rules with font-display: swap
(function injectLocalWoff2Fonts() {
  const weights: [string, number][] = [
    ['Vazirmatn-Light.woff2', 300],
    ['Vazirmatn-Regular.woff2', 400],
    ['Vazirmatn-Medium.woff2', 500],
    ['Vazirmatn-SemiBold.woff2', 600],
    ['Vazirmatn-Bold.woff2', 700],
    ['Vazirmatn-ExtraBold.woff2', 800],
  ];
  const rules = weights
    .map(
      ([file, weight]) => `@font-face {
  font-family: 'Vazirmatn';
  src: url('${fontUrl(file)}') format('woff2');
  font-weight: ${weight};
  font-style: normal;
  font-display: swap;
}`
    )
    .join('\n');

  const bnazanin = `@font-face {
  font-family: 'B Nazanin';
  src: url('${fontUrl('BNazanin.woff2')}') format('woff2');
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}`;

  const style = document.createElement('style');
  style.id = 'abbas-local-fonts';
  style.textContent = `${rules}\n${bnazanin}`;
  document.head.appendChild(style);
})();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <UserPrefsProvider>
        <App />
      </UserPrefsProvider>
    </QueryClientProvider>
  </React.StrictMode>
);

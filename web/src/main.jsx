import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

// Inject BASE_URL-aware @font-face rules so fonts load identically on localhost and GitHub Pages
(function injectLocalFonts() {
  const base = import.meta.env.BASE_URL || '/';
  const normBase = base.endsWith('/') ? base : `${base}/`;
  const weights = [
    ['Vazirmatn-Light.ttf', 300],
    ['Vazirmatn-Regular.ttf', 400],
    ['Vazirmatn-Medium.ttf', 500],
    ['Vazirmatn-SemiBold.ttf', 600],
    ['Vazirmatn-Bold.ttf', 700],
    ['Vazirmatn-ExtraBold.ttf', 800],
  ];
  const rules = weights
    .map(
      ([file, weight]) => `@font-face {
  font-family: 'Vazirmatn';
  src: url('${normBase}fonts/${file}') format('truetype');
  font-weight: ${weight};
  font-style: normal;
  font-display: swap;
}`
    )
    .join('\n');
  const bnazanin = `@font-face {
  font-family: 'B Nazanin';
  src: url('${normBase}fonts/BNazanin.ttf') format('truetype');
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}`;
  const style = document.createElement('style');
  style.id = 'abbas-local-fonts';
  style.textContent = `${rules}\n${bnazanin}`;
  document.head.appendChild(style);
})();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { hidesCursor } from './device/kiosk';
import { STANDALONE } from './standalone';
import './styles.css';

if (hidesCursor(window.location.search, import.meta.env.PROD && !STANDALONE)) {
  document.documentElement.classList.add('kiosk');
}

const root = document.getElementById('root');
if (!root) throw new Error('#root element missing from index.html');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

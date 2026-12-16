import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { SHARED_KERNEL_VERSION } from '@js/shared';
import { App } from './App';
import './index.css';

const container = document.getElementById('root');
if (!container) {
  throw new Error('#root not found');
}

createRoot(container).render(
  <StrictMode>
    <App sharedVersion={SHARED_KERNEL_VERSION} />
  </StrictMode>,
);

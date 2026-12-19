import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { prefetchLoadingWallManifestPool } from './lib/loadingWallManifestClient';
import './index.css';

void prefetchLoadingWallManifestPool().catch(() => {
  // 失败由 App 回退 posterUrl 建墙。
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

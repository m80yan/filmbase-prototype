import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import './poster-glow.css';
import { PosterGlowDemoApp } from './PosterGlowDemoApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PosterGlowDemoApp />
  </StrictMode>,
);
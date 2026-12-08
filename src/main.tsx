import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { loadSystemFonts, preloadBuiltinFonts } from './core/fonts';
import { applyCachedThemeEarly } from './core/themes';
import { App } from './App';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { WebMobileGate } from './ui/WebMobileGate';
import './index.css';

applyCachedThemeEarly();
void preloadBuiltinFonts();
void loadSystemFonts();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <WebMobileGate>
        <App />
      </WebMobileGate>
    </ErrorBoundary>
  </StrictMode>
);

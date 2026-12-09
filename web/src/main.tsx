import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import '@/styles/globals.css';
import { initAnalytics } from '@/lib/analytics';
import { initMetaPixel } from '@/lib/meta-pixel';

// GA4: loads gtag.js only when VITE_GA_MEASUREMENT_ID is set (see lib/analytics.ts).
initAnalytics();
// Meta Pixel: loads fbevents.js only when VITE_META_PIXEL_ID is set (see lib/meta-pixel.ts).
initMetaPixel();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>
);

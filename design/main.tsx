import '../src/sidepanel/theme.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { DesignBoard } from './DesignBoard';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <DesignBoard />
    </StrictMode>,
  );
}

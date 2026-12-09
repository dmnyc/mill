import React from 'react';
import ReactDOM from 'react-dom/client';
import '../sidepanel/theme.css';
import { PromptApp } from './PromptApp';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <PromptApp />
  </React.StrictMode>,
);

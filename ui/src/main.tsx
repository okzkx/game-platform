import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/fonts.css';
import './styles/theme.css';
import './styles/shell.css';
import { App } from './App';
import { defaultHostBridge } from './host/tauriHostBridge';
import { defaultTransport } from './transport';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App transport={defaultTransport} hostBridge={defaultHostBridge} />
  </React.StrictMode>,
);

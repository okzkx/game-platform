import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/fonts.css';
import './styles/theme.css';
import './styles/shell.css';
import { App } from './App';
import { McpHostBridge } from './host/mcpHostBridge';
import { Sep1865Client } from './mcp/sep1865Client';
import { McpGameTransport } from './mcp/mcpGameTransport';

const mcpClient = new Sep1865Client();
const mcpTransport = new McpGameTransport(mcpClient);
const mcpHostBridge = new McpHostBridge(mcpClient);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App transport={mcpTransport} hostBridge={mcpHostBridge} />
  </React.StrictMode>,
);

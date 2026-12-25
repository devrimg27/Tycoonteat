import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/rubik/400.css';
import '@fontsource/rubik/500.css';
import '@fontsource/rubik/700.css';
import './admin.css';
import { AdminApp } from './AdminApp';
import { httpPanel } from './api';

const root = document.getElementById('root');
if (root === null) throw new Error('Root element #root not found');
createRoot(root).render(
  <StrictMode>
    <AdminApp panel={httpPanel(sessionStorage)} />
  </StrictMode>,
);

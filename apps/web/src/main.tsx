import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/rubik/400.css';
import '@fontsource/rubik/500.css';
import '@fontsource/rubik/700.css';
import './styles.css';
import { App } from './App';
import { GameProvider } from './game/GameContext';
import { indexedDbStorage } from './game/storage';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found');
}
createRoot(rootElement).render(
  <StrictMode>
    <GameProvider storage={indexedDbStorage()}>
      <App />
    </GameProvider>
  </StrictMode>,
);

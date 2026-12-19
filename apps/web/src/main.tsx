import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/rubik/400.css';
import '@fontsource/rubik/500.css';
import '@fontsource/rubik/700.css';
import './styles.css';
import './premium.css';
import { App } from './App';
import { GameProvider } from './game/GameContext';
import { httpServer, localTokenStore } from './game/api';
import { apiBase } from './game/endpoint';
import { MarketProvider, connectLive } from './game/marketFeed';
import { indexedDbStorage } from './game/storage';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found');
}
createRoot(rootElement).render(
  <StrictMode>
    <GameProvider
      server={httpServer(apiBase())}
      tokens={localTokenStore()}
      localSave={indexedDbStorage()}
    >
      <MarketProvider connect={connectLive}>
        <App />
      </MarketProvider>
    </GameProvider>
  </StrictMode>,
);

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/rubik/400.css';
import '@fontsource/rubik/500.css';
import '@fontsource/rubik/700.css';
import './styles.css';
import './premium.css';
import { App } from './App';
import { BridgeProvider } from './native/BridgeContext';
import { deviceBridge } from './native/device';
import { indexedDbLastSeen } from './native/lastSeen';
import { GameProvider } from './game/GameContext';
import { httpServer, localTokenStore } from './game/api';
import { apiBase } from './game/endpoint';
import { MarketProvider, connectLive } from './game/marketFeed';
import { indexedDbStorage } from './game/storage';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found');
}
const bridge = await deviceBridge();
// An update downloaded last time starts before anything is on screen.
await bridge.updates?.launch();

createRoot(rootElement).render(
  <StrictMode>
    <BridgeProvider bridge={bridge} lastSeen={indexedDbLastSeen()}>
      <GameProvider
        server={httpServer(apiBase())}
        tokens={localTokenStore()}
        localSave={indexedDbStorage()}
        askStart
      >
        <MarketProvider connect={connectLive}>
          <App />
        </MarketProvider>
      </GameProvider>
    </BridgeProvider>
  </StrictMode>,
);

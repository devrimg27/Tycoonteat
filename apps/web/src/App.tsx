import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { markNavigationStart, recordScreenRendered } from './game/renderTiming';
import { AwayCard } from './components/AwayCard';
import { ChallengeBanner } from './components/ChallengeBanner';
import { CountryBanner } from './components/CountryBanner';
import { ErrorNotice } from './components/ErrorNotice';
import { GiftCard } from './components/GiftCard';
import { InboxPanel } from './components/InboxPanel';
import { MilestoneCard } from './components/MilestoneCard';
import { NavBar } from './components/NavBar';
import { NewsTicker } from './components/NewsTicker';
import { TopBar } from './components/TopBar';
import { CityScreen } from './screens/CityScreen';
import { CompanyScreen } from './screens/CompanyScreen';
import { MarketScreen } from './screens/MarketScreen';
import { PlotsScreen } from './screens/PlotsScreen';
import { ProjectsScreen } from './screens/ProjectsScreen';
import { RichListScreen } from './screens/RichListScreen';
import { StoreScreen } from './screens/StoreScreen';
import { TasksScreen } from './screens/TasksScreen';
import { WorldScreen } from './screens/WorldScreen';
import { useGame } from './game/GameContext';
import { handleBack, useBackLayer } from './native/back';
import { useBridge } from './native/BridgeContext';
import { screenFromHash, type ScreenId } from './screens/routes';

const SCREEN_COMPONENTS: Record<ScreenId, () => React.JSX.Element> = {
  city: CityScreen,
  plots: PlotsScreen,
  projects: ProjectsScreen,
  market: MarketScreen,
  company: CompanyScreen,
  rich: RichListScreen,
  tasks: TasksScreen,
  store: StoreScreen,
  world: WorldScreen,
};

/** Records render timing once the screen is committed (see e2e/perf.spec.ts). */
function ScreenTimer({ screen }: { screen: ScreenId }) {
  useLayoutEffect(() => {
    recordScreenRendered(screen);
  }, [screen]);
  return null;
}

function useHashScreen(): ScreenId {
  const [screen, setScreen] = useState<ScreenId>(() => screenFromHash(window.location.hash));
  useEffect(() => {
    const onHash = () => {
      markNavigationStart();
      setScreen(screenFromHash(window.location.hash));
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return screen;
}

/** The game shell: top bar, left nav, current screen, docked inbox and the news ticker. */
export function App() {
  const screen = useHashScreen();
  const { slot } = useGame();
  const [inboxOpen, setInboxOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  // Every navigation (screens and sub-views such as a project detail) starts at the top.
  useEffect(() => {
    const toTop = () => {
      if (mainRef.current !== null) mainRef.current.scrollTop = 0;
    };
    window.addEventListener('hashchange', toTop);
    return () => window.removeEventListener('hashchange', toTop);
  }, []);
  const bridge = useBridge();
  // The first screen is on: the splash screen can go. The back button walks back from here.
  useEffect(() => {
    bridge.ready();
    return bridge.onBack(() => handleBack(window.location, bridge.exit));
  }, [bridge]);
  const closeInbox = useCallback(() => setInboxOpen(false), []);
  useBackLayer(inboxOpen, closeInbox);
  const Screen = SCREEN_COMPONENTS[screen];
  return (
    <div className={`app${inboxOpen ? ' with-inbox' : ''}`}>
      <TopBar inboxOpen={inboxOpen} onToggleInbox={() => setInboxOpen((open) => !open)} />
      <NavBar current={screen} />
      <main className="content" ref={mainRef}>
        <ChallengeBanner />
        <CountryBanner screen={screen} />
        <ErrorNotice />
        <Screen key={`${screen}-${slot}`} />
        <ScreenTimer screen={screen} />
      </main>
      {inboxOpen && <InboxPanel onClose={closeInbox} />}
      <NewsTicker />
      <MilestoneCard />
      <AwayCard />
      <GiftCard />
    </div>
  );
}

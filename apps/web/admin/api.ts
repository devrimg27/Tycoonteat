/** The admin panel's API (apps/server, src/admin). Money travels as decimal strings of kuruş. */

export interface Ban {
  untilMs: number | null;
  reason: string;
}

export interface Overview {
  atMs: number;
  players: number;
  online: number;
  today: number;
  newToday: number;
  week: number;
  closed: number;
  servers: number;
  databaseBytes: number;
  /** Null: no backup found; missing: the panel does not know where backups are. */
  backup?: { atMs: number; bytes: number } | null;
  maintenance: { text: string; sinceMs: number } | null;
}

export interface FoundPlayer {
  id: string;
  companyName: string;
  email: string | null;
  google: boolean;
  netWorth: string;
  lastSeenAtMs: number;
  hidden: boolean;
  ban: Ban | null;
}

export interface LogEntry {
  id: number;
  atMs: number;
  admin: string;
  action: string;
  accountId: string | null;
  companyName: string | null;
  detail: Record<string, string | number | null>;
  reason: string | null;
}

export interface Player extends FoundPlayer {
  createdAtMs: number;
  cash: string;
  gold: number;
  reputationBp: number;
  stars: number;
  provinces: number;
  countries: string[];
  projects: number;
  purchases: { productId: string; orderId: string; atMs: number }[];
  adsWatched: number;
  log: LogEntry[];
}

export interface Notices {
  atMs: number;
  maintenance: { text: string; sinceMs: number } | null;
  announcements: { id: number; text: string; startsAtMs: number; endsAtMs: number }[];
  gifts: {
    id: number;
    title: string;
    gold: number;
    cashRewards: number;
    startsAtMs: number;
    endsAtMs: number;
    taken: number;
  }[];
}

export interface Sales {
  products: { productId: string; all: number; month: number; total: string }[];
  total: string;
  month: string;
  salesToday: number;
  ads: { all: number; today: number; month: number };
  last: {
    productId: string;
    orderId: string;
    accountId: string;
    companyName: string;
    atMs: number;
    price: string;
  }[];
}

export class PanelError extends Error {}

export interface Panel {
  /** Whether this browser tab holds a session. */
  signedIn(): boolean;
  signIn(name: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  overview(): Promise<Overview>;
  findPlayers(query: string): Promise<FoundPlayer[]>;
  player(id: string): Promise<Player>;
  notices(): Promise<Notices>;
  sales(): Promise<Sales>;
  log(beforeId?: number): Promise<LogEntry[]>;
  /** Carries out an action; `requestId` makes sending the same form again harmless. */
  act(path: string, requestId: string, body: Record<string, unknown>): Promise<void>;
}

const TOKEN = 'admin.token';

export function httpPanel(
  store: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
  fetchFn: typeof fetch = (...a) => fetch(...a),
): Panel {
  async function call<T>(path: string, body?: Record<string, unknown>): Promise<T> {
    const token = store.getItem(TOKEN);
    let res: Response;
    try {
      res = await fetchFn(`/admin/api/${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          ...(token === null ? {} : { authorization: `Bearer ${token}` }),
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      throw new PanelError('NETWORK');
    }
    const answer = (await res.json().catch(() => ({}))) as { error?: string };
    if (res.ok) return answer as T;
    if (res.status === 401 && answer.error === 'UNAUTHORIZED') store.removeItem(TOKEN);
    throw new PanelError(answer.error ?? 'INTERNAL');
  }
  return {
    signedIn: () => store.getItem(TOKEN) !== null,
    signIn: async (name, password) => {
      const { token } = await call<{ token: string }>('login', { name, password });
      store.setItem(TOKEN, token);
    },
    signOut: async () => {
      await call('logout', {}).catch(() => undefined);
      store.removeItem(TOKEN);
    },
    overview: () => call('overview'),
    findPlayers: async (query) =>
      (await call<{ players: FoundPlayer[] }>(`players?q=${encodeURIComponent(query)}`)).players,
    player: (id) => call(`players/${id}`),
    notices: () => call('notices'),
    sales: () => call('sales'),
    log: async (beforeId) =>
      (
        await call<{ entries: LogEntry[] }>(
          beforeId === undefined ? 'log' : `log?before=${beforeId}`,
        )
      ).entries,
    act: async (path, requestId, body) => {
      await call(path, { ...body, requestId });
    },
  };
}

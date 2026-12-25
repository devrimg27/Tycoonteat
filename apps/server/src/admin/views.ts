/** What the panel shows. Nothing here changes anything. */
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { and, count, desc, eq, gte, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { adDay, dayStartMs, findProduct } from '@tycoon/economy';
import type { Redis } from 'ioredis';
import type { Db } from '../db/client';
import {
  accounts,
  adRewards,
  announcements,
  games,
  giftClaims,
  gifts,
  purchases,
} from '../db/schema';
import { MAIN, advanced, readShared, withBranches } from '../games';
import { readNotices } from '../notices';
import { banAt, serversRunning } from '../presence';
import { readLog } from './log';

/** A player seen this recently counts as playing now. */
export const ONLINE_MS = 2 * 60_000;
export const SEARCH_LIMIT = 50;
export const SALES_LIMIT = 100;
const DAY_MS = 86_400_000;
const NOTICES_SHOWN = 20;

export interface Backup {
  atMs: number;
  bytes: number;
}

/** The newest backup in `dir`, or null. */
export async function lastBackup(dir: string): Promise<Backup | null> {
  const names = await readdir(dir).catch(() => [] as string[]);
  let last: Backup | null = null;
  for (const name of names) {
    if (!/^tycoon-.*\.sql\.gz$/.test(name)) continue;
    const { mtimeMs, size } = await stat(join(dir, name));
    if (last === null || mtimeMs > last.atMs) last = { atMs: Math.floor(mtimeMs), bytes: size };
  }
  return last;
}

export async function overview(db: Db, redis: Redis, backupDir: string | null, nowMs: number) {
  const today = dayStartMs(adDay(nowMs));
  const [n] = await db
    .select({
      players: count(),
      online: count(sql`case when ${accounts.lastSeenAtMs} > ${nowMs - ONLINE_MS} then 1 end`),
      today: count(sql`case when ${accounts.lastSeenAtMs} >= ${today} then 1 end`),
      newToday: count(sql`case when ${gte(accounts.createdAt, new Date(today))} then 1 end`),
      week: count(sql`case when ${accounts.lastSeenAtMs} > ${nowMs - 7 * DAY_MS} then 1 end`),
      closed: count(sql`case when ${accounts.bannedUntilMs} > ${nowMs} then 1 end`),
    })
    .from(accounts);
  const size = await db.execute<{ bytes: string }>(
    sql`select pg_database_size(current_database())::text as bytes`,
  );
  const { maintenance } = await readNotices(db, nowMs);
  return {
    atMs: nowMs,
    ...n,
    servers: await serversRunning(redis, nowMs),
    databaseBytes: Number(size.rows[0]?.bytes ?? 0),
    /** Undefined when the panel is not told where the backups are. */
    backup: backupDir === null ? undefined : await lastBackup(backupDir),
    maintenance,
  };
}

/** Text without case or Turkish accents, so "isik" finds "IŞIK". */
function plain(text: SQL | AnyPgColumn): SQL {
  return sql`lower(translate(${text}, 'IıİŞşĞğÜüÖöÇç', 'iiissgguuoocc'))`;
}

/** Players whose company name or email contains `query`; the last seen first. */
export async function findPlayers(db: Db, query: string, nowMs: number) {
  const pattern = `%${query.trim().replace(/[\\%_]/g, '\\$&')}%`;
  const rows = await db
    .select({
      id: accounts.id,
      companyName: games.companyName,
      email: accounts.email,
      google: accounts.googleSub,
      netWorth: games.netWorth,
      lastSeenAtMs: accounts.lastSeenAtMs,
      hidden: accounts.hidden,
      bannedUntilMs: accounts.bannedUntilMs,
      banReason: accounts.banReason,
    })
    .from(accounts)
    .innerJoin(games, and(eq(games.accountId, accounts.id), eq(games.slot, MAIN)))
    .where(
      sql`(${plain(games.companyName)} like ${plain(sql`${pattern}::text`)}
        or ${accounts.email} like ${pattern.toLowerCase()})`,
    )
    .orderBy(desc(accounts.lastSeenAtMs), accounts.id)
    .limit(SEARCH_LIMIT);
  return rows.map(({ google, bannedUntilMs, banReason, ...r }) => ({
    ...r,
    google: google !== null,
    ban: banAt({ bannedUntilMs, banReason }, nowMs),
  }));
}

/** Everything about one player, or null. The game is shown as it is now, and is not stored. */
export async function playerView(db: Db, accountId: string, nowMs: number) {
  const [row] = await db
    .select()
    .from(accounts)
    .innerJoin(games, and(eq(games.accountId, accounts.id), eq(games.slot, MAIN)))
    .where(eq(accounts.id, accountId));
  if (row === undefined) return null;
  const { accounts: account, games: game } = row;
  const state = await withBranches(db, accountId, advanced(game, nowMs, await readShared(db)));
  const slots = await db
    .select({ slot: games.slot })
    .from(games)
    .where(eq(games.accountId, accountId));
  const bought = await db
    .select()
    .from(purchases)
    .where(eq(purchases.accountId, accountId))
    .orderBy(desc(purchases.createdAt))
    .limit(SALES_LIMIT);
  const [ads] = await db
    .select({ n: count() })
    .from(adRewards)
    .where(and(eq(adRewards.accountId, accountId), eq(adRewards.outcome, 'granted')));
  return {
    id: account.id,
    companyName: game.companyName,
    email: account.email,
    google: account.googleSub !== null,
    createdAtMs: account.createdAt.getTime(),
    lastSeenAtMs: account.lastSeenAtMs,
    hidden: account.hidden,
    ban: banAt(account, nowMs),
    cash: state.cash,
    gold: state.premium.gold,
    netWorth: game.netWorth,
    reputationBp: state.reputationBp,
    stars: state.holding.stars,
    provinces: state.provinces.unlocked.length,
    countries: slots.map((s) => s.slot).filter((s) => /^[a-z]{2}$/.test(s)),
    projects: Object.values(state.projects).filter((p) => p.status === 'under_construction').length,
    purchases: bought.map((p) => ({
      productId: p.productId,
      orderId: p.orderId,
      atMs: p.createdAt.getTime(),
    })),
    adsWatched: ads?.n ?? 0,
    log: await readLog(db, { accountId }),
  };
}

/** Running and past announcements and gifts, and the maintenance switch. */
export async function noticesView(db: Db, nowMs: number) {
  const taken = await db
    .select({ giftId: giftClaims.giftId, n: count() })
    .from(giftClaims)
    .groupBy(giftClaims.giftId);
  const givenTo = new Map(taken.map((t) => [t.giftId, t.n]));
  const allGifts = await db.select().from(gifts).orderBy(desc(gifts.id)).limit(NOTICES_SHOWN);
  return {
    atMs: nowMs,
    maintenance: (await readNotices(db, nowMs)).maintenance,
    announcements: await db
      .select()
      .from(announcements)
      .orderBy(desc(announcements.id))
      .limit(NOTICES_SHOWN),
    gifts: allGifts.map((g) => ({ ...g, taken: givenTo.get(g.id) ?? 0 })),
  };
}

/** List price of a product, kuruş (0 for one no longer sold). */
function priceOf(productId: string): bigint {
  return findProduct(productId)?.priceKurus ?? 0n;
}

/** Store sales at list price (before the store's share and taxes) and rewarded ads. */
export async function salesView(db: Db, nowMs: number) {
  const byProduct = await db
    .select({
      productId: purchases.productId,
      all: count(),
      month: count(
        sql`case when ${gte(purchases.createdAt, new Date(nowMs - 30 * DAY_MS))} then 1 end`,
      ),
    })
    .from(purchases)
    .groupBy(purchases.productId);
  const today = dayStartMs(adDay(nowMs));
  const products = byProduct
    .map((p) => ({ ...p, total: priceOf(p.productId) * BigInt(p.all) }))
    .sort((a, b) => b.all - a.all);
  const [todays] = await db
    .select({ n: count() })
    .from(purchases)
    .where(gte(purchases.createdAt, new Date(today)));
  const [ads] = await db
    .select({
      all: count(),
      today: count(sql`case when ${gte(adRewards.createdAt, new Date(today))} then 1 end`),
      month: count(
        sql`case when ${gte(adRewards.createdAt, new Date(nowMs - 30 * DAY_MS))} then 1 end`,
      ),
    })
    .from(adRewards)
    .where(eq(adRewards.outcome, 'granted'));
  const last = await db
    .select({
      productId: purchases.productId,
      orderId: purchases.orderId,
      createdAt: purchases.createdAt,
      accountId: purchases.accountId,
      companyName: games.companyName,
    })
    .from(purchases)
    .innerJoin(games, and(eq(games.accountId, purchases.accountId), eq(games.slot, MAIN)))
    .orderBy(desc(purchases.createdAt))
    .limit(SALES_LIMIT);
  return {
    products,
    total: products.reduce((sum, p) => sum + p.total, 0n),
    month: products.reduce((sum, p) => sum + priceOf(p.productId) * BigInt(p.month), 0n),
    salesToday: todays?.n ?? 0,
    ads: ads ?? { all: 0, today: 0, month: 0 },
    last: last.map(({ createdAt, ...p }) => ({
      ...p,
      atMs: createdAt.getTime(),
      price: priceOf(p.productId),
    })),
  };
}

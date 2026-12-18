/**
 * Sync by changes: a game state is cut into parts (each plot, project, unit, inbox message ...),
 * the server remembers a short hash of every part it last sent to a device, and the next sync sends
 * only the parts whose hash changed, the parts that went away and, for lists, the ids added or
 * dropped. The device applies the patch to the state it holds and gets exactly the server's state.
 *
 * Cutting rule (path segments joined by '/'):
 * - The state and every plain object down to `SPLIT_DEPTH` levels (deeper under `ledger`) are
 *   containers: each entry is its own part.
 * - An array whose elements all have a string `id` is a list container: each element is the part
 *   `<path>/#<id>` and the list's order is kept as its id list.
 * - Anything else is a leaf, sent as JSON (bigints as in saves).
 */
import { decodeBigints, encodeBigints } from './save';
import type { GameState } from './types';

/** Levels of plain objects that are cut into parts, per top-level field (default 1). */
const SPLIT_DEPTH: Readonly<Record<string, number>> = { ledger: 2 };

type Json = Record<string, unknown>;

/** A container: a plain object's entries, or a list's element ids in order. */
type Shape = { kind: 'object'; keys: string[] } | { kind: 'list'; ids: string[] };

/** The parts of a state: leaf JSON by path, and the containers' shapes. */
export interface StateParts {
  leaves: Map<string, string>;
  shapes: Map<string, Shape>;
}

/** What the server keeps about the state a device holds: leaf hashes, list ids, object keys. */
export interface PartsBase {
  hashes: Record<string, string>;
  lists: Record<string, string[]>;
  objects: Record<string, string[]>;
}

/** Changes from one state to the next. Values are JSON with bigints encoded as in saves. */
export interface StatePatch {
  /** Leaf parts set (added or changed). */
  set: Record<string, string>;
  /** Parts removed: leaves and containers (with everything under them). */
  remove: string[];
  /** Plain-object containers that appear, parents first. */
  objects: string[];
  /** Key order of object containers, sent only when applying the rest would order keys otherwise. */
  order: Record<string, string[]>;
  /** List containers whose id order changed: dropped from the front, then ids appended, or all ids. */
  lists: Record<string, { drop: number; append: string[] } | { ids: string[] }>;
}

function isPlainObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isIdList(value: unknown): value is Json[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((item) => isPlainObject(item) && typeof item['id'] === 'string')
  );
}

function join(path: string, key: string): string {
  return path === '' ? key : `${path}/${key}`;
}

/** Cuts a state into parts. */
export function stateParts(state: GameState): StateParts {
  const leaves = new Map<string, string>();
  const shapes = new Map<string, Shape>();
  const walk = (value: unknown, path: string, depth: number) => {
    if (depth > 0 && isPlainObject(value)) {
      const keys = Object.keys(value).filter((key) => value[key] !== undefined);
      shapes.set(path, { kind: 'object', keys });
      for (const key of keys) {
        const child = value[key];
        const childDepth = path === '' ? (SPLIT_DEPTH[key] ?? 1) : depth - 1;
        walk(child, join(path, key), childDepth);
      }
      return;
    }
    if (depth > 0 && path !== '' && isIdList(value)) {
      shapes.set(path, { kind: 'list', ids: value.map((item) => item['id'] as string) });
      for (const item of value) leaves.set(join(path, `#${item['id'] as string}`), encode(item));
      return;
    }
    leaves.set(path, encode(value));
  };
  walk(state, '', Number.POSITIVE_INFINITY);
  return { leaves, shapes };
}

function encode(value: unknown): string {
  return JSON.stringify(value, encodeBigints);
}

/** 53-bit FNV-1a style hash of a string, as base-36 text. Equal parts give equal hashes. */
export function partHash(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995);
  }
  return ((h2 >>> 0) * 2 ** 21 + ((h1 >>> 0) & 0x1fffff)).toString(36);
}

/** What the server keeps for a device after sending it `parts`. */
export function partsBase(parts: StateParts): PartsBase {
  const hashes: Record<string, string> = {};
  for (const [path, json] of parts.leaves) hashes[path] = partHash(json);
  const lists: Record<string, string[]> = {};
  const objects: Record<string, string[]> = {};
  for (const [path, shape] of parts.shapes) {
    if (shape.kind === 'list') lists[path] = shape.ids;
    else objects[path] = shape.keys;
  }
  return { hashes, lists, objects };
}

/** How a list's ids changed: drop from the front then append, when that describes it. */
function listChange(
  before: readonly string[],
  after: readonly string[],
): { drop: number; append: string[] } | { ids: string[] } {
  const start = after.length === 0 ? before.length : before.indexOf(after[0] as string);
  const drop = start < 0 ? -1 : start;
  if (drop >= 0) {
    const kept = before.length - drop;
    if (kept <= after.length && before.slice(drop).every((id, i) => after[i] === id)) {
      return { drop, append: after.slice(kept) };
    }
  }
  return { ids: [...after] };
}

function known(base: PartsBase, path: string): boolean {
  return (
    base.hashes[path] !== undefined ||
    base.lists[path] !== undefined ||
    base.objects[path] !== undefined
  );
}

/** The patch from the state described by `base` to `next`. */
export function makePatch(base: PartsBase, next: StateParts): StatePatch {
  const patch: StatePatch = { set: {}, remove: [], objects: [], lists: {}, order: {} };
  const nextBase = partsBase(next);
  for (const [path, json] of next.leaves) {
    if (base.hashes[path] !== nextBase.hashes[path]) patch.set[path] = json;
  }
  for (const [path, shape] of next.shapes) {
    if (shape.kind === 'object') {
      if (path !== '' && base.objects[path] === undefined) patch.objects.push(path);
      continue;
    }
    const before = base.lists[path];
    if (before === undefined) {
      patch.lists[path] = { ids: [...shape.ids] };
    } else if (before.length !== shape.ids.length || before.some((id, i) => shape.ids[i] !== id)) {
      patch.lists[path] = listChange(before, shape.ids);
    }
  }
  // Removed parts: drop a whole container once instead of each part under it. A part that changes
  // kind (a leaf that becomes an object, an object that becomes a leaf) is removed and added again.
  const gone = new Set<string>();
  const kind = (b: PartsBase, path: string) =>
    b.hashes[path] !== undefined ? 'leaf' : b.lists[path] !== undefined ? 'list' : 'object';
  const paths = [
    ...Object.keys(base.hashes),
    ...Object.keys(base.lists),
    ...Object.keys(base.objects),
  ];
  for (const path of paths.sort()) {
    if (path === '') continue;
    if ([...gone].some((g) => path.startsWith(`${g}/`))) continue;
    if (known(nextBase, path)) {
      // Leaves and lists swap in place; only an object container that changes kind goes.
      const before = kind(base, path);
      const after = kind(nextBase, path);
      if (before === after || (before !== 'object' && after !== 'object')) continue;
    } else {
      // Elements of a list that still exists go with the list's id change.
      const at = path.lastIndexOf('/#');
      if (at >= 0 && nextBase.lists[path.slice(0, at)] !== undefined) continue;
    }
    gone.add(path);
  }
  patch.remove = [...gone];
  // Key order: applying keeps the kept keys in order, then appends new objects, lists and leaves.
  for (const [path, shape] of next.shapes) {
    if (shape.kind !== 'object') continue;
    const before = gone.has(path) ? [] : (base.objects[path] ?? []);
    const kept = before.filter((key) => !gone.has(join(path, key)) && shape.keys.includes(key));
    const added = shape.keys.filter((key) => !kept.includes(key));
    const addedKind = (key: string) => kind(nextBase, join(path, key));
    const result = [
      ...kept,
      ...added.filter((key) => addedKind(key) === 'object'),
      ...added.filter((key) => addedKind(key) === 'list'),
      ...added.filter((key) => addedKind(key) === 'leaf'),
    ];
    if (result.some((key, i) => shape.keys[i] !== key)) patch.order[path] = [...shape.keys];
  }
  return patch;
}

/** True when the patch changes nothing. */
export function emptyPatch(patch: StatePatch): boolean {
  return (
    Object.keys(patch.set).length === 0 &&
    patch.remove.length === 0 &&
    patch.objects.length === 0 &&
    Object.keys(patch.lists).length === 0 &&
    Object.keys(patch.order).length === 0
  );
}

function segments(path: string): string[] {
  return path.split('/');
}

/**
 * A shallow copy of the container at `path` inside `root` (copied along the way). Containers are
 * reached through plain objects only: list elements are whole parts and never walked into.
 */
function editable(root: Json, path: string[], copied: Set<unknown>): Json | Json[] {
  let node: Json = root;
  for (const segment of path) {
    let child = node[segment];
    if (!copied.has(child)) {
      child = Array.isArray(child) ? [...(child as Json[])] : { ...(child as Json) };
      copied.add(child);
      node[segment] = child;
    }
    node = child as Json;
  }
  return node;
}

/**
 * Applies a patch to the state it was made for. Unchanged parts keep their objects, so screens
 * that compare by reference see only what changed.
 */
export function applyPatch(state: GameState, patch: StatePatch): GameState {
  const root = { ...(state as unknown as Json) };
  const copied = new Set<unknown>([root]);
  for (const path of patch.remove) {
    const parts = segments(path);
    const key = parts.pop() as string;
    const parent = editable(root, parts, copied) as Json;
    Reflect.deleteProperty(parent, key);
  }
  for (const path of patch.objects) {
    const parts = segments(path);
    const key = parts.pop() as string;
    const parent = editable(root, parts, copied) as Json;
    const fresh = {};
    copied.add(fresh);
    parent[key] = fresh;
  }
  const listPaths = new Set(Object.keys(patch.lists));
  for (const [path, change] of Object.entries(patch.lists)) {
    const parts = segments(path);
    const key = parts.pop() as string;
    const parent = editable(root, parts, copied) as Json;
    const old = (Array.isArray(parent[key]) ? parent[key] : []) as Json[];
    const byId = new Map(old.map((item) => [item['id'] as string, item]));
    const ids =
      'ids' in change
        ? change.ids
        : [...old.slice(change.drop).map((item) => item['id'] as string), ...change.append];
    const list: Json[] = ids.map((id) => {
      const json = patch.set[`${path}/#${id}`];
      return json === undefined
        ? (byId.get(id) as Json)
        : (JSON.parse(json, decodeBigints) as Json);
    });
    copied.add(list);
    parent[key] = list;
  }
  for (const [path, json] of Object.entries(patch.set)) {
    const at = path.lastIndexOf('/#');
    if (at >= 0 && listPaths.has(path.slice(0, at))) continue;
    const parts = segments(path);
    const key = parts.pop() as string;
    const parent = editable(root, parts, copied);
    const value = JSON.parse(json, decodeBigints) as unknown;
    if (Array.isArray(parent)) {
      const index = parent.findIndex((item) => item['id'] === key.slice(1));
      parent[index] = value as Json;
    } else {
      parent[key] = value;
    }
  }
  for (const path of Object.keys(patch.order)) {
    const keys = patch.order[path] as string[];
    const target = path === '' ? root : (editable(root, segments(path), copied) as Json);
    const entries = keys.map((key) => [key, target[key]] as const);
    for (const key of Object.keys(target)) Reflect.deleteProperty(target, key);
    for (const [key, value] of entries) target[key] = value;
  }
  return root as unknown as GameState;
}

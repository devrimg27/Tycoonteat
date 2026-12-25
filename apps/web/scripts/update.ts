/**
 * Makes the phone app's over-the-air updates. Plain Node with no packages, because it runs in a
 * small container on the owner's computer (sunucu/docker-compose.yml):
 *
 *   node update.ts keygen                a new signing key: "<private> <public>"
 *   node update.ts publish <web> <out>   packs and signs the app's web part into <out>
 *
 * The app only takes a bundle whose description is signed with the private key, UPDATE_PRIVATE_KEY.
 * The public half is built into the app.
 */
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  verify,
} from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';

/** What the app reads at /app/update.json: `payload` is signed letter by letter. */
export interface SignedManifest {
  payload: string;
  signature: string;
}

export interface Manifest {
  /** Rises with every update (seconds since 1970 when it was made). */
  version: number;
  /** The bundle's file name, beside update.json. */
  file: string;
  sha256: string;
  size: number;
  /** The oldest store build (versionCode) whose native part can run this bundle. */
  minBuild: number;
}

const ECDSA = { dsaEncoding: 'ieee-p1363' } as const;

/** An ECDSA P-256 key pair, both halves in base64 (PKCS#8 and SPKI). */
export function keygen(): { privateKey: string; publicKey: string } {
  const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return {
    privateKey: pair.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
    publicKey: pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
  };
}

function filesIn(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)).split(sep).join('/'))
    .sort();
}

/** 1980-01-01, the oldest date a zip can say: equal files give an equal zip, byte for byte. */
const DOS_DATE = 0x0021;
const UTF8_NAMES = 0x0800;
const DEFLATE = 8;

/** A zip of every file under `dir`. */
export function zipOf(dir: string): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  const names = filesIn(dir);
  for (const name of names) {
    const data = readFileSync(join(dir, name));
    const packed = deflateRawSync(data, { level: 9 });
    const path = Buffer.from(name, 'utf8');
    // The fields both headers share: version, flags, method, time, date, crc, sizes, name, extra.
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0);
    shared.writeUInt16LE(UTF8_NAMES, 2);
    shared.writeUInt16LE(DEFLATE, 4);
    shared.writeUInt16LE(0, 6);
    shared.writeUInt16LE(DOS_DATE, 8);
    shared.writeUInt32LE(crc32(data), 10);
    shared.writeUInt32LE(packed.length, 14);
    shared.writeUInt32LE(data.length, 18);
    shared.writeUInt16LE(path.length, 22);
    shared.writeUInt16LE(0, 24);
    const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), shared, path, packed]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    central.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), shared, tail, path);
    parts.push(local);
    offset += local.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(names.length, 4);
  end.writeUInt16LE(names.length, 6);
  end.writeUInt32LE(directory.length, 8);
  end.writeUInt32LE(offset, 12);
  return Buffer.concat([...parts, directory, Buffer.from('PK\x05\x06', 'latin1'), end]);
}

/** The update published in `out` with this key, or null. */
function published(out: string, privateKey: string): Manifest | null {
  const path = join(out, 'update.json');
  if (!existsSync(path)) return null;
  try {
    const { payload, signature } = JSON.parse(readFileSync(path, 'utf8')) as SignedManifest;
    const key = createPublicKey(privateKeyOf(privateKey));
    const good = verify(
      'sha256',
      Buffer.from(payload),
      { key, ...ECDSA },
      Buffer.from(signature, 'base64'),
    );
    return good ? (JSON.parse(payload) as Manifest) : null;
  } catch {
    return null;
  }
}

function privateKeyOf(base64: string) {
  return createPrivateKey({ key: Buffer.from(base64, 'base64'), format: 'der', type: 'pkcs8' });
}

/**
 * Publishes the built app in `web` into `out`, and returns its description. The same app as last
 * time stays as it is, so players do not download it again. The update before it is kept too, for
 * phones in the middle of downloading it.
 */
export function publish(
  web: string,
  out: string,
  privateKey: string,
  minBuild: number,
  nowMs: number,
): { manifest: Manifest; fresh: boolean } {
  if (!existsSync(join(web, 'index.html'))) throw new Error(`no app in ${web}`);
  mkdirSync(out, { recursive: true });
  const zip = zipOf(web);
  const sha256 = createHash('sha256').update(zip).digest('hex');
  const last = published(out, privateKey);
  if (
    last !== null &&
    last.sha256 === sha256 &&
    last.minBuild === minBuild &&
    existsSync(join(out, last.file))
  ) {
    return { manifest: last, fresh: false };
  }
  const version = Math.max(Math.floor(nowMs / 1_000), (last?.version ?? 0) + 1);
  const manifest: Manifest = {
    version,
    file: `en-zenginler-${version}.zip`,
    sha256,
    size: zip.length,
    minBuild,
  };
  const payload = JSON.stringify(manifest);
  const signature = sign('sha256', Buffer.from(payload), {
    key: privateKeyOf(privateKey),
    ...ECDSA,
  }).toString('base64');
  writeFileSync(join(out, manifest.file), zip);
  // The description last, in one step: a phone never reads of a bundle that is not there yet.
  const next = join(out, 'update.json.next');
  writeFileSync(next, JSON.stringify({ payload, signature } satisfies SignedManifest));
  renameSync(next, join(out, 'update.json'));
  for (const name of readdirSync(out)) {
    if (name.endsWith('.zip') && name !== manifest.file && name !== last?.file) {
      rmSync(join(out, name));
    }
  }
  return { manifest, fresh: true };
}

function main([command, web, out]: string[]): void {
  if (command === 'keygen') {
    const { privateKey, publicKey } = keygen();
    console.log(`${privateKey} ${publicKey}`);
    return;
  }
  if (command !== 'publish' || web === undefined || out === undefined) {
    throw new Error('usage: update.ts keygen | publish <web> <out>');
  }
  if (!existsSync(join(web, 'index.html'))) {
    console.log('No fixed address yet: the phone app gets no updates.');
    return;
  }
  const key = process.env['UPDATE_PRIVATE_KEY'];
  if (!key) {
    // The game goes on without updates rather than not starting at all.
    console.log('No update key: run 1-KUR.bat. The phone app gets no updates.');
    return;
  }
  const native = JSON.parse(readFileSync(new URL('../native.json', import.meta.url), 'utf8')) as {
    minBuild: number;
  };
  const { manifest, fresh } = publish(web, out, key, native.minBuild, Date.now());
  const size = (manifest.size / 1_000_000).toFixed(1);
  console.log(`${fresh ? 'Published' : 'Unchanged'}: update ${manifest.version}, ${size} MB`);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}

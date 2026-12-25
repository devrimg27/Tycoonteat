import { inflateRawSync } from 'node:zlib';

/** The files of a zip written by scripts/update.ts, read front to back as a phone would. */
export function unzip(zip: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  let at = 0;
  while (zip.readUInt32LE(at) === 0x04034b50) {
    const size = zip.readUInt32LE(at + 18);
    const data = at + 30 + zip.readUInt16LE(at + 26);
    files.set(zip.toString('utf8', at + 30, data), inflateRawSync(zip.subarray(data, data + size)));
    at = data + size;
  }
  return files;
}

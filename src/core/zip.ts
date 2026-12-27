// fflate unpacks a zip without looking at the check sums in it, so a damaged backup could come
// in with garbled words and look whole. This compares them.

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (TABLE[(crc ^ byte) & 255] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** The names of the files that came out as they were put in. */
export function soundFiles(zip: Uint8Array, files: Record<string, Uint8Array>): Set<string> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const sound = new Set<string>();
  // The end record: 22 bytes, and a comment that can be up to 65,535 long.
  let end = zip.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) return sound;
  let at = view.getUint32(end + 16, true);
  while (at + 46 <= zip.length && view.getUint32(at, true) === 0x02014b50) {
    const length = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + length));
    const file = Object.hasOwn(files, name) ? files[name] : undefined;
    if (file && crc32(file) === view.getUint32(at + 16, true)) sound.add(name);
    at += 46 + length + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return sound;
}

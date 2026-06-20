import { deflateSync } from "node:zlib";
import { Buffer } from "node:buffer";

// Minimal PNG encoder (truecolor, 8-bit) for deterministic fixtures.
function crc32(buf: Uint8Array): number {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const len = data.length;
  const out = new Uint8Array(12 + len);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, len);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  dv.setUint32(8 + len, crc32(out.subarray(4, 8 + len)));
  return out;
}
function png(width: number, height: number, seed: number): Uint8Array {
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) >>> 24) & 0xff;
  const raw = new Uint8Array(height * (1 + width * 3));
  let p = 0;
  for (let y = 0; y < height; y++) {
    raw[p++] = 0;
    for (let x = 0; x < width * 3; x++) raw[p++] = rnd();
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type RGB
  const idat = deflateSync(Buffer.from(raw));
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const parts = [sig, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", new Uint8Array(0))];
  const total = parts.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const a of parts) { out.set(a, o); o += a.length; }
  return out;
}

await Bun.write("src-tauri/fixtures/medium.png", png(720, 720, 1));   // ~1.5MB
await Bun.write("src-tauri/fixtures/large.png", png(1450, 1450, 2));  // ~6MB
await Bun.write("src-tauri/fixtures/icon-src.png", png(1024, 1024, 9));

await Bun.write("src-tauri/fixtures/_small-src.png", png(900, 900, 3));
const proc = Bun.spawnSync([
  "/opt/homebrew/bin/cwebp", "-q", "70",
  "src-tauri/fixtures/_small-src.png", "-o", "src-tauri/fixtures/small.webp",
]);
if (proc.exitCode !== 0) throw new Error("cwebp failed: " + proc.stderr.toString());

console.log("fixtures written");

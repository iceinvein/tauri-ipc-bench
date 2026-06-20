import { invoke, Channel } from "@tauri-apps/api/core";

export type FixtureId = "small" | "medium" | "large";
export type ConfigId = "A-naive" | "A-charitable" | "A2-raw" | "B-protocol" | "C-channel";
export const CONFIG_IDS: ConfigId[] = ["A-naive", "A-charitable", "A2-raw", "B-protocol", "C-channel"];

/**
 * Transports: fetch the image bytes via each IPC path and return a URL to assign
 * to an <img>. The main-thread cost (JSON string handling, atob, number-array
 * parse, chunk assembly) lives HERE, on the JS thread. B-protocol does ~none of
 * it: the webview fetches and decodes the custom-scheme URL natively, off-thread.
 */
// `syncBlockMs` is the time the loader held the JS main thread synchronously
// (no await in between), measured with performance.now(). This is the "decode on
// the JS thread" tax, and it is focus-independent: it does not depend on rAF or
// the window being foreground, unlike frame-stall measurements.
type Loaded = { url: string; revoke: boolean; syncBlockMs: number };

async function loadNaive(id: FixtureId): Promise<Loaded> {
  const dataUrl = await invoke<string>("get_image_base64", { id });
  const t0 = performance.now(); // synchronous main-thread work starts here
  const b64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes]));
  return { url, revoke: true, syncBlockMs: performance.now() - t0 };
}

async function loadCharitable(id: FixtureId): Promise<Loaded> {
  const dataUrl = await invoke<string>("get_image_base64", { id });
  // No JS-side decode: the data URL is handed straight to the <img> (native decode).
  return { url: dataUrl, revoke: false, syncBlockMs: 0 };
}

async function loadRaw(id: FixtureId): Promise<Loaded> {
  const res = await invoke<ArrayBuffer | number[]>("get_image_bytes", { id });
  const t0 = performance.now();
  const bytes = res instanceof ArrayBuffer ? new Uint8Array(res) : Uint8Array.from(res);
  const url = URL.createObjectURL(new Blob([bytes]));
  return { url, revoke: true, syncBlockMs: performance.now() - t0 };
}

function loadProtocol(id: FixtureId, nonce: number): Loaded {
  return { url: `bench-img://localhost/${id}?n=${nonce}`, revoke: false, syncBlockMs: 0 };
}

async function loadChannel(id: FixtureId): Promise<Loaded> {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let syncBlockMs = 0;
  let resolveDone!: () => void;
  const done = new Promise<void>((res) => {
    resolveDone = res;
  });
  const channel = new Channel<ArrayBuffer | number[]>();
  channel.onmessage = (msg) => {
    const t = performance.now();
    const u8 = msg instanceof ArrayBuffer
      ? new Uint8Array(msg)
      : new Uint8Array(Uint8Array.from(msg as number[]).buffer);
    if (u8.byteLength === 0) {
      resolveDone();
      return;
    }
    chunks.push(u8);
    syncBlockMs += performance.now() - t;
  };
  await invoke("stream_image", { id, onChunk: channel });
  await done;
  const t0 = performance.now();
  const url = URL.createObjectURL(new Blob(chunks));
  syncBlockMs += performance.now() - t0;
  return { url, revoke: true, syncBlockMs };
}

function load(config: ConfigId, id: FixtureId, nonce: number): Promise<Loaded> | Loaded {
  switch (config) {
    case "A-naive": return loadNaive(id);
    case "A-charitable": return loadCharitable(id);
    case "A2-raw": return loadRaw(id);
    case "B-protocol": return loadProtocol(id, nonce);
    case "C-channel": return loadChannel(id);
  }
}

/**
 * rAF heartbeat. A requestAnimationFrame loop records the gap between frames.
 * When the main thread is blocked (atob, number-array parse, big-string handling)
 * the next frame is delayed, so a long interval == a main-thread stall the user
 * feels. This works on WebKit, unlike the Long Tasks API.
 */
export type FrameStats = {
  frames: number;
  medianMs: number;
  longestStallMs: number;
  jankFrames: number; // frames longer than 50ms == perceptible stalls
  totalStallMs: number; // total time beyond a 16.7ms frame budget == main thread blocked
};

class FrameMeter {
  private intervals: number[] = [];
  private last = 0;
  private raf = 0;
  private on = false;

  start() {
    this.intervals = [];
    this.on = true;
    this.last = performance.now();
    const tick = () => {
      if (!this.on) return;
      const now = performance.now();
      this.intervals.push(now - this.last);
      this.last = now;
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop(): FrameStats {
    this.on = false;
    cancelAnimationFrame(this.raf);
    const xs = this.intervals;
    const sorted = [...xs].sort((a, b) => a - b);
    return {
      frames: xs.length,
      medianMs: sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0,
      longestStallMs: sorted.length ? sorted[sorted.length - 1] : 0,
      jankFrames: xs.filter((d) => d > 50).length,
      totalStallMs: xs.reduce((s, d) => s + Math.max(0, d - 16.7), 0),
    };
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Scenario 1: slideshow. Swap a displayed <img> at a target cadence; ramp the fps
 * and report the highest cadence that stays smooth (no perceptible stalls). This
 * is the "screenshot slideshow above 3fps" symptom.
 */
export type SlideshowRow = {
  config: ConfigId;
  fixture: FixtureId;
  targetFps: number;
  swaps: number;
  mainThreadBlockMs: number; // focus-independent: synchronous JS time per swap, summed
  totalStallMs: number; // rAF-based; needs the window focused (0 if backgrounded)
  longestStallMs: number;
};

const SLIDE_FPS = 30; // a demanding-but-ordinary slideshow cadence
const SLIDE_MS = 2000;

export async function runSlideshow(
  img: HTMLImageElement,
  fixture: FixtureId,
  opts: { onProgress?: (m: string) => void } = {},
): Promise<SlideshowRow[]> {
  const interval = 1000 / SLIDE_FPS;
  const rows: SlideshowRow[] = [];
  for (const config of CONFIG_IDS) {
    opts.onProgress?.(`slideshow ${fixture} / ${config}`);
    const meter = new FrameMeter();
    const end = performance.now() + SLIDE_MS;
    let prevBlob: string | null = null;
    let swaps = 0;
    let blockMs = 0;
    meter.start();
    while (performance.now() < end) {
      const t0 = performance.now();
      const { url, revoke, syncBlockMs } = await load(config, fixture, swaps++);
      blockMs += syncBlockMs;
      img.src = url;
      if (prevBlob) URL.revokeObjectURL(prevBlob);
      prevBlob = revoke ? url : null;
      const spent = performance.now() - t0;
      if (spent < interval) await sleep(interval - spent);
    }
    const s = meter.stop();
    if (prevBlob) URL.revokeObjectURL(prevBlob);
    rows.push({
      config,
      fixture,
      targetFps: SLIDE_FPS,
      swaps,
      mainThreadBlockMs: Math.round(blockMs),
      totalStallMs: Math.round(s.totalStallMs),
      longestStallMs: Math.round(s.longestStallMs),
    });
  }
  return rows;
}

/**
 * Scenario 2: thumbnail grid. Populate a grid of `count` images via each transport
 * and measure main-thread stalls while it fills. This is the "200-item grid janks"
 * symptom.
 */
export type GridRow = {
  config: ConfigId;
  fixture: FixtureId;
  totalMs: number; // wall-clock to populate the grid (focus-independent)
  mainThreadBlockMs: number; // synchronous JS time, summed (focus-independent)
  longestStallMs: number; // rAF-based; needs the window focused
  jankFrames: number; // rAF-based; needs the window focused
};

export async function runGrid(
  container: HTMLElement,
  fixture: FixtureId,
  count: number,
  opts: { onProgress?: (m: string) => void } = {},
): Promise<GridRow[]> {
  const rows: GridRow[] = [];
  for (const config of CONFIG_IDS) {
    opts.onProgress?.(`grid ${fixture} / ${config}`);
    container.replaceChildren();
    const meter = new FrameMeter();
    const t0 = performance.now();
    meter.start();
    const loads: Promise<void>[] = [];
    let blockMs = 0;
    for (let i = 0; i < count; i++) {
      const { url, revoke, syncBlockMs } = await load(config, fixture, i);
      blockMs += syncBlockMs;
      const im = new Image();
      im.width = 40;
      im.height = 40;
      loads.push(
        new Promise<void>((res) => {
          im.onload = () => {
            if (revoke) URL.revokeObjectURL(url);
            res();
          };
          im.onerror = () => res();
        }),
      );
      im.src = url;
      container.appendChild(im);
    }
    await Promise.all(loads); // wait until the grid is actually populated (fair to B-protocol)
    const totalMs = performance.now() - t0;
    const s = meter.stop();
    rows.push({
      config,
      fixture,
      totalMs: Math.round(totalMs),
      mainThreadBlockMs: Math.round(blockMs),
      longestStallMs: Math.round(s.longestStallMs),
      jankFrames: s.jankFrames,
    });
  }
  return rows;
}

/** Bytes that cross the boundary per config (for the secondary bytes table). */
export type BytesRow = { config: ConfigId; fixture: FixtureId; bytes: number; note: string };

export async function bytesTable(fixtures: FixtureId[]): Promise<BytesRow[]> {
  const rows: BytesRow[] = [];
  for (const fixture of fixtures) {
    for (const config of CONFIG_IDS) {
      if (config === "A-naive" || config === "A-charitable") {
        const len = (await invoke<string>("get_image_base64", { id: fixture })).length;
        rows.push({ config, fixture, bytes: len, note: "base64 string" });
      } else {
        const res = await invoke<ArrayBuffer | number[]>("get_image_bytes", { id: fixture });
        if (res instanceof ArrayBuffer) {
          rows.push({ config, fixture, bytes: res.byteLength, note: "raw bytes" });
        } else {
          // number[] over invoke: true wire size is the JSON text, not the element count.
          const wire = res.reduce((n, b) => n + String(b).length + 1, 0);
          rows.push({ config, fixture, bytes: wire, note: "JSON number array (not raw!)" });
        }
      }
    }
  }
  return rows;
}

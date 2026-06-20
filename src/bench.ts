import { invoke, Channel } from "@tauri-apps/api/core";
import { LongTaskMeter, percentile, median, timeAsync } from "./metrics";

export type FixtureId = "small" | "medium" | "large";
export type ConfigId = "A-naive" | "A-charitable" | "A2-raw" | "B-protocol" | "C-channel";

export type ConfigResult = {
  config: ConfigId;
  fixture: FixtureId;
  blockMedian: number;
  blockP95: number;
  e2eMedian: number;
  bytes: number;
};

/** Decode an image URL/objectURL to paintable. */
async function paint(url: string): Promise<void> {
  const img = new Image();
  img.src = url;
  await img.decode();
}

/**
 * Timed transport + paint for each config. Returns nothing: the byte count is
 * measured separately (untimed) so a byte-counting probe never pollutes the
 * block-time / e2e numbers. This is critical for honest measurement.
 */
const CONFIGS: Record<ConfigId, (id: FixtureId) => Promise<void>> = {
  // A-naive: base64 over invoke, then decode on the JS main thread (atob -> Blob).
  "A-naive": async (id) => {
    const dataUrl = await invoke<string>("get_image_base64", { id });
    const b64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes]));
    await paint(url);
    URL.revokeObjectURL(url);
  },
  // A-charitable: base64 over invoke, consumed directly as a data URL (native decode).
  "A-charitable": async (id) => {
    const dataUrl = await invoke<string>("get_image_base64", { id });
    await paint(dataUrl);
  },
  // A2-raw: raw bytes over invoke (ArrayBuffer), Blob + objectURL.
  "A2-raw": async (id) => {
    const buf = await invoke<ArrayBuffer>("get_image_bytes", { id });
    const url = URL.createObjectURL(new Blob([buf]));
    await paint(url);
    URL.revokeObjectURL(url);
  },
  // B-protocol: custom scheme, native fetch off-thread, native decode + cache.
  // Cache-busted so each iteration is a fair COLD measurement.
  "B-protocol": async (id) => {
    await paint(`bench-img://localhost/${id}?t=${Math.random()}`);
  },
  // C-channel: streamed raw chunks reassembled to a Blob. Channel delivery to JS
  // is async and can arrive AFTER invoke() resolves, so we wait for an explicit
  // end-of-stream sentinel (an empty chunk from Rust) before building the Blob.
  "C-channel": async (id) => {
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let resolveDone!: () => void;
    const done = new Promise<void>((res) => {
      resolveDone = res;
    });
    const channel = new Channel<ArrayBuffer | number[]>();
    channel.onmessage = (msg) => {
      const u8 = msg instanceof ArrayBuffer
        ? new Uint8Array(msg)
        : new Uint8Array(Uint8Array.from(msg as number[]).buffer);
      if (u8.byteLength === 0) {
        resolveDone(); // end-of-stream sentinel
        return;
      }
      chunks.push(u8);
    };
    await invoke("stream_image", { id, onChunk: channel });
    await done;
    const url = URL.createObjectURL(new Blob(chunks));
    await paint(url);
    URL.revokeObjectURL(url);
  },
};

const ALL_CONFIGS: ConfigId[] = ["A-naive", "A-charitable", "A2-raw", "B-protocol", "C-channel"];

/** Bytes that cross the boundary per config, probed once (NOT inside the timed path). */
async function wireBytes(config: ConfigId, id: FixtureId): Promise<number> {
  if (config === "A-naive" || config === "A-charitable") {
    return (await invoke<string>("get_image_base64", { id })).length;
  }
  return (await invoke<ArrayBuffer>("get_image_bytes", { id })).byteLength;
}

async function measureOnce(config: ConfigId, id: FixtureId): Promise<{ blockMs: number; e2eMs: number }> {
  const meter = new LongTaskMeter();
  meter.start();
  const e2eMs = await timeAsync(() => CONFIGS[config](id));
  // allow any trailing long task to be observed before stopping
  await new Promise((r) => setTimeout(r, 0));
  const blockMs = meter.stop();
  return { blockMs, e2eMs };
}

export type RunOpts = { warmup?: number; iterations?: number; onProgress?: (msg: string) => void };

/** Single-shot scenario: warmup then N measured iterations per config/fixture. */
export async function runSingleShot(
  fixtures: FixtureId[],
  opts: RunOpts = {},
): Promise<ConfigResult[]> {
  const warmup = opts.warmup ?? 5;
  const iterations = opts.iterations ?? 30;
  const results: ConfigResult[] = [];
  for (const fixture of fixtures) {
    for (const config of ALL_CONFIGS) {
      opts.onProgress?.(`single-shot: ${fixture} / ${config}`);
      const bytes = await wireBytes(config, fixture);
      for (let i = 0; i < warmup; i++) await measureOnce(config, fixture);
      const block: number[] = [];
      const e2e: number[] = [];
      for (let i = 0; i < iterations; i++) {
        const s = await measureOnce(config, fixture);
        block.push(s.blockMs);
        e2e.push(s.e2eMs);
      }
      results.push({
        config,
        fixture,
        blockMedian: median(block),
        blockP95: percentile(block, 95),
        e2eMedian: median(e2e),
        bytes,
      });
    }
  }
  return results;
}

export type SlideshowResult = { config: ConfigId; fixture: FixtureId; maxFps: number };

/**
 * Slideshow scenario: auto-ramp the swap cadence and report the max sustained
 * images/sec before main-thread long tasks blow the frame budget (16.7ms/frame).
 */
export async function runSlideshow(
  fixtures: FixtureId[],
  opts: { frameBudgetMs?: number; windowMs?: number; onProgress?: (msg: string) => void } = {},
): Promise<SlideshowResult[]> {
  const frameBudgetMs = opts.frameBudgetMs ?? 16.7;
  const windowMs = opts.windowMs ?? 1000;
  const cadences = [5, 10, 20, 30, 45, 60, 90, 120];
  const results: SlideshowResult[] = [];
  for (const fixture of fixtures) {
    for (const config of ALL_CONFIGS) {
      opts.onProgress?.(`slideshow: ${fixture} / ${config}`);
      let maxFps = 0;
      for (const fps of cadences) {
        const meter = new LongTaskMeter();
        meter.start();
        const interval = 1000 / fps;
        const frames = Math.max(1, Math.round((windowMs / 1000) * fps));
        for (let i = 0; i < frames; i++) {
          await CONFIGS[config](fixture);
          await new Promise((r) => setTimeout(r, interval));
        }
        const blockMs = meter.stop();
        const janky = blockMs / frames > frameBudgetMs;
        if (janky) break;
        maxFps = fps;
      }
      results.push({ config, fixture, maxFps });
    }
  }
  return results;
}

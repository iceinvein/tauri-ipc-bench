/** Nearest-rank percentile. p in [0,100]. Returns NaN for empty input. */
export function percentile(values: number[], p: number): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const rank = Math.ceil((p / 100) * sorted.length);
  const idx = Math.min(Math.max(rank, 1), sorted.length) - 1;
  return sorted[idx];
}

export const median = (values: number[]) => percentile(values, 50);

/**
 * Sums main-thread long-task time (ms) observed within a window.
 * A "long task" is >50ms per the W3C Long Tasks API.
 */
export class LongTaskMeter {
  private total = 0;
  private observer: PerformanceObserver | null = null;

  start() {
    this.total = 0;
    if (typeof PerformanceObserver === "undefined") return;
    try {
      this.observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) this.total += entry.duration;
      });
      this.observer.observe({ entryTypes: ["longtask"] });
    } catch {
      this.observer = null; // longtask unsupported on this webview
    }
  }

  /** Stop and return total long-task ms in the window. */
  stop(): number {
    this.observer?.takeRecords?.().forEach((e) => (this.total += e.duration));
    this.observer?.disconnect();
    this.observer = null;
    return this.total;
  }
}

/** High-resolution timer around an async operation; returns elapsed ms. */
export async function timeAsync(fn: () => Promise<void>): Promise<number> {
  const t0 = performance.now();
  await fn();
  return performance.now() - t0;
}

# tauri-ipc-bench

Measures the cost of moving image bytes across the JS-to-native boundary in a
Tauri 2 webview app, five ways, so you can see where the "serialize + copy tax"
actually lands. Companion to the blog post "It's physics, not a bug."

## The five configs

| Config | What crosses | Removes vs. the row above |
|---|---|---|
| A-naive | base64 over `invoke`, decoded on the JS main thread | (baseline) |
| A-charitable | base64 over `invoke`, `<img src="data:...">` | the JS-thread decode |
| A2-raw | raw bytes over `invoke` (`ipc::Response`) | base64 + JSON |
| B-protocol | `bench-img://` custom scheme, raw bytes off-thread | command IPC on the hot path |
| C-channel | `ipc::Channel` streamed raw chunks | (the streaming option) |

## Run it

Prerequisites: Rust (see `src-tauri/rust-toolchain.toml`), Bun, and the Tauri 2
system deps for your OS (https://v2.tauri.app/start/prerequisites/).

```bash
bun install
bun run dev        # dev window
bun run release    # optimized build (use this for real numbers)
bun test           # frontend unit tests
cd src-tauri && cargo test   # rust unit tests
```

Click "Run single-shot" and "Run slideshow", then "Copy results".

## Caveats

Numbers are machine-specific (they depend on CPU, OS, and WebView). Always
report your hardware alongside them; see `RESULTS.md` for a reference run.
The `longtask` PerformanceObserver entry is what makes main-thread block time
visible; if your WebView lacks it, block-time columns read 0. The base64 path's
bytes-on-wire is the data-URL string length; raw paths report the file byte size.
B-protocol is measured cold (cache-busted each iteration).

## Measurement caveats

- **Slideshow measures B-protocol cold on every frame.** Each swap cache-busts the
  `bench-img://` URL, so the sustained-throughput number for B does not benefit from
  the WebView's native cache. This understates B (its real-world advantage includes
  caching); it is conservative, not flattering.
- **Requested img/sec is an upper bound.** The slideshow awaits each frame's work then
  sleeps a fixed interval, so the true cadence is `work + interval`. "Max sustained
  img/sec" is the highest requested cadence that stays within the frame budget on
  average across the window; read it as a relative ranking, not a hard frame guarantee.
- **Long-task granularity.** Main-thread block time uses the Long Tasks API, which only
  reports tasks longer than 50ms. Sub-50ms main-thread work (e.g. the A2-raw Blob hop)
  reads as 0 block time. The metric is designed to surface the A-naive freeze versus
  B-protocol's near-zero block, which it does; it is not a fine-grained profiler.
- **Custom-scheme URL is macOS/Linux-shaped.** The frontend requests
  `bench-img://localhost/<id>`. On Windows/Android, Tauri serves custom schemes as
  `http://bench-img.localhost/<id>` (the CSP already allows both). Re-run numbers per
  platform; results are machine-specific regardless.

## Fixture sizes (as shipped)

`small.webp` ~474 KB, `medium.png` ~1.5 MB, `large.png` ~6.0 MB. The small tier is a
q70 WebP of random-noise source, which is incompressible, so it lands above a typical
~300 KB photo; the apples-to-apples property still holds since the harness measures the
exact bytes that cross the boundary.

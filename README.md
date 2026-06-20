# tauri-ipc-bench

Does pushing images across IPC freeze the main thread? This Tauri 2 app drives a
real **slideshow** and a **200-image thumbnail grid** through five transports while
measuring how long the JS main thread is held. Companion to the blog post
"It's physics, not a bug."

## The five transports

| Transport | What crosses | Main-thread cost |
|---|---|---|
| A-naive | base64 over `invoke`, decoded in JS (`atob`) | the big string + the JS base64 decode |
| A-charitable | base64 over `invoke`, handed to `<img src="data:...">` | the big string (native decode) |
| A2-raw | `Vec<u8>` over `invoke` (`ipc::Response`) | see note: Tauri ships this as a JSON number array, not raw bytes |
| B-protocol | `bench-img://` custom scheme, fetched + decoded natively | ~none: the bytes never touch JS |
| C-channel | `ipc::Channel` streamed raw chunks | per-chunk assembly in JS |

> **A2-raw note:** returning `ipc::Response`/`Vec<u8>` from a command does **not**
> give the frontend an `ArrayBuffer` here; `invoke` delivers it as a JSON array of
> numbers (`[82,73,70,...]`), which is larger than base64 (see the bytes table) and
> must be parsed in JS. The "raw bytes over invoke" path is, in practice, the worst
> of all. The frontend normalizes it so the app still works.

## Metrics

- **Main-thread block (ms)** — synchronous JS time the transport holds the main
  thread (`atob`, number-array parse, chunk assembly), measured with
  `performance.now()`. **Focus-independent and robust** — does not depend on the
  window being foreground.
- **rAF stall / jank** — a `requestAnimationFrame` heartbeat measures dropped/late
  frames, i.e. the freeze a user actually feels. **Requires the window focused**
  (WebKit throttles `requestAnimationFrame` and `setTimeout` for background windows,
  so these read ~0 if the app is not the active window).
- **Bytes on the wire** — base64 inflation (~1.33x) and the A2-raw number-array blow-up.

The two scenarios: a **slideshow** at 30fps on the large (screenshot-sized) fixture,
and a **200-item grid** of the small (thumbnail) fixture.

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

**Keep the app window focused while a run is in progress** (otherwise the rAF stall
columns throttle to 0; the block and bytes columns are unaffected). Click
"Run slideshow", "Run 200-grid", and "Bytes table", then "Copy results (Markdown)"
and paste into `RESULTS.md`.

## Caveats

- Numbers are machine-specific (CPU, OS, WebView). Report your hardware; see `RESULTS.md`.
- **A-charitable / A2-raw block ≈ 0 does not mean free.** Their cost is the IPC
  *deserialization* of the big payload (the 8MB base64 string / the number array),
  which happens inside `invoke`'s promise resolution, before the synchronous timer
  starts. The rAF stall and the achieved-swap count capture it; the block metric does not.
- **Grid populate time** is wall-clock to a fully-loaded grid and mixes JS-thread work
  (base64) with off-thread native decode (B-protocol), so similar totals can hide very
  different main-thread occupancy. Read **block** and **jank** for the freeze story.
- **Custom-scheme URL is macOS/Linux-shaped** (`bench-img://localhost/<id>`); Windows
  serves custom schemes as `http://bench-img.localhost/<id>` (the CSP allows both).

## Fixture sizes (as shipped)

`small.webp` ~474 KB, `medium.png` ~1.5 MB, `large.png` ~6.0 MB. The small tier is a
q70 WebP of random-noise source (incompressible), so it lands above a typical ~300 KB
photo; that does not affect the comparison since the harness measures the exact bytes
each transport moves.

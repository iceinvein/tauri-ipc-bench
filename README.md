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

# Reference results

**Machine:** Apple M2 Max / macOS 26.5.1
**Build:** release (`cargo tauri build`), Tauri 2.11, Rust 1.95
**Date:** 2026-06-20

Numbers are machine-specific; reproduce with `bun run release` and the app window
focused. Read **main-thread block** and **jank** for the freeze story; populate time
is wall-clock and mixes JS work with off-thread native decode.

### Slideshow @ 30fps, large

| Config | Fixture | Swaps | Main-thread block (ms) | rAF stall (ms, focused) | Longest stall (ms) |
|---|---|---|---|---|---|
| A-naive | large | 53 | 891 | 1129 | 50 |
| A-charitable | large | 60 | 0 | 251 | 36 |
| A2-raw | large | 10 | 48 | 1811 | 241 |
| B-protocol | large | 57 | 0 | 46 | 24 |
| C-channel | large | 17 | 50 | 1672 | 131 |

### 200-image grid

| Config | Fixture | Populate (ms) | Main-thread block (ms) | rAF jank (focused) | Longest stall (ms) |
|---|---|---|---|---|---|
| A-naive | small | 5728 | 266 | 43 | 271 |
| A-charitable | small | 559 | 0 | 0 | 31 |
| A2-raw | small | 7054 | 39 | 3 | 63 |
| B-protocol | small | 1265 | 0 | 0 | 36 |
| C-channel | small | 7449 | 55 | 2 | 63 |

### Bytes on the wire

| Config | Fixture | Bytes | Note |
|---|---|---|---|
| A-naive / A-charitable | small | 648,431 | base64 string (~1.33x raw) |
| A2-raw / B-protocol / C-channel | small | 1,735,560 | A2-raw arrives as a JSON number array (~3.6x raw) |
| A-naive / A-charitable | large | 8,414,614 | base64 string |
| A2-raw | large | 22,530,493 | JSON number array, not raw bytes |

## Reading the numbers

- **B-protocol is the only path that stays responsive.** Slideshow: 57/60 swaps, 46ms
  stall, 0 JS block. Grid: 0 jank, 0 block. The bytes never enter JS, so the main thread
  is free; the webview fetches and decodes the custom scheme natively, off-thread.
- **A-naive freezes the main thread doing the base64 decode in JS** (`atob` + copy):
  891ms of block over a 2s slideshow, 43 dropped frames populating the grid.
- **A-charitable shows it is the JS decode, not base64 itself** that freezes: block = 0,
  grid jank = 0, because the data URL is decoded natively. It still pays a 251ms slideshow
  stall receiving the 8MB string over IPC, so it is better, not free.
- **A2-raw is the worst.** "Raw `Vec<u8>` over invoke" is delivered to JS as a JSON number
  array (~3.6x the raw size, 22.5MB at large), so the slideshow manages only 10 of 60
  swaps and stalls 1811ms. Raw bytes need a custom protocol or channel, not `invoke`.
- **C-channel** carries raw bytes correctly but the per-chunk JS assembly and channel
  overhead still stall the main thread (17 swaps, 1672ms).

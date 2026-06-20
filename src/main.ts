import {
  runSlideshow,
  runGrid,
  bytesTable,
  type SlideshowRow,
  type GridRow,
  type BytesRow,
} from "./bench";

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const stage = $<HTMLImageElement>("#stage");
const grid = $<HTMLDivElement>("#grid");
const setStatus = (s: string) => {
  $("#status").textContent = s;
};

let lastSlide: SlideshowRow[] = [];
let lastGrid: GridRow[] = [];
let lastBytes: BytesRow[] = [];

function showError(label: string, e: unknown) {
  const er = e as { message?: string; stack?: string };
  $("#results").innerHTML =
    `<pre style="color:#b00;white-space:pre-wrap">${label}: ${er?.message ?? e}\n\n${er?.stack ?? ""}</pre>`;
  setStatus(`error: ${er?.message ?? e}`);
}
window.addEventListener("unhandledrejection", (e) => showError("unhandled rejection", e.reason));

function table(caption: string, head: string[], body: string[][]) {
  const th = head.map((h) => `<th>${h}</th>`).join("");
  const tr = body.map((row) => `<tr>${row.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("");
  return `<table><caption>${caption}</caption><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table>`;
}

function render() {
  let html = "";
  if (lastSlide.length) {
    html += table(
      `Slideshow @ ${lastSlide[0]?.targetFps ?? 30}fps, large (lower is better)`,
      ["Config", "Fixture", "Swaps", "Main-thread block (ms)", "rAF stall (ms, focused)", "Longest stall (ms)"],
      lastSlide.map((r) => [r.config, r.fixture, String(r.swaps), String(r.mainThreadBlockMs), String(r.totalStallMs), String(r.longestStallMs)]),
    );
  }
  if (lastGrid.length) {
    html += table(
      "200-image grid (lower is better)",
      ["Config", "Fixture", "Populate (ms)", "Main-thread block (ms)", "rAF jank (focused)", "Longest stall (ms)"],
      lastGrid.map((r) => [r.config, r.fixture, String(r.totalMs), String(r.mainThreadBlockMs), String(r.jankFrames), String(r.longestStallMs)]),
    );
  }
  if (lastBytes.length) {
    html += table(
      "Bytes on the wire",
      ["Config", "Fixture", "Bytes", "Note"],
      lastBytes.map((r) => [r.config, r.fixture, r.bytes.toLocaleString(), r.note]),
    );
  }
  $("#results").innerHTML = html;
}

function toMarkdown(): string {
  const out: string[] = [];
  if (lastSlide.length) {
    out.push(`### Slideshow @ ${lastSlide[0]?.targetFps ?? 30}fps, large`, "", "| Config | Fixture | Swaps | Main-thread block (ms) | rAF stall (ms, focused) | Longest stall (ms) |", "|---|---|---|---|---|---|");
    for (const r of lastSlide) out.push(`| ${r.config} | ${r.fixture} | ${r.swaps} | ${r.mainThreadBlockMs} | ${r.totalStallMs} | ${r.longestStallMs} |`);
    out.push("");
  }
  if (lastGrid.length) {
    out.push("### 200-image grid", "", "| Config | Fixture | Populate (ms) | Main-thread block (ms) | rAF jank (focused) | Longest stall (ms) |", "|---|---|---|---|---|---|");
    for (const r of lastGrid) out.push(`| ${r.config} | ${r.fixture} | ${r.totalMs} | ${r.mainThreadBlockMs} | ${r.jankFrames} | ${r.longestStallMs} |`);
    out.push("");
  }
  if (lastBytes.length) {
    out.push("### Bytes on the wire", "", "| Config | Fixture | Bytes | Note |", "|---|---|---|---|");
    for (const r of lastBytes) out.push(`| ${r.config} | ${r.fixture} | ${r.bytes} | ${r.note} |`);
  }
  return out.join("\n");
}

$("#run-slideshow").addEventListener("click", async () => {
  setStatus("running slideshow...");
  try {
    lastSlide = await runSlideshow(stage, "large", { onProgress: setStatus });
    render();
    setStatus("slideshow done");
  } catch (e) {
    showError("slideshow failed", e);
  }
});

$("#run-grid").addEventListener("click", async () => {
  setStatus("running 200-grid...");
  try {
    lastGrid = await runGrid(grid, "small", 200, { onProgress: setStatus });
    render();
    setStatus("grid done");
  } catch (e) {
    showError("grid failed", e);
  }
});

$("#run-bytes").addEventListener("click", async () => {
  setStatus("measuring bytes...");
  try {
    lastBytes = await bytesTable(["small", "medium", "large"]);
    render();
    setStatus("bytes done");
  } catch (e) {
    showError("bytes failed", e);
  }
});

$("#copy-md").addEventListener("click", async () => {
  await navigator.clipboard.writeText(toMarkdown());
  setStatus("copied Markdown");
});

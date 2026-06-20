import {
  runSingleShot,
  runSlideshow,
  type ConfigResult,
  type SlideshowResult,
  type FixtureId,
} from "./bench";

const FIXTURES: FixtureId[] = ["small", "medium", "large"];
const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

let lastSingle: ConfigResult[] = [];
let lastSlide: SlideshowResult[] = [];

function setStatus(s: string) {
  $("#status").textContent = s;
}

function showError(label: string, e: unknown) {
  const err = e as { message?: string; stack?: string };
  const msg = err?.message ?? String(e);
  const stack = err?.stack ?? "";
  $("#results").innerHTML =
    `<pre style="color:#b00;white-space:pre-wrap">${label}: ${msg}\n\n${stack}</pre>`;
  setStatus(`error: ${msg}`);
}

// Surface any stray async failure instead of silently stalling.
window.addEventListener("unhandledrejection", (e) => showError("unhandled rejection", e.reason));

function renderSingle(rows: ConfigResult[]) {
  const head = ["Config", "Fixture", "Block median (ms)", "Block p95 (ms)", "E2E median (ms)", "Bytes"];
  const body = rows.map((r) => [
    r.config, r.fixture,
    r.blockMedian.toFixed(2), r.blockP95.toFixed(2),
    r.e2eMedian.toFixed(2), r.bytes.toLocaleString(),
  ]);
  return table("Single-shot", head, body);
}

function renderSlide(rows: SlideshowResult[]) {
  const head = ["Config", "Fixture", "Max sustained img/sec"];
  const body = rows.map((r) => [r.config, r.fixture, String(r.maxFps)]);
  return table("Slideshow (auto-ramp)", head, body);
}

function table(caption: string, head: string[], body: string[][]) {
  const th = head.map((h) => `<th>${h}</th>`).join("");
  const tr = body.map((row) => `<tr>${row.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("");
  return `<table><caption>${caption}</caption><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table>`;
}

function toMarkdown(): string {
  const lines: string[] = [];
  if (lastSingle.length) {
    lines.push("### Single-shot", "", "| Config | Fixture | Block median (ms) | Block p95 (ms) | E2E median (ms) | Bytes |", "|---|---|---|---|---|---|");
    for (const r of lastSingle) lines.push(`| ${r.config} | ${r.fixture} | ${r.blockMedian.toFixed(2)} | ${r.blockP95.toFixed(2)} | ${r.e2eMedian.toFixed(2)} | ${r.bytes} |`);
    lines.push("");
  }
  if (lastSlide.length) {
    lines.push("### Slideshow (max sustained img/sec)", "", "| Config | Fixture | Max img/sec |", "|---|---|---|");
    for (const r of lastSlide) lines.push(`| ${r.config} | ${r.fixture} | ${r.maxFps} |`);
  }
  return lines.join("\n");
}

$("#run-single").addEventListener("click", async () => {
  setStatus("running single-shot...");
  try {
    lastSingle = await runSingleShot(FIXTURES, { onProgress: setStatus });
    $("#results").innerHTML = renderSingle(lastSingle) + (lastSlide.length ? renderSlide(lastSlide) : "");
    setStatus("single-shot done");
  } catch (e) {
    showError("single-shot failed", e);
  }
});

$("#run-slideshow").addEventListener("click", async () => {
  setStatus("running slideshow (this ramps cadence, give it a moment)...");
  try {
    lastSlide = await runSlideshow(FIXTURES, { onProgress: setStatus });
    $("#results").innerHTML = (lastSingle.length ? renderSingle(lastSingle) : "") + renderSlide(lastSlide);
    setStatus("slideshow done");
  } catch (e) {
    showError("slideshow failed", e);
  }
});

$("#copy-md").addEventListener("click", async () => {
  await navigator.clipboard.writeText(toMarkdown());
  setStatus("copied Markdown");
});

$("#copy-json").addEventListener("click", async () => {
  await navigator.clipboard.writeText(JSON.stringify({ single: lastSingle, slideshow: lastSlide }, null, 2));
  setStatus("copied JSON");
});

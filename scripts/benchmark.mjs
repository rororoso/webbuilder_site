import { _electron as electron, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
const output = path.resolve("test-results/benchmark");
await fs.mkdir(output, { recursive: true });
const svg = await fs.readFile("fixtures/import/garten.svg");
const make = (id, tag, text = "", base = {}, children = [], attrs = {}) => ({
  id,
  tag,
  name: "Benchmark " + id,
  text,
  attrs,
  styles: { base, tablet: {}, mobile: {} },
  hidden: { base: false, tablet: false, mobile: false },
  children,
});
const assets = Array.from({ length: 20 }, (_, i) => ({
  id: "abench" + i,
  name: "garten-" + i + ".svg",
  mime: "image/svg+xml",
  data: svg.toString("base64"),
}));
const root = make(
  "nbenchroot",
  "body",
  "",
  { "font-family": "Arial, sans-serif", margin: "0", padding: "24px" },
  Array.from({ length: 499 }, (_, i) =>
    i < 20
      ? make(
          "nbench" + i,
          "img",
          "",
          { width: "120px", height: "70px", display: "inline-block" },
          [],
          { src: "asset:abench" + i, alt: "Referenzbild " + i },
        )
      : make(
          "nbench" + i,
          i === 20 ? "h1" : "p",
          i === 20
            ? "Performance-Referenz"
            : "Element " + i + " – reproduzierbare lokale Testinhalte.",
          { "font-size": i === 20 ? "48px" : "16px", margin: "8px 0" },
        ),
  ),
);
const project = {
  version: 1,
  title: "Performance · 500 Elemente",
  language: "de",
  root,
  assets,
  navbarBreakpoint: 767,
};
project.root.children[20].styles.mobile["font-size"] = "28px";
const fixture = path.resolve("fixtures/benchmark.wwb");
await fs.writeFile(fixture, JSON.stringify(project));
const env = { ...process.env, WWB_PROFILE: path.join(output, "profile") };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({
  executablePath: path.resolve(
    process.env.WWB_EXECUTABLE_PATH ||
      "dist/win-unpacked/WinWebBuilder.exe",
  ),
  env,
});
try {
  const page = await app.firstWindow();
  await page
    .getByRole("heading", { name: "Hier nimmt deine Idee Form an." })
    .waitFor();
  await app.context().setOffline(true);
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [file],
    });
    dialog.showMessageBox = async () => ({ response: 1 });
  }, fixture);
  await page.getByRole("button", { name: "Öffnen", exact: true }).click();
  await expect(page.locator(".project-heading strong")).toHaveText(
    project.title,
  );
  const frame = page.frameLocator("iframe");
  await expect(frame.locator("img")).toHaveCount(20);
  const viewport = await page.evaluate(async () => {
    const results = [];
    for (let i = 0; i < 22; i++) {
      const mobile = i % 2 === 0;
      const button = [
        ...document.querySelectorAll(".viewport-controls button"),
      ].find((b) => b.textContent.includes(mobile ? "Mobil" : "Desktop"));
      const start = performance.now();
      button.click();
      await new Promise((resolve) => {
        const poll = () => {
          const win = document.querySelector("iframe").contentWindow;
          if (
            win.innerWidth === (mobile ? 375 : 1200) &&
            win.getComputedStyle(win.document.querySelector("h1")).fontSize ===
              (mobile ? "28px" : "48px")
          )
            requestAnimationFrame(() => resolve());
          else requestAnimationFrame(poll);
        };
        requestAnimationFrame(poll);
      });
      if (i > 1) results.push(performance.now() - start);
    }
    return results;
  });
  const heading = frame.getByRole("heading", {
    name: "Performance-Referenz",
    exact: true,
  });
  await heading.scrollIntoViewIfNeeded();
  await heading.click();
  const editing = await page.evaluate(async () => {
    const input = document.querySelector('input[aria-label="Schriftgröße"]'),
      setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set,
      results = [];
    for (let i = 0; i < 20; i++) {
      const value = 32 + (i % 2) + "px",
        start = performance.now();
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise((resolve) => {
        const poll = () => {
          const win = document.querySelector("iframe").contentWindow;
          if (
            win.getComputedStyle(win.document.querySelector("h1")).fontSize ===
            value
          )
            requestAnimationFrame(() => resolve());
          else requestAnimationFrame(poll);
        };
        requestAnimationFrame(poll);
      });
      results.push(performance.now() - start);
    }
    return results;
  });
  await page.getByRole("button", { name: "Bausteine", exact: true }).click();
  const frames = await page.evaluate(async () => {
    const source = document.querySelector('[data-component="section"]'),
      frame = document.querySelector("iframe"),
      win = frame.contentWindow,
      target = win.document.querySelector("h1"),
      dt = new DataTransfer();
    source.dispatchEvent(
      new DragEvent("dragstart", { bubbles: true, dataTransfer: dt }),
    );
    const samples = [];
    let previous = 0;
    await new Promise((resolve) => {
      let i = 0;
      function tick(now) {
        if (previous && i > 10) samples.push(now - previous);
        previous = now;
        const rect = target.getBoundingClientRect();
        target.dispatchEvent(
          new win.DragEvent("dragover", {
            bubbles: true,
            cancelable: true,
            dataTransfer: dt,
            clientX: rect.left + 20 + (i % 30),
            clientY: rect.top + 2,
          }),
        );
        if (++i < 190) requestAnimationFrame(tick);
        else resolve();
      }
      requestAnimationFrame(tick);
    });
    source.dispatchEvent(
      new DragEvent("dragend", { bubbles: true, dataTransfer: dt }),
    );
    return samples;
  });
  const summary = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    return {
      samples: values.length,
      min: sorted[0],
      median: sorted[Math.floor(sorted.length / 2)],
      p95: sorted[Math.floor(sorted.length * 0.95)],
      max: sorted.at(-1),
    };
  };
  const frameSummary = summary(frames),
    report = {
      date: new Date().toISOString(),
      os: {
        platform: os.platform(),
        release: os.release(),
        version: os.version(),
        arch: os.arch(),
      },
      hardware: {
        cpu: os.cpus()[0].model,
        logicalCpus: os.cpus().length,
        totalMemoryGB: Math.round(os.totalmem() / 2 ** 30),
      },
      fixture: {
        elements: 500,
        images: 20,
        eachImageBytes: svg.length,
        projectBytes: (await fs.stat(fixture)).size,
      },
      method:
        "Gebaute Electron-App, offline. Eingabe bis passendem Layout und nächstem requestAnimationFrame; 20 Ansichtswechsel, 20 Style-Eingaben. 179 Frameintervalle während Drag-Indicator-Verarbeitung; echter Drag-and-Drop separat in E2E.",
      viewportMs: summary(viewport),
      editingMs: summary(editing),
      dragFrameMs: frameSummary,
      dragMedianFps: 1000 / frameSummary.median,
      dragMeanFps: 1000 / (frames.reduce((a, b) => a + b, 0) / frames.length),
    };
  await fs.writeFile(
    path.join(output, "results.json"),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
  expect(report.viewportMs.max).toBeLessThan(100);
  expect(report.editingMs.max).toBeLessThan(100);
} finally {
  await app.close();
}

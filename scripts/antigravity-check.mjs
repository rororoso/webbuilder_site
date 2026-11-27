import { build } from "esbuild";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import path from "node:path";

const output = path.resolve("test-results/antigravity");
await fs.mkdir(output, { recursive: true });
await build({
  stdin: {
    contents:
      'export { GeminiBridge } from "./electron/gemini"; export { findAntigravity } from "./electron/antigravity"; export { newProject } from "./src/components/catalog";',
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "cjs",
  outfile: path.join(output, "check.cjs"),
});
const { GeminiBridge, findAntigravity, newProject } = createRequire(
  import.meta.url,
)(path.join(output, "check.cjs"));
const launch = await findAntigravity();
if (!launch)
  throw new Error("Installierte Antigravity CLI wurde nicht gefunden.");
console.log("Installed Antigravity:", JSON.stringify(launch));
const events = [];
const bridge = new GeminiBridge(path.join(output, "profile"), (event) => {
  events.push(event);
  if (event.type === "approval") void bridge.respond(event.id, false);
  if (event.type === "message") process.stdout.write(event.text);
  if (event.type === "error") console.log("Agent error:", event.message);
});
const watchdog = setTimeout(() => {
  bridge.dispose();
  process.exitCode = 1;
}, 90000);
try {
  const status = await bridge.connect();
  console.log("Actual ACP status:", JSON.stringify(status));
  if (!status.connected || !status.authType || !status.models.length)
    throw new Error(
      "Antigravity ist nicht angemeldet oder meldet keine Modelle.",
    );
  if (process.argv.includes("--prompt")) {
    await bridge.send({
      project: newProject(),
      selected: "",
      model: "",
      effort: "",
      prompt:
        "Antworte ausschließlich mit ANTIGRAVITY_VERBUNDEN. Verändere keine Dateien und nutze keine Werkzeuge.",
    });
    console.log();
    if (
      !events.some(
        (event) => event.type === "done" && event.status === "completed",
      )
    )
      throw new Error("Echter Modellaufruf fehlgeschlagen.");
  }
  await fs.writeFile(
    path.join(output, "results.json"),
    JSON.stringify(
      {
        passed: true,
        launch,
        status,
        livePrompt: process.argv.includes("--prompt"),
        events,
      },
      null,
      2,
    ),
  );
} finally {
  clearTimeout(watchdog);
  bridge.dispose();
}

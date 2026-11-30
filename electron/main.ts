import { app, BrowserWindow, ipcMain, dialog, shell, session } from "electron";
import path from "node:path";
import fs from "node:fs/promises";
import { CodexBridge } from "./codex";
import { GeminiBridge } from "./gemini";
import type { CodexRequest } from "../src/shared/codex";
import {
  preparePreviewProtocol,
  installPreviewProtocol,
  publishPreview,
} from "./preview";
preparePreviewProtocol();
import { preparePhotoUpload } from "./photo-upload";
import { validateProject } from "../src/shared/model";
import {
  readProject,
  saveProject,
  importFile,
  exportProject,
} from "./files";
let window: BrowserWindow;
let currentPath = "";
let dirty = false;
let discarding = false;
const testProfile = process.env.WWB_PROFILE;
if (testProfile) app.setPath("userData", path.resolve(testProfile));
async function discard(): Promise<boolean> {
  if (!dirty) return true;
  const result = await dialog.showMessageBox(window, {
    type: "warning",
    title: "Ungespeicherte Änderungen",
    message: "Änderungen verwerfen?",
    detail:
      "Speichere das Projekt vor dem Fortfahren, wenn du die Änderungen behalten möchtest.",
    buttons: ["Abbrechen", "Verwerfen"],
    defaultId: 0,
    cancelId: 0,
  });
  return result.response === 1;
}
app.whenReady().then(() => {
  installPreviewProtocol();
  window = new BrowserWindow({
    show: false,
    width: 1500,
    height: 980,
    minWidth: 1050,
    minHeight: 700,
    backgroundColor: "#eef2ef",
    title: "WinWebBuilder",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window.once("ready-to-show", () => {
    window.maximize();
    window.show();
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  let htmlFullscreen = false;
  window.webContents.on("enter-html-full-screen", () => { htmlFullscreen = true; });
  window.webContents.on("leave-html-full-screen", () => { htmlFullscreen = false; });
  // Handle Escape here as well when keyboard focus is inside the preview iframe.
  window.webContents.on("before-input-event", (event, input) => {
    if (htmlFullscreen && input.type === "keyDown" && input.key === "Escape") {
      event.preventDefault();
      void window.webContents.executeJavaScript("document.exitFullscreen()")
        .catch(() => {});
    }
  });
  session.defaultSession.setPermissionRequestHandler(
    (contents, permission, callback, details) => callback(
      permission === "fullscreen" && contents === window.webContents &&
      details.isMainFrame && details.requestingUrl === window.webContents.getURL(),
    ),
  );
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    const remote = /^https?:/.test(details.url);
    const dev =
      process.env.WWB_DEV_URL &&
      details.url.startsWith(process.env.WWB_DEV_URL);
    // Online embeds (for example a map opened by the website's consent
    // button) may load inside the sandboxed preview. The editor and the
    // preview document itself retain their local-only resource policy.
    let embeddedPreview = false;
    for (let frame = details.frame?.parent; frame; frame = frame.parent)
      if (frame.url.startsWith("wwb-site://")) embeddedPreview = true;
    callback({ cancel: remote && !dev && !embeddedPreview });
  });
  const trusted = (
    event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent,
  ) =>
    event.sender === window.webContents &&
    event.senderFrame === window.webContents.mainFrame;
  function handle(channel: string, fn: (...args: unknown[]) => unknown) {
    ipcMain.handle(channel, async (event, ...args) => {
      if (!trusted(event)) throw new Error("Nicht erlaubter Aufrufer.");
      return fn(...args);
    });
  }
  const codex = new CodexBridge(
    app.getPath("userData"),
    (event) => {
      if (!window.isDestroyed()) window.webContents.send("codex:event", event);
    },
    (url) => shell.openExternal(url),
  );
  const gemini = new GeminiBridge(app.getPath("userData"), (event) => {
    if (!window.isDestroyed()) window.webContents.send("gemini:event", event);
  });
  for (const [provider, bridge] of [
    ["codex", codex],
    ["gemini", gemini],
  ] as const) {
    handle(provider + ":connect", () => bridge.connect());
    handle(provider + ":login", () => bridge.login());
    handle(provider + ":send", (request) =>
      bridge.send(request as CodexRequest),
    );
    handle(provider + ":stop", () => bridge.stop());
    handle(provider + ":reset", () => bridge.reset());
    handle(provider + ":respond", (id, answer) => {
      if (
        typeof id !== "string" ||
        !(typeof answer === "boolean" || (answer && typeof answer === "object"))
      )
        throw new Error("Ungültige Agent-Antwort.");
      return bridge.respond(id, answer as boolean | Record<string, string>);
    });
  }
  window.on("closed", () => {
    codex.dispose();
    gemini.dispose();
  });
  handle("project:open", async () => {
    if (!(await discard())) return null;
    const picked = await dialog.showOpenDialog(window, {
      filters: [{ name: "WinWebBuilder-Projekt", extensions: ["wwb"] }],
      properties: ["openFile"],
    });
    if (picked.canceled) return null;
    const project = await readProject(picked.filePaths[0]);
    currentPath = picked.filePaths[0];
    dirty = false;
    return { project, path: currentPath };
  });
  handle("project:save", async (input, saveAs) => {
    const p = validateProject(input);
    let destination = currentPath;
    if (!destination || saveAs === true) {
      const picked = await dialog.showSaveDialog(window, {
        defaultPath: currentPath || "Meine Website.wwb",
        filters: [{ name: "WinWebBuilder-Projekt", extensions: ["wwb"] }],
      });
      if (picked.canceled || !picked.filePath) return null;
      destination = picked.filePath.endsWith(".wwb")
        ? picked.filePath
        : picked.filePath + ".wwb";
    }
    await saveProject(destination, p);
    currentPath = destination;
    return destination;
  });
  handle("html:import", async () => {
    if (!(await discard())) return null;
    const picked = await dialog.showOpenDialog(window, {
      filters: [{ name: "HTML-Website", extensions: ["html", "htm"] }],
      properties: ["openFile"],
    });
    if (picked.canceled) return null;
    return importFile(picked.filePaths[0]);
  });
  handle("html:export", async (input) => {
    const p = validateProject(input);
    const picked = await dialog.showOpenDialog(window, {
      title: "Export-Zielordner wählen",
      properties: ["openDirectory", "createDirectory"],
    });
    if (picked.canceled) return null;
    const dir = picked.filePaths[0];
    if ((await fs.readdir(dir)).length) {
      const answer = await dialog.showMessageBox(window, {
        type: "warning",
        message: "In diesen Ordner exportieren?",
        detail:
          "Gleichnamige Website-Dateien werden ersetzt. Andere Dateien bleiben erhalten.",
        buttons: ["Abbrechen", "Exportieren"],
        cancelId: 0,
        defaultId: 0,
      });
      if (answer.response !== 1) return null;
    }
    await exportProject(dir, p);
    return dir;
  });
  handle("assets:open", async () => {
    const picked = await dialog.showOpenDialog(window, {
      filters: [
        {
          name: "Bilder und Videos",
          extensions: [
            "png",
            "jpg",
            "jpeg",
            "gif",
            "webp",
            "avif",
            "svg",
            "mp4",
            "webm",
            "ogg",
          ],
        },
      ],
      properties: ["openFile", "multiSelections"],
    });
    if (picked.canceled) return [];
    const assets = [];
    for (const file of picked.filePaths) assets.push(await preparePhotoUpload(file));
    return assets;
  });
  handle("project:discard", async () => {
    if (!(await discard())) return false;
    currentPath = "";
    dirty = false;
    return true;
  });
  handle("external:open", async (value) => {
    if (typeof value !== "string" || !/^(?:https?:\/\/|mailto:)/i.test(value) || /[\r\n\0]/.test(value))
      throw new Error("Nur Web- und E-Mail-Links können extern geöffnet werden.");
    await shell.openExternal(value);
  });
  handle("preview:publish", (input) => publishPreview(input));
  ipcMain.on("project:dirty", (event, value) => {
    if (trusted(event) && typeof value === "boolean") dirty = value;
  });
  window.on("close", (event) => {
    if (dirty && !discarding) {
      event.preventDefault();
      void discard().then((ok) => {
        if (ok) {
          discarding = true;
          window.close();
        }
      });
    }
  });
  if (process.env.WWB_DEV_URL) void window.loadURL(process.env.WWB_DEV_URL);
  else void window.loadFile(path.join(__dirname, "../build/index.html"));
});
app.on("window-all-closed", () => app.quit());

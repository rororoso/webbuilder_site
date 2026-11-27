import { useEffect, useRef, useState } from "react";
import {
  CanvasBridge,
  type CanvasHandlers,
  type CanvasControl,
} from "./bridge";
import type { Project } from "../shared/model";
import { prepareSnapshot, type RenderedSnapshot, type RuntimeSnapshot } from "./snapshot";
const blank =
  '<!doctype html><html lang="de"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; media-src data: blob:; form-action \'none\'; base-uri \'none\'"></head><body></body></html>';
export function Canvas({
  project,
  selected,
  width: deviceWidth,
  preview,
  fullscreen = false,
  fluid = false,
  handlers,
  onBridge,
  label,
  publication,
}: {
  project: Project;
  selected: string;
  width: number;
  preview: boolean;
  fullscreen?: boolean;
  fluid?: boolean;
  handlers: CanvasHandlers;
  onBridge: (b: CanvasControl | null) => void;
  label: string;
  publication?: { baseUrl: string; token: string } | null;
}) {
  const wrapper = useRef<HTMLDivElement>(null),
    frame = useRef<HTMLIFrameElement>(null),
    runtimeFrame = useRef<HTMLIFrameElement>(null),
    bridge = useRef<CanvasBridge | null>(null),
    latest = useRef(handlers),
    onBridgeRef = useRef(onBridge);
  latest.current = handlers;
  const projectRef = useRef(project);
  projectRef.current = project;
  const publicationRef = useRef(publication);
  publicationRef.current = publication;
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const width = fluid && viewport.width > 0 ? viewport.width : deviceWidth;
  const scripted = preview && !!project.source;
  const hydratedEditor = !preview && !!project.source;
  const [snapshot, setSnapshot] = useState<{ path: string; width: number; rendered: RenderedSnapshot } | null>(null);
  const rendered = snapshot?.path === (project.pagePath || "index.html") && snapshot.width === width ? snapshot.rendered : undefined;
  const runtimeUrl = hydratedEditor && publication ? new URL(project.pagePath || "index.html", publication.baseUrl).href + "?wwb-snapshot=1" : undefined;
  const [previewUrl, setPreviewUrl] = useState<string | undefined>();
  const [previewReady, setPreviewReady] = useState(false);
  const previewLocation = useRef<{ token: string; path: string } | null>(null);
  useEffect(() => {
    if (!scripted) {
      previewLocation.current = null;
      setPreviewUrl(undefined);
      return;
    }
    if (!publication) return;
    const path = project.pagePath || "index.html";
    if (
      previewLocation.current?.token !== publication.token ||
      previewLocation.current.path !== path
    ) {
      previewLocation.current = { token: publication.token, path };
      setPreviewReady(false);
      setPreviewUrl(new URL(path, publication.baseUrl).href);
    }
  }, [scripted, publication, project.pagePath]);
  onBridgeRef.current = onBridge;
  const [ready, setReady] = useState(0),
    [scale, setScale] = useState(1);
  useEffect(() => {
    if (scripted) setPreviewReady(false);
  }, [scripted, width, scale]);
  useEffect(() => {
    const el = wrapper.current!;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setViewport({ width: Math.max(1, Math.floor(width)), height: Math.max(1, Math.floor(height)) });
      setScale(fluid ? 1 : Math.max(0.01, Math.min(1, (width - (fullscreen ? 0 : 4)) / deviceWidth)));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [deviceWidth, fullscreen, fluid]);
  useEffect(() => {
    if (!ready || scripted) return;
    const proxy = new Proxy({} as CanvasHandlers, {
      get: (_t, key) => key === "scroll" ? (ratio: number) => {
        runtimeFrame.current?.contentWindow?.postMessage({ type: "wwb:snapshot-scroll", token: publicationRef.current?.token, top: frame.current?.contentWindow?.scrollY || 0 }, "*");
        latest.current.scroll(ratio);
      } : latest.current[key as keyof CanvasHandlers],
    });
    const b = new CanvasBridge(frame.current!, proxy);
    bridge.current = b;
    onBridgeRef.current(b);
    return () => {
      b.destroy();
      onBridgeRef.current(null);
    };
  }, [ready, scripted]);
  useEffect(() => {
    if (!scripted) bridge.current?.update(project, selected, preview, rendered);
  }, [project, selected, preview, ready, width, scripted, rendered, publication?.token]);
  useEffect(() => {
    if (!hydratedEditor || !publication) return;
    const listener = (event: MessageEvent) => {
      if (event.source !== runtimeFrame.current?.contentWindow || event.data?.token !== publication.token || event.data?.type !== "wwb:snapshot") return;
      const value = event.data.snapshot as RuntimeSnapshot;
      if (!value || value.path !== (projectRef.current.pagePath || "index.html") || typeof value.body !== "string" || value.body.length > 10_000_000 || !value.htmlAttrs || !Array.isArray(value.styles)) return;
      try { setSnapshot({ path: value.path, width, rendered: prepareSnapshot(value, projectRef.current) }); }
      catch { latest.current.notice("Die dynamische Seite konnte nicht vollständig für die Bearbeitung aufgebaut werden."); }
    };
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
  }, [hydratedEditor, publication, width]);
  useEffect(() => {
    if (!scripted || !publication) return;
    const listener = (event: MessageEvent) => {
      if (
        event.source !== frame.current?.contentWindow ||
        event.data?.token !== publication.token
      )
        return;
      const m = event.data;
      if (m.type === "wwb:page" && typeof m.path === "string") {
        setPreviewReady(true);
        previewLocation.current = { token: publication.token, path: m.path };
        latest.current.page(m.path);
      }
      if (
        m.type === "wwb:scroll" &&
        typeof m.ratio === "number" &&
        Number.isFinite(m.ratio)
      )
        latest.current.scroll(m.ratio);
      if (
        m.type === "wwb:nav" &&
        typeof m.id === "string" &&
        typeof m.open === "boolean"
      )
        latest.current.nav(m.id, m.open);
      if (m.type === "wwb:external" && typeof m.url === "string")
        latest.current.link(m.url);
      if (m.type === "wwb:notice" && typeof m.message === "string")
        latest.current.notice(m.message);
    };
    window.addEventListener("message", listener);
    const remote = {
      scrollTo: (ratio: number) =>
        frame.current?.contentWindow?.postMessage(
          { type: "wwb:set-scroll", token: publication.token, ratio },
          "*",
        ),
      setNav: (id: string, open: boolean) =>
        frame.current?.contentWindow?.postMessage(
          { type: "wwb:set-nav", token: publication.token, id, open },
          "*",
        ),
    };
    onBridgeRef.current(remote);
    return () => {
      window.removeEventListener("message", listener);
      onBridgeRef.current(null);
    };
  }, [scripted, publication]);
  const frameHeight = fullscreen ? Math.max(1, viewport.height / scale) : Math.max(520 / scale, 780);
  return (
    <div className="canvas-column">
      <div className="canvas-label">
        <span className="status-dot" />
        {label}
        <span>
          {width} px · {Math.round(scale * 100)} %
        </span>
      </div>
      <div className="canvas-holder" ref={wrapper}>
        <div
          style={{ width: width * scale, height: frameHeight * scale }}
          className="canvas-page"
        >
          <iframe
            key={scripted ? `scripted-${width}-${scale}` : "editor"}
            title={label}
            data-testid={"canvas-" + label.split(" ")[0].toLowerCase()}
            ref={frame}
            sandbox={
              scripted
                ? "allow-scripts allow-same-origin allow-forms allow-modals allow-downloads"
                : "allow-same-origin allow-forms"
            }
            srcDoc={scripted ? undefined : blank}
            src={scripted ? previewUrl : undefined}
            onLoad={() => setReady((v) => v + 1)}
            style={{
              width,
              height: frameHeight,
              transform: scale < 1 ? `scale(${scale})` : undefined,
              transformOrigin: "top left",
              border: 0,
              background: "#fff",
            }}
          />
          {hydratedEditor && runtimeUrl && <iframe
            ref={runtimeFrame}
            title={"Seitenaufbau " + label}
            data-runtime="true"
            aria-hidden="true"
            tabIndex={-1}
            inert
            sandbox="allow-scripts allow-same-origin"
            src={runtimeUrl}
            style={{ position: "absolute", inset: 0, width, height: Math.max(520 / scale, 780), transform: scale < 1 ? `scale(${scale})` : undefined, transformOrigin: "top left", opacity: 0, pointerEvents: "none", border: 0, zIndex: -1 }}
          />}
          {hydratedEditor && !rendered && <div className="preview-loading">Seite wird aufgebaut …</div>}
          {scripted && !previewReady && (
            <div className="preview-loading">Seite wird geladen …</div>
          )}
        </div>
      </div>
    </div>
  );
}

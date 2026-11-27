import { css, htmlNode } from "../serialization/render";
import { canPlace, find, containers, attrAllowed, type Project } from "../shared/model";
import { createComponent } from "../components/catalog";
import { canEditText, type TextContent } from "../shared/text";
import { readTextContent } from "./text";
import type { RenderedSnapshot } from "./snapshot";
import { acceptsMedia } from "../editor/media";
import type { RuntimeImageRef } from "../serialization/runtime-images";

/** Keep live editor elements and scroll positions stable during runtime updates. */
function morphRendered(current: Element, next: Element): void {
  for (const attr of [...current.attributes])
    if (!next.hasAttribute(attr.name)) current.removeAttribute(attr.name);
  for (const attr of [...next.attributes])
    if (current.getAttribute(attr.name) !== attr.value) current.setAttribute(attr.name, attr.value);
  const children = [...next.childNodes];
  children.forEach((child, index) => {
    const existing = current.childNodes[index];
    if (!existing) { current.appendChild(child.cloneNode(true)); return; }
    if (existing.nodeType !== child.nodeType || (existing.nodeType === 1 && ((existing as Element).tagName !== (child as Element).tagName || (existing as Element).getAttribute("data-node-id") !== (child as Element).getAttribute("data-node-id")))) {
      current.replaceChild(child.cloneNode(true), existing);
    } else if (existing.nodeType === 1) morphRendered(existing as Element, child as Element);
    else if (existing.nodeValue !== child.nodeValue) existing.nodeValue = child.nodeValue;
  });
  while (current.childNodes.length > children.length) current.lastChild!.remove();
}
export type DropMode = "inside" | "before" | "after";
export interface DragPayload {
  type: "component" | "node" | "asset";
  key: string;
}
export interface CanvasControl {
  scrollTo: (ratio: number) => void;
  setNav: (id: string, open: boolean) => void;
}
export interface CanvasHandlers {
  page: (path: string) => void;
  select: (id: string) => void;
  crop: (id: string) => void;
  runtimeImage: (image: RuntimeImageRef, crop: boolean) => void;
  content: () => void;
  timeline?: (id: string) => void;
  gallery?: (id: string) => void;
  text: (id: string, content: TextContent) => void;
  drop: (payload: DragPayload, target: string, mode: DropMode, image?: RuntimeImageRef) => void;
  drag: (payload: DragPayload | null) => void;
  getDrag: () => DragPayload | null;
  computed: (values: Record<string, string>) => void;
  scroll: (ratio: number) => void;
  nav: (id: string, open: boolean) => void;
  link: (url: string) => void;
  notice: (message: string) => void;
  shortcut: (key: string, ctrl: boolean, shift: boolean) => void;
}
export class CanvasBridge {
  private doc: Document;
  private project?: Project;
  private selected = "";
  private preview = false;
  private markup = "";
  private editing: HTMLElement | null = null;
  private cancelEdit: (() => void) | null = null;
  private lastProgramScroll = 0;
  private selection: HTMLDivElement;
  private hover: HTMLDivElement;
  private indicator: HTMLDivElement;
  private style: HTMLStyleElement;
  private disposers: (() => void)[] = [];
  private internalDrag: {
    id: string;
    x: number;
    y: number;
    pointer: number;
    source: HTMLElement;
    active: boolean;
  } | null = null;
  constructor(
    private frame: HTMLIFrameElement,
    private handlers: CanvasHandlers,
  ) {
    this.doc = frame.contentDocument!;
    this.style = this.doc.createElement("style");
    this.doc.head.appendChild(this.style);
    const overlay = (color: string) => {
      const el = this.doc.createElement("div");
      el.setAttribute("aria-hidden", "true");
      Object.assign(el.style, {
        position: "fixed",
        pointerEvents: "none",
        border: "2px solid " + color,
        zIndex: "2147483647",
        display: "none",
        borderRadius: "2px",
      });
      this.doc.documentElement.appendChild(el);
      return el;
    };
    this.selection = overlay("#816fb6");
    this.hover = overlay("#816fb6b3");
    this.hover.style.borderStyle = "dashed";
    this.indicator = overlay("#b75b5b");
    const listen = (
      name: string,
      fn: EventListener,
      options?: AddEventListenerOptions,
    ) => {
      this.doc.addEventListener(name, fn, options);
      this.disposers.push(() =>
        this.doc.removeEventListener(name, fn, options),
      );
    };
    listen("click", this.click as EventListener);
    listen("dblclick", this.doubleClick as EventListener);
    listen("pointermove", this.pointer as EventListener);
    listen("pointerdown", this.pointerDown as EventListener);
    listen("pointerup", this.pointerUp as EventListener);
    listen("pointercancel", () => {
      this.internalDrag = null;
      this.finishDrag();
    });
    listen("dragstart", this.dragStart as EventListener);
    listen("dragover", this.dragOver as EventListener);
    listen("drop", this.drop as EventListener);
    listen("dragend", () => this.finishDrag());
    listen("dragleave", (e) => {
      if (!(e as DragEvent).relatedTarget)
        this.indicator.style.display = "none";
    });
    listen("submit", (e) => {
      e.preventDefault();
      this.handlers.notice(
        "Formular geprüft. Ein tatsächlicher Versand benötigt einen konfigurierten Server-Endpunkt.",
      );
    });
    listen("keydown", ((e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (this.editing) {
          e.preventDefault();
          e.stopPropagation();
          this.cancelEdit?.();
          return;
        }
        this.doc.querySelectorAll(".ww-navtoggle").forEach((b) => {
          const id = b
            .closest("[data-node-id].ww-navbar")
            ?.getAttribute("data-node-id");
          if (id) this.setNav(id, false);
        });
      }
      const input = (e.target as HTMLElement)?.closest?.(
        'input,textarea,select,[contenteditable="true"]',
      );
      const ctrl = e.ctrlKey || e.metaKey;
      if (
        (ctrl && e.key.toLowerCase() === "s") ||
        (!input &&
          ((ctrl && ["z", "y", "d", "n", "o"].includes(e.key.toLowerCase())) ||
            e.key === "Delete" ||
            e.key === "Escape"))
      ) {
        e.preventDefault();
        this.handlers.shortcut(e.key, ctrl, e.shiftKey);
      }
    }) as EventListener);
    const scroll = () => {
      this.outlines();
      if (Date.now() - this.lastProgramScroll > 150) {
        const win = this.frame.contentWindow!;
        const max = this.doc.documentElement.scrollHeight - win.innerHeight;
        this.handlers.scroll(max > 0 ? win.scrollY / max : 0);
      }
    };
    this.frame.contentWindow!.addEventListener("scroll", scroll, {
      passive: true,
    });
    this.disposers.push(() =>
      this.frame.contentWindow?.removeEventListener("scroll", scroll),
    );
  }
  destroy() {
    this.cancelEdit?.();
    this.disposers.forEach((fn) => fn());
  }
  update(project: Project, selected: string, preview: boolean, rendered?: RenderedSnapshot) {
    this.project = project;
    this.selected = selected;
    this.preview = preview;
    const html = rendered?.body || htmlNode(project.root, project, true);
    if (html !== this.markup && !this.editing) {
      const y = this.frame.contentWindow!.scrollY;
      const open = [...this.doc.querySelectorAll(".ww-navbar")]
        .filter((n) => n.querySelector('[aria-expanded="true"]'))
        .map((n) => n.getAttribute("data-node-id")!);
      if (rendered) {
        const next = new DOMParser().parseFromString(html, "text/html").body;
        morphRendered(this.doc.body, next);
      } else this.doc.body.outerHTML = html;
      this.markup = html;
      open.forEach((id) => this.setNav(id, true));
      this.frame.contentWindow!.scrollTo({ top: y, behavior: "instant" });
    }
    this.style.textContent =
      (rendered ? rendered.css + "\n" + css(project, false, true) : css(project)) +
      "\n" +
      (!preview
        ? '[data-node-id] { user-select: none; } [data-node-id]:is(div,section,main,article,aside,nav,header,footer,form,p,h1,h2,h3,h4,h5,h6):empty { min-height: 32px; } [contenteditable="true"] { outline: 2px solid #b75b5b; cursor: text; user-select: text; }'
        : "");
    // Preserve html-level theme classes and data attributes without executing
    // head scripts or redirects in the editing surface.
    for (const attr of [...this.doc.documentElement.attributes])
      this.doc.documentElement.removeAttribute(attr.name);
    for (const [key, value] of Object.entries(rendered?.htmlAttrs || project.source?.htmlAttrs || {}))
      if (attrAllowed(key)) this.doc.documentElement.setAttribute(key, value);
    this.doc.documentElement.lang = project.language;
    this.doc.querySelectorAll<HTMLElement>("[data-node-id]").forEach((n) => {
      n.draggable = false;
    });
    this.hover.style.display = "none";
    this.outlines();
    this.reportComputed();
  }
  private element(id: string): HTMLElement | null {
    return this.doc.querySelector<HTMLElement>(`[data-node-id="${id}"]`);
  }
  private target(event: Pick<Event, "target"> & { clientX?: number; clientY?: number }): HTMLElement | null {
    let element = event.target as HTMLElement | null;
    if (event.clientX !== undefined && event.clientY !== undefined) {
      const image = this.doc.elementFromPoint(event.clientX, event.clientY)?.closest("img");
      if (image) element = image;
    }
    return element?.nodeType === 1 ? element.closest("[data-node-id]") : null;
  }
  private runtimeImage(event: Pick<Event, "target"> & { clientX?: number; clientY?: number }): RuntimeImageRef | null {
    if (!this.project) return null;
    const image = (event.target as HTMLElement | null)?.closest?.("img") ||
      (event.clientX !== undefined && event.clientY !== undefined ? this.doc.elementFromPoint(event.clientX, event.clientY)?.closest("img") : null);
    if (!image || (image.dataset.nodeId && find(this.project.root, image.dataset.nodeId)?.tag === "img")) return null;
    const anchor = image.parentElement?.closest<HTMLElement>("[data-node-id]");
    const source = image.getAttribute("data-wwb-original-src");
    if (!anchor || !source || !find(this.project.root, anchor.dataset.nodeId!)) return null;
    const candidates = [...anchor.querySelectorAll("img")].filter((el) => el.getAttribute("data-wwb-original-src") === source);
    return { anchor: anchor.dataset.nodeId!, source, occurrence: candidates.indexOf(image), alt: image.alt, preview: image.getAttribute("src") || "", page: this.project.pagePath || "index.html" };
  }
  private box(overlay: HTMLElement, element: HTMLElement | null) {
    if (!element) {
      overlay.style.display = "none";
      return;
    }
    const r = element.getBoundingClientRect();
    Object.assign(overlay.style, {
      display: "block",
      top: r.top + "px",
      left: r.left + "px",
      width: r.width + "px",
      height: r.height + "px",
    });
  }
  private outlines() {
    if (this.preview || this.editing) {
      this.selection.style.display = "none";
      return;
    }
    this.box(this.selection, this.element(this.selected));
  }
  private reportComputed() {
    const el = this.element(this.selected);
    if (!el) { this.handlers.computed({}); return; }
    const styles = this.frame.contentWindow!.getComputedStyle(el);
    const values: Record<string, string> = {};
    if (el.hasAttribute("data-wwb-generated")) values["wwb-generated"] = this.selected;
    for (let i = 0; i < styles.length; i++) {
      const k = styles[i];
      values[k] = styles.getPropertyValue(k);
    }
    this.handlers.computed(values);
  }
  private click = (e: MouseEvent) => {
    const image = !this.preview && !this.editing ? this.runtimeImage(e) : null;
    if (image) {
      e.preventDefault(); e.stopPropagation();
      this.handlers.select(image.anchor); this.handlers.runtimeImage(image, false);
      return;
    }
    const el = this.target(e);
    if (!el) return;
    if (!this.preview) {
      if (!this.editing) {
        e.preventDefault();
        e.stopPropagation();
        this.handlers.select(el.dataset.nodeId!);
      }
      return;
    }
    const toggle = (e.target as HTMLElement).closest(".ww-navtoggle");
    if (toggle) {
      e.preventDefault();
      const nav = toggle.closest<HTMLElement>(".ww-navbar");
      if (nav) {
        const open = toggle.getAttribute("aria-expanded") !== "true";
        this.setNav(nav.dataset.nodeId!, open);
        this.handlers.nav(nav.dataset.nodeId!, open);
      }
      return;
    }
    const link = (e.target as HTMLElement).closest<HTMLAnchorElement>("a");
    if (link) {
      e.preventDefault();
      const href = link.getAttribute("href") || "";
      if (href.startsWith("#")) {
        const target =
          href === "#" ? this.doc.body : this.doc.getElementById(href.slice(1));
        target?.scrollIntoView({ behavior: "smooth" });
      } else if (/^https?:\/\//i.test(href)) this.handlers.link(href);
      else
        this.handlers.notice(
          "Dieser Link benötigt eine weitere Seite oder einen externen Empfänger.",
        );
    }
  };
  private doubleClick = (e: MouseEvent) => {
    if (this.preview || !this.project || this.editing) return;
    const image = this.runtimeImage(e);
    if (image) {
      e.preventDefault(); this.internalDrag = null;
      this.handlers.select(image.anchor); this.handlers.runtimeImage(image, true);
      return;
    }
    const el = this.target(e);
    if (!el) return;
    const n = find(this.project.root, el.dataset.nodeId!);
    if (el.closest("[data-timeline]") && this.handlers.timeline) {
      e.preventDefault(); this.internalDrag = null;
      this.handlers.timeline(el.dataset.nodeId!);
      return;
    }
    if (el.closest(".album")?.querySelector("[data-gallery], .album-grid") && this.handlers.gallery) {
      e.preventDefault(); this.internalDrag = null;
      this.handlers.gallery(el.dataset.nodeId!);
      return;
    }
    if (el.hasAttribute("data-wwb-generated")) {
      e.preventDefault();
      this.handlers.content();
      return;
    }
    if (n?.tag === "img") {
      e.preventDefault();
      this.internalDrag = null;
      this.handlers.select(n.id);
      this.handlers.crop(n.id);
      return;
    }
    if (!n || !canEditText(n)) return;
    e.preventDefault();
    const originalHtml = el.innerHTML;
    let cancelled = false;
    this.editing = el;
    this.internalDrag = null;
    this.cancelEdit = () => {
      cancelled = true;
      el.innerHTML = originalHtml;
      el.blur();
    };
    el.contentEditable = "true";
    el.draggable = false;
    el.focus();
    this.outlines();
    const paste = (event: ClipboardEvent) => {
      event.preventDefault();
      const text = event.clipboardData?.getData("text/plain") || "";
      this.doc.execCommand("insertText", false, text);
    };
    const beforeInput = (event: InputEvent) => {
      if (event.inputType === "insertParagraph") {
        event.preventDefault();
        this.doc.execCommand("insertLineBreak");
      }
    };
    el.addEventListener("paste", paste);
    el.addEventListener("beforeinput", beforeInput);
    el.addEventListener(
      "blur",
      () => {
        el.removeEventListener("paste", paste);
        el.removeEventListener("beforeinput", beforeInput);
        el.removeAttribute("contenteditable");
        this.editing = null;
        this.cancelEdit = null;
        if (!cancelled && el.innerHTML !== originalHtml) {
          this.markup = "";
          this.handlers.text(n.id, readTextContent(el, n));
        }
        this.outlines();
      },
      { once: true },
    );
  };
  private pointer = (e: PointerEvent) => {
    if (this.preview || this.editing) return;
    const drag = this.internalDrag;
    if (drag && e.buttons === 1) {
      if (
        !drag.active &&
        Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6
      ) {
        drag.active = true;
        this.handlers.drag({ type: "node", key: drag.id });
      }
      if (drag.active) {
        e.preventDefault();
        this.hover.style.display = "none";
        this.showIndicator(
          this.location({
            target: this.doc.elementFromPoint(e.clientX, e.clientY),
            clientY: e.clientY,
          }),
        );
        return;
      }
    }
    this.box(this.hover, this.target(e));
  };
  private pointerDown = (e: PointerEvent) => {
    if (this.preview || this.editing || e.button !== 0) return;
    const image = this.runtimeImage(e);
    if (image) {
      e.preventDefault(); this.handlers.select(image.anchor); this.handlers.runtimeImage(image, false);
      return;
    }
    const el = this.target(e);
    if (
      !el ||
      el === this.doc.body ||
      (e.target as HTMLElement).closest(
        'input,textarea,select,[contenteditable="true"]',
      )
    )
      return;
    e.preventDefault();
    this.frame.contentWindow!.getSelection()?.removeAllRanges();
    this.handlers.select(el.dataset.nodeId!);
    this.internalDrag = {
      id: el.dataset.nodeId!,
      x: e.clientX,
      y: e.clientY,
      pointer: e.pointerId,
      source: el,
      active: false,
    };
    el.setPointerCapture(e.pointerId);
  };
  private pointerUp = (e: PointerEvent) => {
    const drag = this.internalDrag;
    if (!drag) return;
    this.internalDrag = null;
    if (drag.source.hasPointerCapture(drag.pointer))
      drag.source.releasePointerCapture(drag.pointer);
    if (drag.active) {
      e.preventDefault();
      const point = this.location({
        target: this.doc.elementFromPoint(e.clientX, e.clientY),
        clientY: e.clientY,
      });
      if (point)
        this.handlers.drop(
          { type: "node", key: drag.id },
          point.target.dataset.nodeId!,
          point.mode,
        );
      this.finishDrag();
    }
  };
  private dragStart = (e: DragEvent) => {
    if (!this.preview) e.preventDefault();
  };
  private location(e: {
    target: EventTarget | null;
    clientY: number;
  }): { target: HTMLElement; mode: DropMode; runtimeImage?: RuntimeImageRef } | null {
    const runtimeImage = this.runtimeImage(e);
    const dragged = this.handlers.getDrag();
    if (runtimeImage && dragged?.type === "asset" && this.project?.assets.some((a) => a.id === dragged.key && a.mime.startsWith("image/")))
      return { target: (e.target as HTMLElement).closest("img")!, mode: "inside", runtimeImage };
    const el = this.target(e);
    if (!el || !this.project) return null;
    const n = find(this.project.root, el.dataset.nodeId!);
    if (!n) return null;
    const payload = this.handlers.getDrag();
    if (!payload) return null;
    if (payload.type === "asset") {
      const asset = this.project.assets.find((a) => a.id === payload.key);
      // An image drop replaces the image beneath the pointer regardless of
      // the current selection, palette action, or position within the image.
      if (!asset || !acceptsMedia(this.project, n.id, asset.mime) || el.hasAttribute("data-wwb-generated")) return null;
      return { target: el, mode: "inside" };
    }
    const r = el.getBoundingClientRect(),
      fraction = r.height ? (e.clientY - r.top) / r.height : 0.5;
    const mode: DropMode =
      el === this.doc.body
        ? "inside"
        : fraction < 0.24
          ? "before"
          : fraction > 0.76
            ? "after"
            : containers.has(n.tag)
              ? "inside"
              : fraction < 0.5
                ? "before"
                : "after";
    let child;
    try {
      child =
        payload.type === "node"
          ? find(this.project.root, payload.key)
          : createComponent(payload.key);
    } catch {
      return null;
    }
    if (!child || !canPlace(this.project.root, child, n.id, mode)) return null;
    return { target: el, mode };
  }
  private dragOver = (e: DragEvent) => {
    if (this.preview) return;
    e.preventDefault();
    const point = this.location(e);
    if (!point) {
      this.indicator.style.display = "none";
      return;
    }
    if (e.dataTransfer)
      e.dataTransfer.dropEffect =
        this.handlers.getDrag()?.type === "node" ? "move" : "copy";
    this.showIndicator(point);
  };
  private showIndicator(point: { target: HTMLElement; mode: DropMode } | null) {
    if (!point) {
      this.indicator.style.display = "none";
      return;
    }
    const r = point.target.getBoundingClientRect();
    const replacing = this.handlers.getDrag()?.type === "asset";
    this.indicator.textContent = replacing ? "Zum Ersetzen loslassen" : "";
    Object.assign(this.indicator.style, {
      display: "block",
      left: r.left + "px",
      width: r.width + "px",
      top: (point.mode === "after" ? r.bottom : r.top) + "px",
      height: (point.mode === "inside" ? r.height : 3) + "px",
      background: point.mode === "inside" ? "#b75b5b1c" : "#b75b5b",
      color: "#000000",
      font: "600 14px Segoe UI, sans-serif",
      padding: replacing ? "8px" : "0",
      boxSizing: "border-box",
    });
  }
  private drop = (e: DragEvent) => {
    if (this.preview) return;
    e.preventDefault();
    const point = this.location(e);
    let payload = this.handlers.getDrag();
    try {
      const raw = e.dataTransfer?.getData("application/x-wwb");
      if (raw) payload = JSON.parse(raw) as DragPayload;
    } catch {
      payload = null;
    }
    if (
      point &&
      payload &&
      ["node", "component", "asset"].includes(payload.type) &&
      typeof payload.key === "string"
    )
      this.handlers.drop(payload, point.runtimeImage?.anchor || point.target.dataset.nodeId!, point.mode, point.runtimeImage);
    this.finishDrag();
  };
  private finishDrag() {
    this.indicator.style.display = "none";
    this.handlers.drag(null);
  }
  scrollTo(ratio: number) {
    this.lastProgramScroll = Date.now();
    this.frame.contentWindow!.scrollTo({
      top:
        ratio *
        (this.doc.documentElement.scrollHeight -
          this.frame.contentWindow!.innerHeight),
      behavior: "instant",
    });
  }
  setNav(id: string, open: boolean) {
    const nav = this.element(id);
    nav
      ?.querySelector(".ww-navtoggle")
      ?.setAttribute("aria-expanded", String(open));
    nav
      ?.querySelector(".ww-navtoggle")
      ?.setAttribute("aria-label", open ? "Menü schließen" : "Menü öffnen");
    nav?.querySelector(".ww-navlinks")?.classList.toggle("is-open", open);
  }
}

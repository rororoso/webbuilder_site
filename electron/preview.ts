import { protocol } from "electron";
import { randomUUID } from "node:crypto";
import { assetFiles, assetPath, validateProject, type Project } from "../src/shared/model";
import { exportFiles } from "../src/serialization/render";
import { runtimeSnapshotScript } from "../src/canvas/snapshot";
import { parse, serialize } from "parse5";
type Entry = { data: Buffer; mime: string };
const sessions = new Map<string, Map<string, Entry>>();
export function preparePreviewProtocol() {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: "wwb-site",
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
      },
    },
  ]);
}
export function installPreviewProtocol() {
  protocol.handle("wwb-site", (request) => {
    const url = new URL(request.url);
    let path: string;
    try {
      path =
        decodeURIComponent(url.pathname).replace(/^\//, "") || "index.html";
    } catch {
      return new Response("UngÃ¼ltiger Pfad", { status: 400 });
    }
    const resource = sessions.get(url.hostname)?.get(path);
    if (!resource)
      return new Response("Ressource nicht gefunden", { status: 404 });
    let data = resource.data;
    if (url.searchParams.has("wwb-snapshot") && resource.mime.startsWith("text/html")) {
      const document = parse(data.toString("utf8"));
      const html = document.childNodes.find((n) => n.nodeName === "html");
      if (html && "childNodes" in html) {
        const head = html.childNodes.find((n) => n.nodeName === "head");
        if (head && "childNodes" in head)
          head.childNodes = head.childNodes.filter((n) => !("tagName" in n && n.tagName === "meta" && n.attrs.some((a) => a.name === "http-equiv" && a.value.toLowerCase() === "refresh")));
      }
      data = Buffer.from(serialize(document));
    }
    const bytes = new Uint8Array(data.length);
    bytes.set(data);
    return new Response(bytes.buffer, {
      headers: {
        "Content-Type": resource.mime,
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "no-store",
        "Content-Security-Policy":
          "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'none'; object-src 'none'; frame-src https:; form-action 'none'; base-uri 'self'",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}
export function publishPreview(input: unknown): {
  baseUrl: string;
  token: string;
} {
  const p: Project = validateProject(input),
    token = randomUUID().replaceAll("-", ""),
    resources = new Map<string, Entry>();
  for (const a of assetFiles(p.assets))
    resources.set(assetPath(a), {
      data: Buffer.from(a.data, "base64"),
      mime: a.mime,
    });
  const bridgePath = "__wwb-preview-" + token + ".js";
  for (const [path, value] of Object.entries(exportFiles(p, true))) {
    let text = value;
    if (/\.html?$/i.test(path)) {
      const injection =
          '<script src="wwb-site://' + token + "/" + bridgePath + '"></script>',
        index = text.toLowerCase().lastIndexOf("</body>");
      text =
        index < 0
          ? text + injection
          : text.slice(0, index) + injection + text.slice(index);
    }
    resources.set(path, {
      data: Buffer.from(text),
      mime: /\.html?$/i.test(path)
        ? "text/html; charset=utf-8"
        : /\.css$/i.test(path)
          ? "text/css; charset=utf-8"
          : "text/javascript; charset=utf-8",
    });
  }
  resources.set(bridgePath, {
    data: Buffer.from("if(new URLSearchParams(location.search).has('wwb-snapshot')){" + runtimeSnapshotScript(token) + "}else{" + previewBridge(token) + "}"),
    mime: "text/javascript; charset=utf-8",
  });
  sessions.set(token, resources);
  while (sessions.size > 4) sessions.delete(sessions.keys().next().value!);
  return { baseUrl: "wwb-site://" + token + "/", token };
}
function previewBridge(token: string): string {
  return `(()=>{'use strict';const token=${JSON.stringify(token)};let muteScroll=0,muteNav=0,queued=false;const send=(type,values={})=>parent.postMessage({type,token,...values},'*');const announce=()=>send('wwb:page',{path:decodeURIComponent(location.pathname).replace(/^\\//,'')});window.addEventListener('load',()=>document.fonts.ready.then(announce));document.addEventListener('click',e=>{const a=e.target.closest('a[href]');if(a){const url=new URL(a.getAttribute('href'),location.href);if(/^(https?:|mailto:)$/.test(url.protocol)){e.preventDefault();send('wwb:external',{url:url.href});}else if(url.protocol==='wwb-site:'&&url.host===location.host){a.removeAttribute('target');}}const b=e.target.closest('button[aria-expanded][aria-controls]');if(b)requestAnimationFrame(()=>{if(Date.now()>muteNav)send('wwb:nav',{id:b.id||b.getAttribute('aria-controls'),open:b.getAttribute('aria-expanded')==='true'});});});document.addEventListener('submit',e=>{e.preventDefault();send('wwb:notice',{message:'Vorschau: Formular geprüft, ohne tatsÃ¤chlichen Versand.'});});window.addEventListener('scroll',()=>{if(queued||Date.now()<muteScroll)return;queued=true;requestAnimationFrame(()=>{queued=false;const max=document.documentElement.scrollHeight-innerHeight;send('wwb:scroll',{ratio:max>0?scrollY/max:0});});},{passive:true});window.addEventListener('message',e=>{const m=e.data;if(e.source!==parent||!m||m.token!==token)return;if(m.type==='wwb:set-scroll'&&Number.isFinite(m.ratio)){muteScroll=Date.now()+200;scrollTo({top:Math.max(0,Math.min(1,m.ratio))*(document.documentElement.scrollHeight-innerHeight),behavior:'instant'});}if(m.type==='wwb:set-nav'){const b=[...document.querySelectorAll('button[aria-expanded][aria-controls]')].find(b=>(b.id||b.getAttribute('aria-controls'))===m.id);if(b&&(b.getAttribute('aria-expanded')==='true')!==m.open){muteNav=Date.now()+200;b.click();}}});})();`;
}


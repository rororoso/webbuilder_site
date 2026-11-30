import { assetFiles, assetPath, find, pageList, parentOf, type Project } from "../shared/model";
import { importHtml } from "./import";

export const decodeResource = (data: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)));

export function encodeResource(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

/** Refresh editor CSS while retaining every node ID, override and page edit. */
export async function refreshResourceStyles(project: Project): Promise<void> {
  const resources = new Map(assetFiles(project.assets).map((a) => [assetPath(a), a]));
  for (const page of pageList(project)) {
    if (!page.source) continue;
    const result = await importHtml(
      "<!doctype html><html><head>" + page.source.head + "</head><body></body></html>",
      {
        text: async (path) => {
          const asset = resources.get(path);
          if (!asset) throw new Error("Datei fehlt: " + path);
          return decodeResource(asset.data);
        },
        asset: async (path) => {
          const asset = resources.get(path);
          if (!asset) throw new Error("Datei fehlt: " + path);
          return asset;
        },
      },
      page.path,
    );
    page.source.css = result.project.source!.css;
  }
}

/** A replacement must also supersede picture and density/width candidates. */
export function replaceMediaSource(project: Project, id: string, source: string): void {
  const node = find(project.root, id);
  if (!node) return;
  if (node.kind === "runtime-image") node.attrs["data-wwb-image-replaced"] = "true";
  if (node.tag === "source" && parentOf(project.root, id)?.tag === "picture") {
    node.attrs.srcset = source;
    const asset = project.assets.find((a) => source === "asset:" + a.id);
    if (asset) node.attrs.type = asset.mime;
  } else node.attrs.src = source;
  if (node.tag === "img") {
    delete node.attrs.srcset;
    delete node.attrs.sizes;
    const parent = parentOf(project.root, id);
    if (parent?.tag === "picture")
      parent.children = parent.children.filter((n) => n.tag !== "source");
  }
}

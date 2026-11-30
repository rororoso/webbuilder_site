import { assetFiles, type Asset } from "../shared/model";

export interface MediaGroup {
  asset: Asset;
  variants: Asset[];
}

const raster = /\.(jpe?g|png|webp|avif)$/i;
const formatOrder: Record<string, number> = { "image/jpeg": 0, "image/png": 1, "image/webp": 2, "image/avif": 3 };

/** Group imported image variants for display only. Asset paths and page sources stay intact. */
export function mediaLibrary(assets: Asset[], query = ""): MediaGroup[] {
  const media = assets.filter((a) => /^(image|video)\//.test(a.mime));
  // Unbundled uploads have no site path; generated photo bundles use unique folders.
  const stem = (a: Asset) => a.path && a.mime.startsWith("image/") && raster.test(a.path)
    ? a.path.replace(raster, "") : undefined;
  const stems = new Set(media.map(stem).filter((s) => s !== undefined));
  const groups = new Map<string, MediaGroup>();
  const isSized = new Set<string>();
  for (const asset of media) {
    const original = stem(asset);
    let family = original;
    if (original) {
      // Keep numbered event photos (e.g. photo-1) separate. Only recognise a
      // width/dimensions suffix when an unsized sibling exists in the same folder.
      const base = original.replace(/[-_]\d{3,5}(?:x\d{2,5})?$/i, "");
      if (base !== original && stems.has(base)) {
        family = base;
        isSized.add(asset.id);
      }
    }
    const key = family === undefined ? "asset:" + asset.id : "path:" + family;
    const group = groups.get(key);
    if (!group) groups.set(key, { asset, variants: [asset] });
    else {
      group.variants.push(asset);
      const rank = (a: Asset) => (isSized.has(a.id) ? 10 : 0) + (formatOrder[a.mime] ?? 4);
      if (rank(asset) < rank(group.asset)) group.asset = asset;
    }
  }
  const term = query.trim().toLocaleLowerCase();
  return [...groups.values()].filter((group) => !term || assetFiles(group.variants).some((a) =>
    a.name.toLocaleLowerCase().includes(term) || a.path?.toLocaleLowerCase().includes(term)));
}

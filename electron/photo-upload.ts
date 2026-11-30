import sharp from "sharp";
import { readAsset } from "./files";
import type { Asset, AssetFile } from "../src/shared/model";

// libvips may expose APNG as a single frame; recognise its animation control chunk.
function animatedPng(input: Buffer): boolean {
  for (let offset = 8; offset + 12 <= input.length;) {
    const length = input.readUInt32BE(offset);
    if (length > input.length - offset - 12) return false;
    if (length === 8 && input.toString("ascii", offset + 4, offset + 8) === "acTL" && input.readUInt32BE(offset + 8) > 1) return true;
    offset += length + 12;
  }
  return false;
}

/** Native encoders run asynchronously; encode sequentially to bound batch memory. */
export async function preparePhotoUpload(file: string): Promise<Asset> {
  const original = await readAsset(file);
  if (!/^image\/(jpeg|png|webp|avif)$/.test(original.mime)) return original;
  try {
    const input = Buffer.from(original.data, "base64");
    if (original.mime === "image/png" && animatedPng(input)) return original;
    const image = sharp(input, { limitInputPixels: 100_000_000 });
    const metadata = await image.metadata();
    if ((metadata.pages || 1) > 1) return original;
    const stem = original.name.replace(/\.[^.]+$/, "").normalize("NFKD").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80) || "foto";
    const files: AssetFile[] = [];
    for (const width of [1600, 800]) {
      for (const format of ["jpeg", "webp", "avif"] as const) {
        let pipeline = image.clone().autoOrient().resize({ width, withoutEnlargement: true });
        if (format === "jpeg") pipeline = pipeline.flatten({ background: "#ffffff" }).jpeg({ quality: 85, mozjpeg: true });
        else if (format === "webp") pipeline = pipeline.webp({ quality: 82, effort: 4 });
        else pipeline = pipeline.avif({ quality: 55, effort: 3 });
        const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
        const ext = format === "jpeg" ? "jpg" : format;
        const name = stem + (width === 800 ? "-800" : "") + "." + ext;
        files.push({ id: files.length ? original.id + "_" + width + "_" + ext : original.id,
          name, path: "assets/photos/" + original.id + "/" + name, mime: "image/" + format,
          data: data.toString("base64"), width: info.width, height: info.height });
      }
    }
    return { ...files[0], name: original.name, variants: files.slice(1) };
  } catch (error) {
    throw new Error(`Foto „${original.name}“ konnte nicht verarbeitet werden: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

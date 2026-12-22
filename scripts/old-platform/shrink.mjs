// Old photos were stored as they came off the phone, up to 2 MB each. This
// gives them the size and quality the app uses for its own uploads
// (lib/images.ts: 800px, WebP, white behind anything transparent).
// Needs once: npm install --prefix scripts/old-platform

const MAX_EDGE = 800;
const QUALITY = 82;

export async function shrinkPhoto(bytes) {
  let sharp;
  try {
    sharp = (await import("sharp")).default;
  } catch {
    throw new Error("The photo tool is not installed. Run: npm install --prefix scripts/old-platform");
  }
  // rotate() with no angle turns the photo the way the camera meant.
  const small = await sharp(bytes).rotate()
    .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#FFFFFF" }).webp({ quality: QUALITY }).toBuffer();
  return small.length < bytes.length ? small : bytes;
}

const MAX_DIMENSION = 2000;
const COMPRESS_THRESHOLD_BYTES = 1_200_000; // ~1.2MB (stays well under Vercel's 4.5MB limit)
const JPEG_QUALITY = 0.84;

/**
 * Safely parses a fetch Response as JSON. Falls back to a clear error message
 * when the host returns non-JSON text (for example Vercel's HTTP 413
 * "Request Entity Too Large" response).
 */
export async function parseResponseJson(res) {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    if (res.status === 413 || /request entity too large/i.test(text)) {
      return {
        error: "File is too large for upload (max ~4MB per request). Please choose a smaller file.",
      };
    }
    return { error: text.slice(0, 180) || `Request failed (${res.status}).` };
  }
}

/**
 * Resizes/compresses large raster images (JPEG/PNG/WEBP) client-side so
 * uploads stay well below Vercel's 4.5MB serverless request body cap and load
 * quickly for visitors. Skips PDFs and GIFs.
 */
export async function optimizeImageForUpload(file) {
  if (!file || !file.type?.startsWith("image/") || file.type === "image/gif") {
    return file;
  }

  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file;
  }

  const needsResize = bitmap.width > MAX_DIMENSION || bitmap.height > MAX_DIMENSION;
  const needsCompress = file.size > COMPRESS_THRESHOLD_BYTES;
  if (!needsResize && !needsCompress) {
    bitmap.close?.();
    return file;
  }

  const scale = needsResize ? MAX_DIMENSION / Math.max(bitmap.width, bitmap.height) : 1;
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close?.();
    return file;
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();

  const blob = await new Promise((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY)
  );
  if (!blob || blob.size >= file.size) {
    return file;
  }

  const baseName = (file.name || "photo").replace(/\.[^.]+$/, "");
  return new File([blob], `${baseName}.jpg`, {
    type: "image/jpeg",
    lastModified: Date.now(),
  });
}

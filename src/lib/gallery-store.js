import {
  extractR2Key,
  getR2PublicUrl,
  r2DeleteObject,
  r2GetJson,
  r2PutFile,
  r2PutJson,
} from "@/lib/r2";

const INDEX_PATH = "gallery/index.json";
const CACHE_TTL_MS = 60_000;

let indexCache = null;

export const GALLERY_CATEGORIES = [
  { key: "school", label: "School" },
  { key: "program", label: "Program" },
  { key: "achievement", label: "Achievement" },
  { key: "student-voice", label: "The Student's Voice" },
];

export function isValidCategory(key) {
  return GALLERY_CATEGORIES.some((c) => c.key === key);
}

function hydrateImage(image) {
  const publicUrl = image.fileKey ? getR2PublicUrl(image.fileKey) : null;
  if (publicUrl) {
    return { ...image, fileUrl: publicUrl };
  }
  return image;
}

function sortImages(data) {
  if (!Array.isArray(data)) return [];
  return data
    .map(hydrateImage)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function safeExt(file) {
  const raw = (file.name || "").split(".").pop() || "jpg";
  return raw.replace(/[^a-z0-9]/gi, "").toLowerCase() || "jpg";
}

async function readIndexRaw() {
  const data = await r2GetJson(INDEX_PATH);
  return Array.isArray(data) ? data : [];
}

export async function listGalleryImages() {
  const now = Date.now();
  if (indexCache && now - indexCache.fetchedAt < CACHE_TTL_MS) {
    return indexCache.data;
  }
  const data = sortImages(await readIndexRaw());
  indexCache = { data, fetchedAt: now };
  return data;
}

async function saveIndex(images) {
  await r2PutJson(INDEX_PATH, images);
  indexCache = { data: sortImages(images), fetchedAt: Date.now() };
}

async function uploadOneFile({ category, caption, link, file }, suffix = "") {
  const arrayBuffer = await file.arrayBuffer();
  const ext = safeExt(file);
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${suffix}`;
  const fileKey = `gallery-files/${id}.${ext}`;

  const uploaded = await r2PutFile(
    fileKey,
    Buffer.from(arrayBuffer),
    file.type || "image/jpeg"
  );

  return {
    id,
    category,
    caption: caption || "",
    link: link || "",
    fileKey,
    fileUrl: uploaded.publicUrl || `/api/gallery/${id}/file`,
    fileName: file.name,
    createdAt: new Date().toISOString(),
  };
}

export async function addGalleryImage({ category, caption, link, file }) {
  const image = await uploadOneFile({ category, caption, link, file });
  const images = await readIndexRaw();
  images.push(image);
  await saveIndex(images);
  return hydrateImage(image);
}

// Uploads every file in parallel, then performs a single read-modify-write
// of the shared index — avoids the index-overwrite race that would happen
// if each file went through its own separate addGalleryImage() call.
export async function addGalleryImages({ category, caption, link, files }) {
  const newImages = await Promise.all(
    files.map((file, i) => uploadOneFile({ category, caption, link, file }, `-${i}`))
  );
  const images = await readIndexRaw();
  images.push(...newImages);
  await saveIndex(images);
  return newImages.map(hydrateImage);
}

export async function updateGalleryImage(id, { category, caption, link, file }) {
  const images = await readIndexRaw();
  const index = images.findIndex((img) => img.id === id);
  if (index === -1) return null;

  const existing = images[index];
  const updated = { ...existing };

  if (typeof category === "string") updated.category = category;
  if (typeof caption === "string") updated.caption = caption;
  if (typeof link === "string") updated.link = link;

  if (file) {
    const arrayBuffer = await file.arrayBuffer();
    const ext = safeExt(file);
    const fileKey = `gallery-files/${id}.${ext}`;

    const uploaded = await r2PutFile(
      fileKey,
      Buffer.from(arrayBuffer),
      file.type || "image/jpeg"
    );

    const oldKey = extractR2Key(existing.fileKey, existing.fileUrl);
    updated.fileKey = fileKey;
    updated.fileUrl = uploaded.publicUrl || `/api/gallery/${id}/file`;
    updated.fileName = file.name;

    if (oldKey && oldKey !== fileKey) {
      await r2DeleteObject(oldKey);
    }
  }

  updated.updatedAt = new Date().toISOString();
  images[index] = updated;
  await saveIndex(images);
  return hydrateImage(updated);
}

export async function deleteGalleryImage(id) {
  const images = await readIndexRaw();
  const target = images.find((img) => img.id === id);
  if (!target) return false;
  const remaining = images.filter((img) => img.id !== id);
  await saveIndex(remaining);
  await r2DeleteObject(extractR2Key(target.fileKey, target.fileUrl));
  return true;
}

import {
  extractR2Key,
  getR2PublicUrl,
  r2DeleteObject,
  r2GetJson,
  r2PutFile,
  r2PutJson,
} from "@/lib/r2";

const INDEX_PATH = "notices/index.json";
const CACHE_TTL_MS = 60_000;

let indexCache = null;

function hydrateNotice(notice) {
  const publicUrl = notice.fileKey ? getR2PublicUrl(notice.fileKey) : null;
  if (publicUrl) {
    return { ...notice, fileUrl: publicUrl };
  }
  return notice;
}

function sortNotices(data) {
  if (!Array.isArray(data)) return [];
  return data
    .map(hydrateNotice)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function safeExt(file) {
  if (file.type === "application/pdf") return "pdf";
  const raw = (file.name || "").split(".").pop() || "jpg";
  return raw.replace(/[^a-z0-9]/gi, "").toLowerCase() || "jpg";
}

async function readIndexRaw() {
  const data = await r2GetJson(INDEX_PATH);
  return Array.isArray(data) ? data : [];
}

export async function listNotices() {
  const now = Date.now();
  if (indexCache && now - indexCache.fetchedAt < CACHE_TTL_MS) {
    return indexCache.data;
  }
  const data = sortNotices(await readIndexRaw());
  indexCache = { data, fetchedAt: now };
  return data;
}

async function saveIndex(notices) {
  await r2PutJson(INDEX_PATH, notices);
  indexCache = { data: sortNotices(notices), fetchedAt: Date.now() };
}

export async function addNotice({ title, description, file }) {
  const arrayBuffer = await file.arrayBuffer();
  const isPdf = file.type === "application/pdf";
  const ext = safeExt(file);
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const fileKey = `notices-files/${id}.${ext}`;

  const uploaded = await r2PutFile(
    fileKey,
    Buffer.from(arrayBuffer),
    file.type || (isPdf ? "application/pdf" : "application/octet-stream")
  );

  const notices = await readIndexRaw();
  const notice = {
    id,
    title,
    description,
    fileKey,
    fileUrl: uploaded.publicUrl || `/api/notices/${id}/file`,
    fileType: isPdf ? "pdf" : "image",
    fileName: file.name,
    createdAt: new Date().toISOString(),
  };
  notices.push(notice);
  await saveIndex(notices);
  return hydrateNotice(notice);
}

export async function deleteNotice(id) {
  const notices = await readIndexRaw();
  const target = notices.find((n) => n.id === id);
  if (!target) return false;
  const remaining = notices.filter((n) => n.id !== id);
  await saveIndex(remaining);
  await r2DeleteObject(extractR2Key(target.fileKey, target.fileUrl));
  return true;
}

export async function updateNotice(id, { title, description, file }) {
  const notices = await readIndexRaw();
  const index = notices.findIndex((n) => n.id === id);
  if (index === -1) return null;

  const existing = notices[index];
  const updated = { ...existing };

  if (typeof title === "string") updated.title = title;
  if (typeof description === "string") updated.description = description;

  if (file) {
    const arrayBuffer = await file.arrayBuffer();
    const isPdf = file.type === "application/pdf";
    const ext = safeExt(file);
    const fileKey = `notices-files/${id}.${ext}`;

    const uploaded = await r2PutFile(
      fileKey,
      Buffer.from(arrayBuffer),
      file.type || (isPdf ? "application/pdf" : "application/octet-stream")
    );

    const oldKey = extractR2Key(existing.fileKey, existing.fileUrl);
    updated.fileKey = fileKey;
    updated.fileUrl = uploaded.publicUrl || `/api/notices/${id}/file`;
    updated.fileType = isPdf ? "pdf" : "image";
    updated.fileName = file.name;

    if (oldKey && oldKey !== fileKey) {
      await r2DeleteObject(oldKey);
    }
  }

  updated.updatedAt = new Date().toISOString();
  notices[index] = updated;
  await saveIndex(notices);
  return hydrateNotice(updated);
}

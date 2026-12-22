import { r2GetJson, r2PutJson } from "@/lib/r2";

const INDEX_PATH = "videos/index.json";
const CACHE_TTL_MS = 60_000;

let indexCache = null;

// Accepts any common YouTube URL format (watch, youtu.be, shorts, embed) or
// a bare 11-char video ID, and returns just the video ID.
export function extractYouTubeId(input) {
  if (!input) return null;
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;

  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtube\.com\/shorts\/|youtube\.com\/embed\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/,
  ];
  for (const re of patterns) {
    const m = trimmed.match(re);
    if (m) return m[1];
  }
  try {
    const url = new URL(trimmed);
    const v = url.searchParams.get("v");
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
  } catch {
    // not a valid URL, ignore
  }
  return null;
}

function sortVideos(data) {
  if (!Array.isArray(data)) return [];
  return [...data].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

async function readIndexRaw() {
  const data = await r2GetJson(INDEX_PATH);
  return Array.isArray(data) ? data : [];
}

export async function listVideos() {
  const now = Date.now();
  if (indexCache && now - indexCache.fetchedAt < CACHE_TTL_MS) {
    return indexCache.data;
  }
  const data = sortVideos(await readIndexRaw());
  indexCache = { data, fetchedAt: now };
  return data;
}

async function saveIndex(videos) {
  await r2PutJson(INDEX_PATH, videos);
  indexCache = { data: sortVideos(videos), fetchedAt: Date.now() };
}

export async function addVideo({ title, description, youtubeId }) {
  const video = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title: title || "",
    description: description || "",
    youtubeId,
    createdAt: new Date().toISOString(),
  };
  const videos = await readIndexRaw();
  videos.push(video);
  await saveIndex(videos);
  return video;
}

export async function updateVideo(id, { title, description, youtubeId }) {
  const videos = await readIndexRaw();
  const index = videos.findIndex((v) => v.id === id);
  if (index === -1) return null;

  const updated = { ...videos[index] };
  if (typeof title === "string") updated.title = title;
  if (typeof description === "string") updated.description = description;
  if (youtubeId) updated.youtubeId = youtubeId;
  updated.updatedAt = new Date().toISOString();

  videos[index] = updated;
  await saveIndex(videos);
  return updated;
}

export async function deleteVideo(id) {
  const videos = await readIndexRaw();
  const target = videos.find((v) => v.id === id);
  if (!target) return false;
  const remaining = videos.filter((v) => v.id !== id);
  await saveIndex(remaining);
  return true;
}

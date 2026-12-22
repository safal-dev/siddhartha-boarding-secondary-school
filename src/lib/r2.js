import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

let cachedClient = null;
let cachedConfigKey = null;

function getR2Config() {
  const accountId = (process.env.R2_ACCOUNT_ID || "").trim();
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID || "").trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || "").trim();
  const bucket = (process.env.R2_BUCKET_NAME || "").trim();
  const publicUrl = (process.env.R2_PUBLIC_URL || "").trim().replace(/\/+$/, "");

  return { accountId, accessKeyId, secretAccessKey, bucket, publicUrl };
}

export function isR2Configured() {
  const { accountId, accessKeyId, secretAccessKey, bucket } = getR2Config();
  return Boolean(accountId && accessKeyId && secretAccessKey && bucket);
}

export function getR2PublicUrl(key) {
  const { publicUrl } = getR2Config();
  if (!publicUrl || !key) return null;
  const cleanKey = key.replace(/^\/+/, "");
  return `${publicUrl}/${cleanKey}`;
}

export function extractR2Key(fileKey, fileUrl) {
  if (fileKey) return fileKey.replace(/^\/+/, "");
  if (!fileUrl) return null;
  const { publicUrl } = getR2Config();
  if (publicUrl && fileUrl.startsWith(`${publicUrl}/`)) {
    return fileUrl.slice(publicUrl.length + 1).split("?")[0];
  }
  return null;
}

function getClient() {
  const { accountId, accessKeyId, secretAccessKey, bucket } = getR2Config();
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
    throw new Error(
      "Cloudflare R2 is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME in your environment variables."
    );
  }

  const configKey = `${accountId}:${accessKeyId}:${bucket}`;
  if (!cachedClient || cachedConfigKey !== configKey) {
    cachedClient = new S3Client({
      region: "auto",
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId, secretAccessKey },
    });
    cachedConfigKey = configKey;
  }

  return { client: cachedClient, bucket };
}

function isNotFoundError(err) {
  const status = err?.$metadata?.httpStatusCode;
  return err?.name === "NoSuchKey" || err?.Code === "NoSuchKey" || status === 404;
}

/**
 * Directly reads a JSON index object from R2 via GetObject (Class B read —
 * avoids expensive ListObjects calls completely). Returns null if missing or
 * if R2 is not yet configured (e.g. during build).
 */
export async function r2GetJson(key) {
  if (!isR2Configured()) return null;
  const { client, bucket } = getClient();
  try {
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!res.Body) return null;
    const text = await res.Body.transformToString("utf-8");
    return JSON.parse(text);
  } catch (err) {
    if (isNotFoundError(err)) return null;
    console.error(`[r2] Failed to read JSON key "${key}":`, err?.message || err);
    return null;
  }
}

export async function r2PutJson(key, data) {
  const { client, bucket } = getClient();
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: JSON.stringify(data, null, 2),
      ContentType: "application/json",
      CacheControl: "no-store",
    })
  );
}

export async function r2PutFile(key, body, contentType) {
  const { client, bucket } = getClient();
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: contentType || "application/octet-stream",
      CacheControl: "public, max-age=31536000, immutable",
    })
  );
  return { key, publicUrl: getR2PublicUrl(key) };
}

export async function r2GetObject(key) {
  if (!isR2Configured()) return null;
  const { client, bucket } = getClient();
  try {
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!res.Body) return null;
    const bytes = await res.Body.transformToByteArray();
    return {
      bytes,
      contentType: res.ContentType || "application/octet-stream",
    };
  } catch (err) {
    if (isNotFoundError(err)) return null;
    console.error(`[r2] Failed to read object key "${key}":`, err?.message || err);
    return null;
  }
}

export async function r2DeleteObject(key) {
  if (!key || !isR2Configured()) return;
  const { client, bucket } = getClient();
  try {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  } catch {
    // Best-effort cleanup; ignore if object is already missing.
  }
}

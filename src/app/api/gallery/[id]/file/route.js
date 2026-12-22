import { NextResponse } from "next/server";
import { listGalleryImages } from "@/lib/gallery-store";
import { extractR2Key, r2GetObject } from "@/lib/r2";

export async function GET(_req, { params }) {
  const { id } = await params;
  const images = await listGalleryImages();
  const image = images.find((img) => img.id === id);

  if (!image) {
    return new NextResponse("Not found", { status: 404 });
  }

  const safeName = (image.fileName || "photo").replace(/"/g, "");
  const headers = {
    "Content-Disposition": `inline; filename="${safeName}"`,
    "Cache-Control": "public, max-age=86400, s-maxage=31536000, stale-while-revalidate=86400",
  };

  const fileKey = extractR2Key(image.fileKey, image.fileUrl);
  if (fileKey) {
    const obj = await r2GetObject(fileKey);
    if (!obj) {
      return new NextResponse("Not found", { status: 404 });
    }
    return new NextResponse(Buffer.from(obj.bytes), {
      status: 200,
      headers: {
        ...headers,
        "Content-Type": obj.contentType || "image/jpeg",
      },
    });
  }

  if (image.fileUrl && /^https:\/\//.test(image.fileUrl)) {
    const upstream = await fetch(image.fileUrl);
    if (!upstream.ok || !upstream.body) {
      return new NextResponse("Not found", { status: 404 });
    }
    return new NextResponse(upstream.body, {
      status: 200,
      headers: {
        ...headers,
        "Content-Type": upstream.headers.get("content-type") || "application/octet-stream",
      },
    });
  }

  return new NextResponse("Not found", { status: 404 });
}

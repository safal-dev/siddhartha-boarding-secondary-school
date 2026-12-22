import { NextResponse } from "next/server";
import { listNotices } from "@/lib/notices-store";
import { extractR2Key, r2GetObject } from "@/lib/r2";

export async function GET(_req, { params }) {
  const { id } = await params;
  const notices = await listNotices();
  const notice = notices.find((n) => n.id === id);

  if (!notice) {
    return new NextResponse("Not found", { status: 404 });
  }

  const safeName = (notice.fileName || notice.title || "file").replace(/"/g, "");
  const headers = {
    "Content-Disposition": `inline; filename="${safeName}"`,
    "Cache-Control": "public, max-age=86400, s-maxage=31536000, stale-while-revalidate=86400",
  };

  const fileKey = extractR2Key(notice.fileKey, notice.fileUrl);
  if (fileKey) {
    const obj = await r2GetObject(fileKey);
    if (!obj) {
      return new NextResponse("Not found", { status: 404 });
    }
    const contentType =
      notice.fileType === "pdf" ? "application/pdf" : obj.contentType || "application/octet-stream";
    return new NextResponse(Buffer.from(obj.bytes), {
      status: 200,
      headers: {
        ...headers,
        "Content-Type": contentType,
      },
    });
  }

  if (notice.fileUrl && /^https:\/\//.test(notice.fileUrl)) {
    const upstream = await fetch(notice.fileUrl);
    if (!upstream.ok || !upstream.body) {
      return new NextResponse("Not found", { status: 404 });
    }
    const contentType =
      notice.fileType === "pdf"
        ? "application/pdf"
        : upstream.headers.get("content-type") || "application/octet-stream";
    return new NextResponse(upstream.body, {
      status: 200,
      headers: {
        ...headers,
        "Content-Type": contentType,
      },
    });
  }

  return new NextResponse("Not found", { status: 404 });
}

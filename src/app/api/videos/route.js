import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/admin-auth";
import { addVideo, extractYouTubeId, listVideos } from "@/lib/videos-store";
import { isR2Configured } from "@/lib/r2";

async function isAuthed() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value);
}

export async function GET() {
  const videos = await listVideos();
  return NextResponse.json({ videos });
}

export async function POST(req) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Not signed in. Please log in again." }, { status: 401 });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const title = (body.title || "").toString().trim();
  const description = (body.description || "").toString().trim();
  const urlInput = (body.url || "").toString().trim();

  if (!title) {
    return NextResponse.json({ error: "Please enter a title." }, { status: 400 });
  }
  const youtubeId = extractYouTubeId(urlInput);
  if (!youtubeId) {
    return NextResponse.json(
      { error: "Please paste a valid YouTube video URL (or an 11-character video ID)." },
      { status: 400 }
    );
  }

  if (!isR2Configured()) {
    return NextResponse.json(
      { error: "File storage is not configured yet. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME in your environment variables and redeploy." },
      { status: 500 }
    );
  }

  try {
    const video = await addVideo({ title, description, youtubeId });
    revalidatePath("/student-voice");
    return NextResponse.json({ video }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: err.message || "Could not publish the video." }, { status: 500 });
  }
}

import { NextRequest, NextResponse } from "next/server";
import { execFile } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import os from "os";
import path from "path";
import crypto from "crypto";
import { uploadWhatsAppMediaForOrg } from "@/lib/whatsapp";

const execFileAsync = promisify(execFile);

/**
 * Normalizes an uploaded video to WhatsApp-compatible MP4 (H.264 video, AAC audio, yuv420p, faststart)
 * when ffmpeg is available on the server. Falls back to the original buffer if ffmpeg is not installed.
 */
async function normalizeWhatsAppVideo(
  inputBuffer: Buffer,
  originalName: string,
  originalMime: string
): Promise<{ buffer: Buffer; filename: string; mimeType: string; transcoded: boolean }> {
  const id = crypto.randomUUID();
  const inPath = path.join(os.tmpdir(), `wa-in-${id}.mp4`);
  const outPath = path.join(os.tmpdir(), `wa-out-${id}.mp4`);

  try {
    await fs.writeFile(inPath, inputBuffer);
    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-i",
        inPath,
        "-vf",
        "scale='min(540,iw)':-2",
        "-r",
        "24",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-crf",
        "24",
        "-profile:v",
        "main",
        "-level",
        "3.1",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-movflags",
        "+faststart",
        "-fs",
        String(15 * 1024 * 1024),
        outPath,
      ],
      { timeout: 240000 }
    );
    const outBuffer = await fs.readFile(outPath);
    if (outBuffer.length > 0 && outBuffer.length <= 16 * 1024 * 1024) {
      const baseName = originalName.replace(/\.[^.]+$/, "") || "campaign-video";
      return {
        buffer: outBuffer,
        filename: `${baseName}.mp4`,
        mimeType: "video/mp4",
        transcoded: true,
      };
    }
  } catch (err: any) {
    if (err?.code !== "ENOENT") {
      console.warn("[Campaign Video Normalize] ffmpeg fallback to original:", err?.message || err);
    }
  } finally {
    await fs.unlink(inPath).catch(() => {});
    await fs.unlink(outPath).catch(() => {});
  }

  return {
    buffer: inputBuffer,
    filename: originalName,
    mimeType: originalMime,
    transcoded: false,
  };
}

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // Meta WhatsApp limit: 5 MB
const MAX_VIDEO_BYTES = 16 * 1024 * 1024; // Meta WhatsApp limit: 16 MB
const MAX_DOC_BYTES = 100 * 1024 * 1024; // Meta WhatsApp limit: 100 MB

/**
 * POST /api/marketing/campaigns/upload-media
 * Uploads a poster image, video, or document once to Meta WhatsApp Cloud API
 * and returns the reusable mediaId for bulk template campaigns.
 */
export async function POST(req: NextRequest) {
  try {
    const form = await req.formData();
    const organizationId = String(form.get("organizationId") || "").trim();
    const file = form.get("file");

    if (!organizationId || !(file instanceof File)) {
      return NextResponse.json(
        { error: "organizationId and file are required." },
        { status: 400 }
      );
    }

    const mimeType = file.type || "application/octet-stream";
    let headerMediaType: "IMAGE" | "VIDEO" | "DOCUMENT";
    let maxBytes: number;

    if (mimeType.startsWith("image/")) {
      headerMediaType = "IMAGE";
      maxBytes = MAX_IMAGE_BYTES;
    } else if (mimeType.startsWith("video/")) {
      headerMediaType = "VIDEO";
      maxBytes = MAX_VIDEO_BYTES;
    } else if (mimeType === "application/pdf") {
      headerMediaType = "DOCUMENT";
      maxBytes = MAX_DOC_BYTES;
    } else {
      return NextResponse.json(
        { error: `Unsupported media type "${mimeType}". Use JPG/PNG/WEBP image, MP4/3GP video, or PDF.` },
        { status: 400 }
      );
    }

    if (file.size > maxBytes) {
      const limitMb = Math.round(maxBytes / (1024 * 1024));
      return NextResponse.json(
        { error: `File exceeds Meta WhatsApp ${limitMb} MB limit for ${headerMediaType.toLowerCase()}s.` },
        { status: 400 }
      );
    }

    let buffer: Buffer = Buffer.from(await file.arrayBuffer());
    let uploadFilename = file.name || "campaign-media";
    let uploadMimeType = mimeType;
    let transcoded = false;

    if (headerMediaType === "VIDEO") {
      const normalized = await normalizeWhatsAppVideo(buffer, uploadFilename, uploadMimeType);
      buffer = normalized.buffer;
      uploadFilename = normalized.filename;
      uploadMimeType = normalized.mimeType;
      transcoded = normalized.transcoded;
    }

    const upload = await uploadWhatsAppMediaForOrg(
      buffer,
      uploadFilename,
      uploadMimeType,
      organizationId
    );

    if (!upload.success) {
      return NextResponse.json(
        { error: upload.error || "Failed to upload media to Meta WhatsApp." },
        { status: upload.status || 400 }
      );
    }

    return NextResponse.json({
      success: true,
      mediaId: upload.mediaId,
      headerMediaType,
      filename: uploadFilename,
      mimeType: uploadMimeType,
      size: buffer.length,
      transcoded,
    });
  } catch (err: any) {
    console.error("[Campaign Media Upload Error]:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to upload campaign media" },
      { status: 500 }
    );
  }
}

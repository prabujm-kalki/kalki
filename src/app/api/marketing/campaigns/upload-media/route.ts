import { NextRequest, NextResponse } from "next/server";
import { uploadWhatsAppMediaForOrg } from "@/lib/whatsapp";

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

    const buffer = Buffer.from(await file.arrayBuffer());
    const upload = await uploadWhatsAppMediaForOrg(
      buffer,
      file.name || "campaign-media",
      mimeType,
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
      filename: file.name,
      mimeType,
      size: file.size,
    });
  } catch (err: any) {
    console.error("[Campaign Media Upload Error]:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to upload campaign media" },
      { status: 500 }
    );
  }
}

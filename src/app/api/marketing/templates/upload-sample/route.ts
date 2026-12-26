import { NextRequest, NextResponse } from "next/server";
import { uploadWhatsAppTemplateMediaHandleForOrg } from "@/lib/whatsapp";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_VIDEO_BYTES = 16 * 1024 * 1024; // 16 MB
const MAX_DOC_BYTES = 100 * 1024 * 1024; // 100 MB

/**
 * POST /api/marketing/templates/upload-sample
 * Uploads a sample image, video, or PDF via Meta's Resumable Upload API
 * and returns a `headerHandle` (`h`) for submitting media templates for Meta approval.
 */
export async function POST(req: NextRequest) {
  try {
    const form = await req.formData();
    const organizationId = String(form.get("organizationId") || "").trim();
    const expectedType = String(form.get("headerType") || "").trim().toUpperCase();
    const file = form.get("file");

    if (!organizationId || !(file instanceof File)) {
      return NextResponse.json(
        { error: "organizationId and file are required." },
        { status: 400 }
      );
    }

    const mimeType = file.type || "application/octet-stream";
    let detectedType: "IMAGE" | "VIDEO" | "DOCUMENT";
    let maxBytes: number;

    if (mimeType.startsWith("image/")) {
      detectedType = "IMAGE";
      maxBytes = MAX_IMAGE_BYTES;
    } else if (mimeType.startsWith("video/")) {
      detectedType = "VIDEO";
      maxBytes = MAX_VIDEO_BYTES;
    } else if (mimeType === "application/pdf") {
      detectedType = "DOCUMENT";
      maxBytes = MAX_DOC_BYTES;
    } else {
      return NextResponse.json(
        {
          error: `Unsupported file type "${mimeType}". Use JPG/PNG/WEBP image, MP4/3GP video, or PDF.`,
        },
        { status: 400 }
      );
    }

    if (expectedType && expectedType !== detectedType) {
      return NextResponse.json(
        {
          error: `Selected file is ${detectedType}, which does not match Header Type "${expectedType}".`,
        },
        { status: 400 }
      );
    }

    if (file.size > maxBytes) {
      const limitMb = Math.round(maxBytes / (1024 * 1024));
      return NextResponse.json(
        {
          error: `File exceeds Meta WhatsApp ${limitMb} MB limit for ${detectedType.toLowerCase()}s.`,
        },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await uploadWhatsAppTemplateMediaHandleForOrg(
      buffer,
      file.name || "template-sample",
      mimeType,
      organizationId
    );

    if (!result.success) {
      return NextResponse.json(
        { error: result.error || "Failed to upload sample media to Meta." },
        { status: result.status || 400 }
      );
    }

    return NextResponse.json({
      success: true,
      headerHandle: result.headerHandle,
      headerType: detectedType,
      filename: file.name,
      mimeType,
      size: file.size,
    });
  } catch (err: any) {
    console.error("[Template Sample Media Upload Error]:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to upload sample media" },
      { status: 500 }
    );
  }
}

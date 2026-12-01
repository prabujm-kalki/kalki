import { NextRequest, NextResponse } from "next/server";
import { getGeminiClient, DEFAULT_GEMINI_MODEL } from "@/lib/gemini";

const ALLOWED_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "application/pdf",
]);

const INVOICE_SCHEMA = {
  type: "object",
  properties: {
    vendorName: { type: "string", description: "Name of the vendor or supplier" },
    invoiceNumber: { type: "string", description: "Invoice or bill number" },
    invoiceDate: { type: "string", description: "Invoice date in YYYY-MM-DD format" },
    currency: { type: "string", description: "3-letter currency code, e.g. INR, USD" },
    subtotal: { type: "number", description: "Subtotal before tax" },
    taxAmount: { type: "number", description: "Total tax amount (GST/VAT)" },
    totalAmount: { type: "number", description: "Grand total amount" },
    notes: { type: "string", description: "Any relevant payment terms or notes" },
    lineItems: {
      type: "array",
      description: "Extracted line items from the invoice",
      items: {
        type: "object",
        properties: {
          description: { type: "string" },
          quantity: { type: "number" },
          unitPrice: { type: "number" },
          amount: { type: "number" },
        },
        required: ["description", "quantity", "unitPrice", "amount"],
      },
    },
  },
  required: ["vendorName", "totalAmount", "lineItems"],
};

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get("file");

    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { error: "Please upload an invoice image or PDF file." },
        { status: 400 }
      );
    }

    const mimeType = file.type || "image/png";
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return NextResponse.json(
        { error: `Unsupported file type: ${mimeType}. Use PNG, JPEG, WEBP, or PDF.` },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const base64Data = Buffer.from(arrayBuffer).toString("base64");

    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: DEFAULT_GEMINI_MODEL,
      input: [
        {
          type: "text",
          text: "Extract all structured invoice/receipt details from this document. Use 0 for missing numeric fields and empty string for missing text fields.",
        },
        {
          type: mimeType === "application/pdf" ? "document" : "image",
          data: base64Data,
          mime_type: mimeType,
        } as any,
      ],
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: INVOICE_SCHEMA,
      },
    });

    const rawText = interaction.output_text;
    if (!rawText) {
      return NextResponse.json(
        { error: "Gemini returned an empty response." },
        { status: 502 }
      );
    }

    const extracted = JSON.parse(rawText);
    return NextResponse.json({ data: extracted });
  } catch (err: any) {
    const message = err?.message || "Failed to extract invoice data";
    const status = message.includes("not configured") ? 503 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

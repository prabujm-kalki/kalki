import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedUser } from "@/lib/authorization";
import { getGeminiClient, FAST_GEMINI_MODEL } from "@/lib/gemini";

const GEMINI_TRANSLATE_TIMEOUT_MS = 4500;
const FALLBACK_TRANSLATE_TIMEOUT_MS = 4000;

const translateRequestSchema = z.object({
  nameEn: z.string().trim().min(1, "Item name is required").max(200),
});

function extractGoogleTranslateText(data: unknown): string {
  if (!Array.isArray(data) || !Array.isArray(data[0])) return "";
  return data[0]
    .map((segment) => (Array.isArray(segment) ? String(segment[0] || "") : ""))
    .join("")
    .trim();
}

async function translateViaGoogleFallback(nameEn: string): Promise<{ nameTa: string; nameHi: string }> {
  const [resTa, resHi] = await Promise.all([
    fetch(
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=ta&dt=t&q=${encodeURIComponent(nameEn)}`,
      { signal: AbortSignal.timeout(FALLBACK_TRANSLATE_TIMEOUT_MS) }
    ),
    fetch(
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=hi&dt=t&q=${encodeURIComponent(nameEn)}`,
      { signal: AbortSignal.timeout(FALLBACK_TRANSLATE_TIMEOUT_MS) }
    ),
  ]);
  const [dataTa, dataHi] = await Promise.all([resTa.json(), resHi.json()]);
  return {
    nameTa: extractGoogleTranslateText(dataTa),
    nameHi: extractGoogleTranslateText(dataHi),
  };
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const parsed = translateRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid request" },
        { status: 400 }
      );
    }

    const { nameEn } = parsed.data;

    try {
      const ai = getGeminiClient();
      const prompt = `You are translating an Indian restaurant / commercial kitchen inventory item name into Tamil and Hindi so that South Indian and North Indian kitchen staff can immediately recognize it during stock counting.

Item name (may be in English, Indian English, or Tanglish/Tamil-in-English): "${nameEn}"

Rules:
1. Always interpret terms in an Indian kitchen, grocery, vegetable, spice, packaging, or restaurant operations context (never literal non-food meanings: e.g., "Drumstick" is the vegetable moringa = "முருங்கைக்காய்" / "सहजन (मुनगा)", NOT a musical drum stick; "Brinji leaf" = bay leaf = "பிரிஞ்சி இலை" / "तेज पत्ता"; "Spring Onion" = "வெங்காயத்தாள்" / "हरी प्याज"; "Rock salt" = "கல் உப்பு" / "सेंधा नमक"; "Idly" = the South Indian steamed cake = "இட்லி" / "इडली", NOT the English adverb "idly").
2. NEVER transliterate an English vegetable, fruit, spice, or grocery name into Tamil or Hindi script when a standard everyday Tamil/Hindi name exists (e.g., "Capsicum" MUST be "குடைமிளகாய்" / "शिमला मिर्च", NOT "கேப்சிகம்"; "Ladies Finger" / "Okra" MUST be "வெண்டைக்காய்" / "भिंडी"; "Bitter Gourd" = "பாகற்காய்" / "करेला"; "Bottle Gourd" = "சுரைக்காய்" / "लौकी").
3. If the item name is Tamil written in English letters (e.g., "Milagu", "Seeragam", "Kadugu", "Venthayam", "Perungayam", "Sombu", "Pattai", "Puli", "Kadalai maavu", "Nattu Poondu", "Vetrilai"), translate it to the proper everyday Tamil script AND the proper everyday Hindi ingredient name (e.g., "Milagu" -> Tamil: "மிளகு", Hindi: "काली मिर्च"; "Seeragam" -> Tamil: "சீரகம்", Hindi: "जीरा"), NOT a phonetic transliteration of the Tamil word into Hindi.
4. For brand names, packaging sizes, or restaurant dishes (e.g., "Sakthi Masala", "Carry Bag Large 16*20", "Aluminium Foil Roll"), use clean, natural Tamil and Hindi scripts that kitchen staff use.
5. Keep names concise and natural (no long explanations).

Return ONLY valid JSON in this exact shape:
{"nameTa": "...", "nameHi": "..."}`;

      const response = await ai.models.generateContent({
        model: FAST_GEMINI_MODEL,
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          temperature: 0.1,
          abortSignal: AbortSignal.timeout(GEMINI_TRANSLATE_TIMEOUT_MS),
          httpOptions: {
            // Skip SDK exponential backoff so high-demand 503s fall back immediately.
            retryOptions: { attempts: 1 },
          },
        },
      });

      const rawText = response.text?.trim() || "";
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      const parsedJson = jsonMatch ? JSON.parse(jsonMatch[0]) : JSON.parse(rawText);
      const nameTa = typeof parsedJson?.nameTa === "string" ? parsedJson.nameTa.trim() : "";
      const nameHi = typeof parsedJson?.nameHi === "string" ? parsedJson.nameHi.trim() : "";

      if (nameTa && nameHi) {
        return NextResponse.json({ nameTa, nameHi, source: "gemini" });
      }
    } catch (geminiError) {
      console.warn("[items/translate] Gemini translation failed, falling back:", geminiError);
    }

    const fallback = await translateViaGoogleFallback(nameEn);
    return NextResponse.json({ ...fallback, source: "fallback" });
  } catch (err) {
    console.error("[items/translate] Error:", err);
    return NextResponse.json({ error: "Failed to translate item name" }, { status: 500 });
  }
}

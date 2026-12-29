import { GoogleGenAI } from "@google/genai";

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY || process.env.AI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "Gemini API key is not configured. Set GEMINI_API_KEY or AI_API_KEY in your .env file."
    );
  }
  return new GoogleGenAI({ apiKey, apiVersion: "v1beta" });
}

export const DEFAULT_GEMINI_MODEL =
  process.env.AI_MODEL || "gemini-4-hydrogen";

export const FAST_GEMINI_MODEL =
  process.env.AI_FAST_MODEL || "gemini-3.5-flash-lite";

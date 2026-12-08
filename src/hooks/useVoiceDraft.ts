"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

export type VoiceModuleKey = "events" | "purchase_order" | "tasks";

export interface VoiceDraftPayload<T = Record<string, unknown>> {
  module: VoiceModuleKey;
  transcript: string;
  fields: T;
  missingFields?: string[];
  createdAt: number;
}

const STORAGE_PREFIX = "kalki_voice_draft_";

export function saveVoiceDraft<T = Record<string, unknown>>(
  module: VoiceModuleKey,
  payload: Omit<VoiceDraftPayload<T>, "module" | "createdAt">
): string {
  const draftId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const fullPayload: VoiceDraftPayload<T> = {
    module,
    ...payload,
    createdAt: Date.now(),
  };
  if (typeof window !== "undefined") {
    sessionStorage.setItem(`${STORAGE_PREFIX}${draftId}`, JSON.stringify(fullPayload));
  }
  return draftId;
}

export function useVoiceDraft<T = Record<string, unknown>>(expectedModule: VoiceModuleKey) {
  const searchParams = useSearchParams();
  const draftId = searchParams.get("voiceDraft");
  const [draft, setDraft] = useState<VoiceDraftPayload<T> | null>(null);

  useEffect(() => {
    if (!draftId || typeof window === "undefined") return;
    const key = `${STORAGE_PREFIX}${draftId}`;
    const raw = sessionStorage.getItem(key);
    if (!raw) return;

    try {
      const parsed = JSON.parse(raw) as VoiceDraftPayload<T>;
      if (parsed.module === expectedModule) {
        setDraft(parsed);
        sessionStorage.removeItem(key);
      }
    } catch {
      sessionStorage.removeItem(key);
    }
  }, [draftId, expectedModule]);

  const clearDraft = () => setDraft(null);

  return { draft, clearDraft };
}

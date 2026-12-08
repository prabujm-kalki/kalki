"use client";

import React, { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { Mic, MicOff, Loader2, Sparkles, X, Send } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { saveVoiceDraft, VoiceModuleKey } from "@/hooks/useVoiceDraft";

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function VoiceCommandButton() {
  const router = useRouter();
  const { session, selected } = useSessionView();

  const [isOpen, setIsOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  const startListening = () => {
    setError(null);
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRecognition = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setError("Voice recognition is not supported in this browser. You can type your command below.");
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-IN";

    recognition.onresult = (event) => {
      let text = "";
      for (let i = 0; i < event.results.length; i++) {
        text += event.results[i][0].transcript + " ";
      }
      setTranscript(text.trim());
    };

    recognition.onerror = (event) => {
      setIsListening(false);
      if (event.error !== "aborted") {
        setError(`Mic error: ${event.error}. You can also type your command below.`);
      }
    };

    recognition.onend = () => {
      setIsListening(false);
    };

    recognitionRef.current = recognition;
    recognition.start();
    setIsListening(true);
  };

  const stopListening = () => {
    recognitionRef.current?.stop();
    setIsListening(false);
  };

  const handleOpen = () => {
    setIsOpen(true);
    setError(null);
    setTranscript("");
    startListening();
  };

  const handleClose = () => {
    stopListening();
    setIsOpen(false);
    setError(null);
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    stopListening();

    const cleanText = transcript.trim();
    if (!cleanText) {
      setError("Please speak or type a command first.");
      return;
    }

    setIsParsing(true);
    setError(null);

    try {
      const res = await fetch("/api/voice/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript: cleanText,
          organizationId: selected?.organizationId,
          locationId: selected?.locationId,
          permissions: selected?.permissions || [],
          isOwner: Boolean(session?.isOwner),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to parse command.");
        setIsParsing(false);
        return;
      }

      if (!data.allowed) {
        setError(data.message || "You do not have permission for this action.");
        setIsParsing(false);
        return;
      }

      const draftId = saveVoiceDraft(data.module as VoiceModuleKey, {
        transcript: cleanText,
        fields: data.fields || {},
        missingFields: data.missingFields || [],
      });

      setIsOpen(false);
      const params = new URLSearchParams();
      if (selected?.organizationId) params.set("organizationId", selected.organizationId);
      if (selected?.locationId) params.set("locationId", selected.locationId);
      params.set("voiceDraft", draftId);
      router.push(`${data.route}?${params.toString()}`);
    } catch {
      setError("Network error while parsing voice command.");
    } finally {
      setIsParsing(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "8px",
          padding: "8px 14px",
          borderRadius: "8px",
          border: "1px solid #cbd5e1",
          background: "#0f172a",
          color: "#ffffff",
          fontSize: "0.875rem",
          fontWeight: 600,
          cursor: "pointer",
          boxShadow: "0 1px 2px rgba(0,0,0,0.08)",
        }}
      >
        <Mic size={16} />
        <span>Voice Command</span>
      </button>

      {isOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
            padding: "16px",
          }}
        >
          <div
            style={{
              background: "#ffffff",
              borderRadius: "12px",
              width: "100%",
              maxWidth: "520px",
              padding: "20px",
              boxShadow: "0 20px 25px -5px rgba(0,0,0,0.15)",
              border: "1px solid #e2e8f0",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "12px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <Sparkles size={18} color="#2563eb" />
                <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700, color: "#0f172a" }}>
                  Kalki Voice Command
                </h3>
              </div>
              <button
                type="button"
                onClick={handleClose}
                style={{
                  background: "transparent",
                  border: "none",
                  cursor: "pointer",
                  color: "#64748b",
                  padding: "4px",
                }}
              >
                <X size={18} />
              </button>
            </div>

            <p style={{ margin: "0 0 12px 0", fontSize: "0.82rem", color: "#475569" }}>
              Try: <em>&ldquo;23rd February 2027, main hall, 200 person, engagement, inquiry, name Prabhu, contact 9876543210&rdquo;</em>
            </p>

            <form onSubmit={handleSubmit}>
              <textarea
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
                rows={4}
                placeholder={isListening ? "Listening... speak now" : "Speak or type your command..."}
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  border: isListening ? "2px solid #2563eb" : "1px solid #cbd5e1",
                  fontSize: "0.92rem",
                  color: "#0f172a",
                  resize: "vertical",
                  boxSizing: "border-box",
                  marginBottom: "12px",
                }}
              />

              {error && (
                <div
                  style={{
                    background: "#fef2f2",
                    color: "#b91c1c",
                    border: "1px solid #fecaca",
                    borderRadius: "8px",
                    padding: "8px 12px",
                    fontSize: "0.82rem",
                    marginBottom: "12px",
                  }}
                >
                  {error}
                </div>
              )}

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                <button
                  type="button"
                  onClick={isListening ? stopListening : startListening}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "8px 14px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                    background: isListening ? "#fee2e2" : "#f8fafc",
                    color: isListening ? "#b91c1c" : "#0f172a",
                    fontSize: "0.85rem",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  {isListening ? <MicOff size={15} /> : <Mic size={15} />}
                  <span>{isListening ? "Stop Mic" : "Start Mic"}</span>
                </button>

                <button
                  type="submit"
                  disabled={isParsing || !transcript.trim()}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "8px 16px",
                    borderRadius: "8px",
                    border: "none",
                    background: isParsing || !transcript.trim() ? "#94a3b8" : "#2563eb",
                    color: "#ffffff",
                    fontSize: "0.85rem",
                    fontWeight: 600,
                    cursor: isParsing || !transcript.trim() ? "not-allowed" : "pointer",
                  }}
                >
                  {isParsing ? <Loader2 size={15} /> : <Send size={15} />}
                  <span>{isParsing ? "Parsing..." : "Go & Pre-fill"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

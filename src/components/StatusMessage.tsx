"use client";

import type { ReactNode } from "react";

export function StatusMessage({
  tone,
  children,
}: {
  tone: "error" | "empty" | "loading" | "success";
  children: ReactNode;
}) {
  return (
    <p
      className={`status status-${tone}`}
      role={tone === "error" ? "alert" : "status"}
      style={
        tone === "success"
          ? {
              background: "#ecfdf5",
              color: "#065f46",
              border: "1px solid #a7f3d0",
              borderRadius: "8px",
              padding: "0.65rem 0.9rem",
              fontWeight: 600,
              fontSize: "0.85rem",
              margin: 0,
            }
          : undefined
      }
    >
      {children}
    </p>
  );
}

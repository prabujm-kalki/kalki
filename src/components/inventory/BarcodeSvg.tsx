"use client";

import { jsPDF } from "jspdf";
import { encodeCode128 } from "@/lib/code128";

export function BarcodeSvg({
  value,
  height = 28,
  maxWidth = "160px",
}: {
  value: string;
  height?: number;
  maxWidth?: string;
}) {
  const { segments, totalModules } = encodeCode128(value);
  if (totalModules === 0) return null;
  return (
    <svg
      viewBox={`0 0 ${totalModules} ${height}`}
      style={{ height: `${height}px`, width: "auto", maxWidth, display: "block", background: "#ffffff" }}
      aria-label={`Barcode ${value}`}
    >
      {segments.map((seg, idx) => (
        <rect key={idx} x={seg.x} y={0} width={seg.width} height={height} fill="#0f172a" />
      ))}
    </svg>
  );
}

export type BarcodeLabelItem = {
  barcode: string;
  itemName: string;
  unit?: string | null;
};

/**
 * Generates and downloads an A4 3x7 Code-128 barcode label sheet PDF.
 */
export function printBarcodeLabelsPdf(
  labels: BarcodeLabelItem[],
  filename = "kalki-barcode-labels.pdf",
) {
  if (labels.length === 0) return;
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const cols = 3;
  const rowsPerPage = 7;
  const marginX = 12;
  const marginY = 18;
  const cellW = 62;
  const cellH = 36;

  doc.setFontSize(12);
  doc.text("Kalki BOS — Item Barcode Labels", marginX, 11);

  labels.forEach((b, index) => {
    const posOnPage = index % (cols * rowsPerPage);
    if (index > 0 && posOnPage === 0) {
      doc.addPage();
      doc.setFontSize(12);
      doc.text("Kalki BOS — Item Barcode Labels", marginX, 11);
    }

    const col = posOnPage % cols;
    const row = Math.floor(posOnPage / cols);
    const x = marginX + col * cellW;
    const y = marginY + row * cellH;

    doc.setDrawColor(226, 232, 240);
    doc.rect(x, y, cellW - 4, cellH - 4);

    doc.setFontSize(8.5);
    const title = (b.unit ? `${b.itemName} (${b.unit})` : b.itemName).slice(0, 30);
    doc.text(title, x + 3, y + 6);

    const { segments, totalModules } = encodeCode128(String(b.barcode));
    if (totalModules > 0) {
      const maxBarW = cellW - 10;
      const moduleW = Math.min(0.42, maxBarW / totalModules);
      const startX = x + 3 + (maxBarW - totalModules * moduleW) / 2;
      doc.setFillColor(15, 23, 42);
      for (const seg of segments) {
        doc.rect(startX + seg.x * moduleW, y + 9, seg.width * moduleW, 14, "F");
      }
    }

    doc.setFontSize(8);
    doc.text(String(b.barcode), x + (cellW - 4) / 2, y + 28, { align: "center" });
  });

  doc.save(filename);
}

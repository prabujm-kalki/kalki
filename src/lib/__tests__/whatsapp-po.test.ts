import { describe, it, expect } from "vitest";
import {
  buildPoWhatsappMessage,
  formatPoItemsSummary,
  getLocalizedItemName,
} from "../whatsapp-po";

describe("whatsapp-po formatting and localization", () => {
  it("localizes item names to Tamil and Hindi with English fallback", () => {
    const item = {
      nameEn: "Basumathi Rice",
      nameTa: "பாசுமதி அரிசி",
      nameHi: "बासमती चावल",
    };
    expect(getLocalizedItemName(item, "en")).toBe("Basumathi Rice");
    expect(getLocalizedItemName(item, "ta")).toBe("பாசுமதி அரிசி");
    expect(getLocalizedItemName(item, "hi")).toBe("बासमती चावल");
    expect(getLocalizedItemName({ nameEn: "Maida", nameTa: "  " }, "ta")).toBe("Maida");
  });

  it("formats <= 10 items as a numbered line-by-line list and > 10 items as a count summary", () => {
    const twoItems = [
      { nameEn: "Basumathi Rice", nameTa: "பாசுமதி அரிசி", orderedQuantity: 2, unitOfMeasure: "Bag" },
      { nameEn: "Maida", nameTa: "மைதா", orderedQuantity: 1, unitOfMeasure: "Bag" },
    ];
    const small = formatPoItemsSummary(twoItems, { language: "ta", multiline: true });
    expect(small.count).toBe(2);
    expect(small.isTruncated).toBe(false);
    expect(small.text).toBe("1. பாசுமதி அரிசி - 2 Bag\n2. மைதா - 1 Bag");

    const twentyItems = Array.from({ length: 20 }, (_, i) => ({
      nameEn: `Item ${i + 1}`,
      orderedQuantity: 1,
      unitOfMeasure: "Kg",
    }));
    const large = formatPoItemsSummary(twentyItems, { language: "en", multiline: true });
    expect(large.count).toBe(20);
    expect(large.isTruncated).toBe(true);
    expect(large.text).toBe("Total Items: 20 (Please open the link below to view all items)");
  });

  it("builds structured multi-line PO message with greeting, store/location, date, and items", () => {
    const { text } = buildPoWhatsappMessage({
      poNumber: "Annamalai-29_12_2026-01",
      vendorName: "Annamalai Traders",
      vendorLanguage: "ta",
      orgName: "Kalki Restaurant",
      locationName: "Anakalpalayam",
      dateStr: "29.12.2027",
      poWhatsappPreference: "TEXT_ONLY",
      lines: [
        { nameEn: "Basumathi Rice", nameTa: "பாசுமதி அரிசி", orderedQuantity: 2, unitOfMeasure: "Bag" },
        { nameEn: "Maida", nameTa: "மைதா", orderedQuantity: 1, unitOfMeasure: "Bag" },
      ],
    });

    expect(text).toBe(
      [
        "Hello Annamalai Traders,",
        "New Purchase Order for Kalki Restaurant - Anakalpalayam.",
        "Date:29.12.2027",
        "",
        "Order Items (2):",
        "1. பாசுமதி அரிசி - 2 Bag",
        "2. மைதா - 1 Bag",
        "",
        "Please confirm the order by simply sending ok.",
        "",
        "Thank you.",
      ].join("\n")
    );
  });
});

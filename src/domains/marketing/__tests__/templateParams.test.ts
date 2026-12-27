import { describe, it, expect } from "vitest";
import {
  extractTemplateSchema,
  resolveParamBindings,
  validateTemplatePayload,
  type TemplateParamBinding,
} from "@/domains/marketing/templateParams";

describe("templateParams domain module", () => {
  it("extracts HEADER text, BODY, and dynamic URL / COPY_CODE button slots from Meta components", () => {
    const schema = extractTemplateSchema({
      components: [
        { type: "HEADER", format: "TEXT", text: "Festive Offer at {{1}}" },
        { type: "BODY", text: "Hi {{1}}, enjoy {{2}} today!" },
        {
          type: "BUTTONS",
          buttons: [
            { type: "URL", text: "Claim Offer", url: "https://kalki.in/deal/{{1}}" },
            { type: "COPY_CODE", text: "Copy Coupon" },
          ],
        },
      ],
    });

    expect(schema.headerType).toBe("TEXT");
    expect(schema.headerVariableCount).toBe(1);
    expect(schema.bodyVariableCount).toBe(2);
    expect(schema.buttonVariableCount).toBe(2);
    expect(schema.slots).toHaveLength(5);
    expect(schema.slots.map((s) => s.component)).toEqual([
      "HEADER",
      "BODY",
      "BODY",
      "BUTTON",
      "BUTTON",
    ]);
  });

  it("resolves structured CRM and static bindings with fallbacks", () => {
    const bindings: TemplateParamBinding[] = [
      { slot: 1, component: "HEADER", source: "location.name", fallback: "Main Store" },
      { slot: 1, component: "BODY", source: "customer.firstName", fallback: "Valued Customer" },
      { slot: 2, component: "BODY", source: "static", value: "25% OFF" },
      { slot: 1, component: "BUTTON", buttonIndex: 0, buttonSubType: "url", source: "static", value: "XMAS25" },
    ];

    const withCustomer = resolveParamBindings(bindings, {
      customerName: "Prabhu Kumar",
      locationName: "Anakalpalayam",
    });
    expect(withCustomer.headerTextParams).toEqual(["Anakalpalayam"]);
    expect(withCustomer.bodyParams).toEqual(["Prabhu", "25% OFF"]);
    expect(withCustomer.buttonParams).toEqual([{ index: 0, subType: "url", text: "XMAS25" }]);

    const withoutCustomer = resolveParamBindings(bindings, {
      customerName: null,
      locationName: null,
    });
    expect(withoutCustomer.headerTextParams).toEqual(["Main Store"]);
    expect(withoutCustomer.bodyParams).toEqual(["Valued Customer", "25% OFF"]);
  });

  it("validates missing slots and missing media headers", () => {
    const schema = extractTemplateSchema({
      headerType: "IMAGE",
      bodyText: "Hello {{1}}, enjoy {{2}}!",
      variableCount: 2,
    });

    const missingParam = validateTemplatePayload({
      templateName: "christmas_combo_offer",
      schema,
      bindings: [{ slot: 1, component: "BODY", source: "customer.name" }],
      headerMediaType: "IMAGE",
      headerMediaId: "media-1",
    });
    expect(missingParam.valid).toBe(false);

    const valid = validateTemplatePayload({
      templateName: "christmas_combo_offer",
      schema,
      bindings: [
        { slot: 1, component: "BODY", source: "customer.name", fallback: "Valued Customer" },
        { slot: 2, component: "BODY", source: "static", value: "20% OFF" },
      ],
      headerMediaType: "IMAGE",
      headerMediaId: "media-1",
    });
    expect(valid.valid).toBe(true);
  });

  it("falls back when customerName is a phone number or placeholder", () => {
    const resolved = resolveParamBindings(
      [{ slot: 1, component: "BODY", source: "customer.firstName", fallback: "Valued Customer" }],
      { customerName: "9788202073", customerPhone: "9788202073" }
    );
    expect(resolved.bodyParams).toEqual(["Valued Customer"]);

    const resolvedReal = resolveParamBindings(
      [{ slot: 1, component: "BODY", source: "customer.firstName", fallback: "Valued Customer" }],
      { customerName: "Prabhu Murugan", customerPhone: "9788202073" }
    );
    expect(resolvedReal.bodyParams).toEqual(["Prabhu"]);
  });
});

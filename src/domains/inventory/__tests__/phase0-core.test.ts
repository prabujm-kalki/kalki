import { describe, it, expect } from "vitest";
import {
  isAnyPermissionAuthorized,
  inventoryPermissions,
  LEGACY_INVENTORY_PERMISSION_FALLBACKS,
} from "@/lib/authorization-policy";
import {
  convertQuantity,
  normalizeUnit,
  getCompatibleUnits,
  resolveCompatibleUnit,
  computeBaseUnitCost,
} from "../uom";
import {
  normalizeDishTitle,
  normalizeBaseDishTitle,
  stripPosAccompanimentModifiers,
  computeTitleSimilarity,
  computeBusinessDate,
} from "../ledger-core";
import { scorePosMappingCandidate } from "../mapping.service";
import { computeLowStockAlerts } from "../alerts.service";
import { computeVarianceReport } from "../variance.service";

describe("Phase 0: RBAC, UoM, Ledger Core, Alerts & Variance", () => {
  it("never bypasses RBAC when permission list is empty and enforces location membership", () => {
    const baseGrants = {
      isOwner: false,
      organizationMemberships: ["org-1"],
      locationMemberships: [{ organizationId: "org-1", locationId: "loc-a" }],
      organizationPermissions: [],
      locationPermissions: [
        { organizationId: "org-1", locationId: "loc-a", permission: "inventory.stock:read" },
      ],
    };

    expect(inventoryPermissions.view).toBe("inventory.stock:read");
    expect(
      isAnyPermissionAuthorized(
        { id: "u1" },
        { organizationId: "org-1", locationId: "loc-a", permissions: [] },
        baseGrants,
      ),
    ).toBe(false);

    // Allowed at loc-a via inventory.stock:read fallback for recipesRead
    const recipeReadCandidates = [
      inventoryPermissions.recipesRead,
      ...(LEGACY_INVENTORY_PERMISSION_FALLBACKS[inventoryPermissions.recipesRead] ?? []),
    ];
    expect(
      isAnyPermissionAuthorized(
        { id: "u1" },
        { organizationId: "org-1", locationId: "loc-a", permissions: recipeReadCandidates },
        baseGrants,
      ),
    ).toBe(true);

    // Denied at loc-b (not a member of loc-b!)
    expect(
      isAnyPermissionAuthorized(
        { id: "u1" },
        { organizationId: "org-1", locationId: "loc-b", permissions: recipeReadCandidates },
        baseGrants,
      ),
    ).toBe(false);
  });

  it("normalizes expanded restaurant units and converts purchase/prep units to base units", () => {
    expect(normalizeUnit("PKT")).toBe("packet");
    expect(normalizeUnit("NOS")).toBe("pcs");
    expect(normalizeUnit("LTR")).toBe("l");
    expect(normalizeUnit("btl")).toBe("bottle");
    expect(convertQuantity(2, "crate", "bottle", { baseUnit: "bottle", purchaseUnit: "crate", purchaseUnitConversion: 24 })).toBe(48);
    expect(convertQuantity(50, "g", "kg")).toBe(0.05);
    expect(convertQuantity(2, "cup", "kg", { baseUnit: "kg", prepUnit: "cup", prepUnitConversion: 0.2 })).toBeCloseTo(0.4);
    expect(convertQuantity(1, "dozen", "pcs")).toBe(12);
    expect(getCompatibleUnits({ unit: "kg", prepUnit: "Cup" })).toContain("g");
    expect(getCompatibleUnits({ unit: "kg", prepUnit: "Cup" })).toContain("Cup");
    expect(getCompatibleUnits({ unit: "Kg", prepUnit: "Cup", purchaseUnit: "KG" })).toEqual(["kg", "g", "Cup"]);
    expect(getCompatibleUnits({ unit: "NOS", purchaseUnit: "Piece" })).toEqual(["pcs", "dozen"]);
    expect(getCompatibleUnits({ unit: "Packet", purchaseUnit: "PKT" })).toEqual(["Packet"]);
    expect(resolveCompatibleUnit(["kg", "g", "Cup"], "Kg")).toEqual({ value: "kg", isExtra: false });
    expect(resolveCompatibleUnit(["kg", "g", "Cup"], "Pinch")).toEqual({ value: "Pinch", isExtra: true });
    expect(computeBaseUnitCost({ lastRate: 2400, purchaseUnitConversion: 50, rateAppliesToPurchaseUnit: true })).toBe(48);
  });

  it("normalizes TM Bill dish titles with embedded newlines and computes fuzzy similarity", () => {
    expect(normalizeDishTitle("  Kal Dosa \n(Veg   Gravy) ")).toBe("kal dosa (veg gravy)");
    expect(computeTitleSimilarity("Chicken Fried Rice", "chicken fried  rice")).toBe(1);
    expect(computeTitleSimilarity("Goli Soda - PetBottle", "Goli Soda Pet Bottle")).toBeGreaterThan(0.75);
    expect(computeTitleSimilarity("Water Bottle", "Chicken Biryani")).toBeLessThan(0.3);
  });

  it("computes IST business date respecting cutoff time", () => {
    // 2026-12-21 02:30 IST = 2026-12-20 21:00 UTC -> before 06:00 cutoff => 2026-12-20
    expect(computeBusinessDate(new Date("2026-12-20T21:00:00Z"), "06:00")).toBe("2026-12-20");
    // 2026-12-21 07:30 IST = 2026-12-21 02:00 UTC -> after 06:00 cutoff => 2026-12-21
    expect(computeBusinessDate(new Date("2026-12-21T02:00:00Z"), "06:00")).toBe("2026-12-21");
  });

  it("subtracts open POs, rounds whole units, and calculates days of stock left in alerts", () => {
    const alerts = computeLowStockAlerts([
      {
        vendorItemId: "vi-soda",
        itemName: "Goli Soda",
        vendorId: "v-1",
        vendorName: "Local Soda Co",
        unitOfMeasure: "Bottle",
        currentBalance: 10,
        minimumStock: 20,
        normalQuantity: 60,
        lastRate: 15,
        openPoQty: 24,
        avgDailyUsage: 10,
        roundToWhole: true,
      },
    ]);
    expect(alerts[0]).toMatchObject({
      severity: "LOW_STOCK",
      deficit: 10,
      suggestedOrderQty: 26, // 60 - 10 - 24
      estimatedCost: 390,
      daysOfStockLeft: 1,
    });
  });

  it("computes variance report with optional Rs cost valuation", () => {
    const rows = computeVarianceReport([
      { vendorItemId: "vi-1", itemName: "Boneless Chicken", unitOfMeasure: "kg", eventType: "SALE_DEDUCTION", quantityChange: -2.0, unitCost: 300 },
      { vendorItemId: "vi-1", itemName: "Boneless Chicken", unitOfMeasure: "kg", eventType: "WASTE", quantityChange: -0.5, unitCost: 300 },
      { vendorItemId: "vi-1", itemName: "Boneless Chicken", unitOfMeasure: "kg", eventType: "ADJUSTMENT", quantityChange: -2.0, unitCost: 300 },
    ]);
    expect(rows[0].theoreticalUsage).toBe(2);
    expect(rows[0].actualUsage).toBe(2.5);
    expect(rows[0].varianceQty).toBe(0.5);
    expect(rows[0].varianceCost).toBe(150);
  });

  it("strips only veg gravy, non-veg gravy, and sambar accompaniment modifiers while preserving portions/variants", () => {
    expect(stripPosAccompanimentModifiers("Wheet Parotta (Veg Gravy)")).toBe("Wheet Parotta");
    expect(stripPosAccompanimentModifiers("Bun Parotta \n (Non Veg Gravy and Veg Gravy)")).toBe("Bun Parotta");
    expect(stripPosAccompanimentModifiers("Egg Dosa \n (Sambar, Veg Gravy and Non Veg Gravy)")).toBe("Egg Dosa");
    expect(stripPosAccompanimentModifiers("Idiyappam (Non-Veg Gravy)")).toBe("Idiyappam");
    expect(stripPosAccompanimentModifiers("Egg Dosa (Sambar)")).toBe("Egg Dosa");
    // Preserve non-accompaniment variants
    expect(stripPosAccompanimentModifiers("Tandoori Chicken (Half)")).toBe("Tandoori Chicken (Half)");
    expect(stripPosAccompanimentModifiers("Tandoori Chicken (Full)")).toBe("Tandoori Chicken (Full)");
    expect(stripPosAccompanimentModifiers("Idly (2 Piece)")).toBe("Idly (2 Piece)");
    expect(stripPosAccompanimentModifiers("Chicken Lollipop (6 Pcs)")).toBe("Chicken Lollipop (6 Pcs)");
    expect(stripPosAccompanimentModifiers("Chicken 65 (Boneless)")).toBe("Chicken 65 (Boneless)");
    expect(normalizeBaseDishTitle("  Wheet Parotta \n (Veg Gravy) ")).toBe("wheet parotta");
  });

  it("scores base-title mapping matches when POS dish has stripped accompaniment modifiers", () => {
    const score = scorePosMappingCandidate(
      {
        locationId: "loc-1",
        externalItemId: "3030851",
        normalizedTitle: "wheet parotta",
        stockMode: "RECIPE",
      },
      {
        locationId: "loc-1",
        externalItemId: "3030851",
        normalizedTitle: "wheet parotta (veg gravy)",
        baseNormalizedTitle: "wheet parotta",
      },
    );
    expect(score).toBe(33); // 18 (base title) + 10 (location) + 4 (extId) + 1 (mapped)
  });
});

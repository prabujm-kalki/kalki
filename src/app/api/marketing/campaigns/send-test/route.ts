import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { whatsappTemplates, customers, locations } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { sendWhatsAppTemplate, type TemplateHeaderMedia } from "@/lib/whatsapp";
import {
  extractTemplateSchema,
  legacyParamsToBindings,
  resolveParamBindings,
  validateTemplatePayload,
  type TemplateParamBinding,
} from "@/domains/marketing/templateParams";

/**
 * POST /api/marketing/campaigns/send-test
 * Sends a single pre-flight test WhatsApp template message using the exact
 * campaign payload builder & validator without creating a campaign ledger entry.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      organizationId,
      locationId,
      testPhone,
      templateName,
      templateLanguage = "en",
      paramMappings,
      templateParams = [],
      headerMediaType = null,
      headerMediaId = null,
      headerMediaUrl = null,
    } = body;

    if (!organizationId || !testPhone || !templateName) {
      return NextResponse.json(
        { error: "organizationId, testPhone, and templateName are required." },
        { status: 400 }
      );
    }

    const cleanPhone = String(testPhone).trim().replace(/\D/g, "");
    if (cleanPhone.length < 10) {
      return NextResponse.json(
        { error: "Please enter a valid 10+ digit test phone number." },
        { status: 400 }
      );
    }

    // 1. Validate against synced WhatsApp template metadata if available
    const [exactTemplate] = await db
      .select({
        variableCount: whatsappTemplates.variableCount,
        headerType: whatsappTemplates.headerType,
        headerText: whatsappTemplates.headerText,
        bodyText: whatsappTemplates.bodyText,
        components: whatsappTemplates.components,
      })
      .from(whatsappTemplates)
      .where(
        and(
          eq(whatsappTemplates.organizationId, organizationId),
          eq(whatsappTemplates.name, templateName),
          eq(whatsappTemplates.language, templateLanguage)
        )
      )
      .limit(1);

    const matchedTemplate =
      exactTemplate ||
      (
        await db
          .select({
            variableCount: whatsappTemplates.variableCount,
            headerType: whatsappTemplates.headerType,
            headerText: whatsappTemplates.headerText,
            bodyText: whatsappTemplates.bodyText,
            components: whatsappTemplates.components,
          })
          .from(whatsappTemplates)
          .where(
            and(
              eq(whatsappTemplates.organizationId, organizationId),
              eq(whatsappTemplates.name, templateName)
            )
          )
          .limit(1)
      )[0];

    let normalizedBindings: TemplateParamBinding[] =
      Array.isArray(paramMappings) && paramMappings.length > 0
        ? paramMappings
        : legacyParamsToBindings(
            Array.isArray(templateParams)
              ? templateParams.map((p: any) => String(p ?? "").trim()).filter(Boolean)
              : []
          );

    if (matchedTemplate) {
      const schema = extractTemplateSchema(matchedTemplate);
      const validation = validateTemplatePayload({
        templateName,
        schema,
        bindings: paramMappings,
        legacyParams: templateParams,
        headerMediaType,
        headerMediaId,
        headerMediaUrl,
      });

      if (!validation.valid) {
        return NextResponse.json({ error: validation.error }, { status: 400 });
      }
      normalizedBindings = validation.normalizedBindings;
    }

    // 2. Resolve CRM customer name (if phone matches) and location name
    let customerName: string | undefined;
    const orgCustomers = await db
      .select({ name: customers.name, phone: customers.phone })
      .from(customers)
      .where(eq(customers.organizationId, organizationId));

    const last10 = cleanPhone.slice(-10);
    const matchedCust = orgCustomers.find(
      (c) => c.phone && c.phone.replace(/\D/g, "").slice(-10) === last10
    );
    if (matchedCust?.name) {
      customerName = matchedCust.name;
    }

    let locationName: string | undefined;
    if (locationId && locationId !== "ALL") {
      const [loc] = await db
        .select({ name: locations.name })
        .from(locations)
        .where(eq(locations.id, locationId))
        .limit(1);
      locationName = loc?.name || undefined;
    }

    const resolved =
      templateName === "hello_world"
        ? { headerTextParams: [], bodyParams: [], buttonParams: [] }
        : resolveParamBindings(normalizedBindings, {
            customerName,
            customerPhone: cleanPhone,
            locationName,
          });

    const headerMedia: TemplateHeaderMedia | undefined =
      headerMediaType && headerMediaType !== "NONE" && (headerMediaId || headerMediaUrl)
        ? {
            type: headerMediaType as "IMAGE" | "VIDEO" | "DOCUMENT",
            mediaId: headerMediaId || undefined,
            link: !headerMediaId ? headerMediaUrl || undefined : undefined,
          }
        : undefined;

    const res = await sendWhatsAppTemplate(
      cleanPhone,
      templateName,
      resolved.bodyParams,
      organizationId,
      templateLanguage,
      headerMedia,
      {
        headerTextParams: resolved.headerTextParams,
        buttonParams: resolved.buttonParams,
      }
    );

    if (!res.success) {
      return NextResponse.json(
        { error: res.error || "Meta WhatsApp rejected the test message." },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      messageId: res.messageId,
      message: `Test message sent to ${cleanPhone}!`,
    });
  } catch (err: any) {
    console.error("[Send Test Campaign API Error]:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to send test message" },
      { status: 500 }
    );
  }
}

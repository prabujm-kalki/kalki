export type TemplateParamSource =
  | "customer.name"
  | "customer.firstName"
  | "customer.phone"
  | "location.name"
  | "static";

export type TemplateParamComponent = "HEADER" | "BODY" | "BUTTON";

export interface TemplateParamBinding {
  slot: number; // 1-based placeholder index ({{1}}, {{2}}, ...)
  component: TemplateParamComponent;
  buttonIndex?: number; // 0-based index in Meta BUTTONS component
  buttonSubType?: "url" | "copy_code";
  source: TemplateParamSource;
  value?: string;
  fallback?: string;
}

export interface TemplateSchemaSlot {
  slot: number;
  component: TemplateParamComponent;
  buttonIndex?: number;
  buttonSubType?: "url" | "copy_code";
  label: string;
}

export interface ExtractedTemplateSchema {
  headerType: "NONE" | "TEXT" | "IMAGE" | "VIDEO" | "DOCUMENT" | "LOCATION";
  headerText: string | null;
  bodyText: string;
  headerVariableCount: number;
  bodyVariableCount: number;
  buttonVariableCount: number;
  slots: TemplateSchemaSlot[];
}

export interface TemplateResolutionContext {
  customerName?: string | null;
  customerPhone?: string | null;
  locationName?: string | null;
}

export interface ResolvedTemplateParams {
  headerTextParams: string[];
  bodyParams: string[];
  buttonParams: Array<{
    index: number;
    subType: "url" | "copy_code";
    text: string;
  }>;
}

function extractPlaceholderIndices(text?: string | null): number[] {
  if (!text) return [];
  const matches = text.match(/\{\{(\d+)\}\}/g);
  if (!matches) return [];
  const max = matches.reduce((acc, m) => {
    const num = parseInt(m.replace(/[^\d]/g, ""), 10);
    return Number.isFinite(num) && num > acc ? num : acc;
  }, 0);
  return Array.from({ length: max }, (_, i) => i + 1);
}

/**
 * Extracts a normalized parameter schema from either Meta's raw `components`
 * array or fallback columns (`headerType`, `headerText`, `bodyText`, `variableCount`).
 */
export function extractTemplateSchema(template: {
  bodyText?: string | null;
  headerType?: string | null;
  headerText?: string | null;
  variableCount?: number | null;
  components?: any[] | null;
}): ExtractedTemplateSchema {
  const components = Array.isArray(template.components) ? template.components : [];
  const headerComp = components.find((c) => c?.type === "HEADER");
  const bodyComp = components.find((c) => c?.type === "BODY");
  const buttonsComp = components.find((c) => c?.type === "BUTTONS");

  const rawHeaderType = (headerComp?.format || template.headerType || "NONE").toUpperCase();
  const headerType = (
    ["NONE", "TEXT", "IMAGE", "VIDEO", "DOCUMENT", "LOCATION"].includes(rawHeaderType)
      ? rawHeaderType
      : "NONE"
  ) as ExtractedTemplateSchema["headerType"];

  const headerText: string | null = headerComp?.text ?? template.headerText ?? null;
  const bodyText: string = bodyComp?.text ?? template.bodyText ?? "";

  const slots: TemplateSchemaSlot[] = [];

  // 1. Header text variables (only TEXT headers have {{n}} placeholders)
  const headerIndices = headerType === "TEXT" ? extractPlaceholderIndices(headerText) : [];
  for (const slot of headerIndices) {
    slots.push({
      slot,
      component: "HEADER",
      label: `Header {{${slot}}}`,
    });
  }

  // 2. Body variables
  const parsedBodyIndices = extractPlaceholderIndices(bodyText);
  const bodyCount =
    parsedBodyIndices.length > 0
      ? parsedBodyIndices.length
      : Math.max(0, template.variableCount ?? 0);
  for (let i = 1; i <= bodyCount; i++) {
    slots.push({
      slot: i,
      component: "BODY",
      label: `Body {{${i}}}`,
    });
  }

  // 3. Button variables (dynamic URL suffix {{1}} or COPY_CODE coupon)
  let buttonVariableCount = 0;
  const buttonsList = Array.isArray(buttonsComp?.buttons) ? buttonsComp.buttons : [];
  buttonsList.forEach((btn: any, index: number) => {
    const btnType = String(btn?.type || "").toUpperCase();
    if (btnType === "URL" && typeof btn?.url === "string" && /\{\{\d+\}\}/.test(btn.url)) {
      buttonVariableCount++;
      slots.push({
        slot: 1,
        component: "BUTTON",
        buttonIndex: index,
        buttonSubType: "url",
        label: `Button "${btn.text || index + 1}" URL {{1}}`,
      });
    } else if (btnType === "COPY_CODE") {
      buttonVariableCount++;
      slots.push({
        slot: 1,
        component: "BUTTON",
        buttonIndex: index,
        buttonSubType: "copy_code",
        label: `Button "${btn.text || "Copy Code"}" Coupon Code`,
      });
    }
  });

  return {
    headerType,
    headerText,
    bodyText,
    headerVariableCount: headerIndices.length,
    bodyVariableCount: bodyCount,
    buttonVariableCount,
    slots,
  };
}

/**
 * Builds default structured bindings from a template schema (or converts legacy string[] params).
 */
export function buildDefaultBindings(
  schema: ExtractedTemplateSchema,
  savedBindings?: TemplateParamBinding[] | null
): TemplateParamBinding[] {
  const saved = Array.isArray(savedBindings) ? savedBindings : [];
  return schema.slots.map((s) => {
    const existing = saved.find(
      (b) =>
        b.component === s.component &&
        b.slot === s.slot &&
        (s.component !== "BUTTON" || b.buttonIndex === s.buttonIndex)
    );
    if (existing) return existing;

    return {
      slot: s.slot,
      component: s.component,
      ...(s.buttonIndex !== undefined ? { buttonIndex: s.buttonIndex } : {}),
      ...(s.buttonSubType ? { buttonSubType: s.buttonSubType } : {}),
      source: "static" as TemplateParamSource,
      value: "",
      fallback: s.component === "BODY" && s.slot === 1 ? "Valued Customer" : "",
    };
  });
}

/**
 * Converts legacy string[] templateParams (e.g. ["{{name}}", "20% OFF"]) into structured bindings.
 */
export function legacyParamsToBindings(params: string[] = []): TemplateParamBinding[] {
  return params.map((raw, idx) => {
    const trimmed = String(raw ?? "").trim();
    if (trimmed === "{{name}}") {
      return {
        slot: idx + 1,
        component: "BODY",
        source: "customer.name",
        fallback: "Valued Customer",
      };
    }
    if (trimmed === "{{firstName}}") {
      return {
        slot: idx + 1,
        component: "BODY",
        source: "customer.firstName",
        fallback: "Valued Customer",
      };
    }
    if (trimmed === "{{location}}") {
      return {
        slot: idx + 1,
        component: "BODY",
        source: "location.name",
        fallback: "our store",
      };
    }
    return {
      slot: idx + 1,
      component: "BODY",
      source: "static",
      value: trimmed,
    };
  });
}

function sanitizeCustomerName(raw?: string | null): string {
  const trimmed = raw?.trim() || "";
  if (!trimmed) return "";
  const lower = trimmed.toLowerCase();
  if (lower === "unknown" || lower === "customer" || lower === "walk-in" || lower === "guest" || lower === "n/a") {
    return "";
  }
  // Treat phone-like strings or strings with no letters as missing names so fallback is used
  if (/^\+?[\d\s\-().]{5,}$/.test(trimmed) || !/\p{L}/u.test(trimmed)) {
    return "";
  }
  return trimmed;
}

function resolveSingleBinding(
  binding: TemplateParamBinding,
  ctx: TemplateResolutionContext
): string {
  const fullName = sanitizeCustomerName(ctx.customerName);
  const firstName = fullName ? fullName.split(/\s+/)[0] : "";
  const phone = ctx.customerPhone?.trim() || "";
  const locationName = ctx.locationName?.trim() || "";

  switch (binding.source) {
    case "customer.name":
      return fullName || binding.fallback?.trim() || "Valued Customer";
    case "customer.firstName":
      return firstName || binding.fallback?.trim() || "Valued Customer";
    case "customer.phone":
      return phone || binding.fallback?.trim() || "";
    case "location.name":
      return locationName || binding.fallback?.trim() || "our store";
    case "static":
    default:
      return binding.value?.trim() || binding.fallback?.trim() || "";
  }
}

/**
 * Resolves structured TemplateParamBindings into Meta-ready header, body, and button parameter arrays.
 */
export function resolveParamBindings(
  bindings: TemplateParamBinding[],
  ctx: TemplateResolutionContext
): ResolvedTemplateParams {
  const headerTextParams = bindings
    .filter((b) => b.component === "HEADER")
    .sort((a, b) => a.slot - b.slot)
    .map((b) => resolveSingleBinding(b, ctx));

  const bodyParams = bindings
    .filter((b) => b.component === "BODY")
    .sort((a, b) => a.slot - b.slot)
    .map((b) => resolveSingleBinding(b, ctx));

  const buttonParams = bindings
    .filter((b) => b.component === "BUTTON" && b.buttonIndex !== undefined)
    .sort((a, b) => (a.buttonIndex ?? 0) - (b.buttonIndex ?? 0))
    .map((b) => ({
      index: b.buttonIndex!,
      subType: b.buttonSubType || "url",
      text: resolveSingleBinding(b, ctx),
    }));

  return { headerTextParams, bodyParams, buttonParams };
}

/**
 * Validates that provided bindings/params and header media satisfy the template schema.
 */
export function validateTemplatePayload(input: {
  templateName: string;
  schema: ExtractedTemplateSchema;
  bindings?: TemplateParamBinding[] | null;
  legacyParams?: string[] | null;
  headerMediaType?: string | null;
  headerMediaId?: string | null;
  headerMediaUrl?: string | null;
}): { valid: true; normalizedBindings: TemplateParamBinding[] } | { valid: false; error: string } {
  const { templateName, schema, bindings, legacyParams, headerMediaType, headerMediaId, headerMediaUrl } = input;

  const effectiveBindings: TemplateParamBinding[] =
    Array.isArray(bindings) && bindings.length > 0
      ? bindings
      : Array.isArray(legacyParams) && legacyParams.length > 0
      ? legacyParamsToBindings(legacyParams.map((p) => String(p ?? "").trim()).filter(Boolean))
      : [];

  // Validate required media header
  if (["IMAGE", "VIDEO", "DOCUMENT"].includes(schema.headerType)) {
    if (headerMediaType && headerMediaType !== schema.headerType) {
      return {
        valid: false,
        error: `Template "${templateName}" requires a ${schema.headerType} header, but ${headerMediaType} was selected.`,
      };
    }
    if (!headerMediaId && !headerMediaUrl?.trim()) {
      return {
        valid: false,
        error: `Template "${templateName}" requires a ${schema.headerType} header. Please upload a file or provide a public HTTPS URL.`,
      };
    }
  }

  // Validate every required slot
  if (schema.slots.length === 0) {
    if (effectiveBindings.length > 0) {
      return {
        valid: false,
        error: `Template "${templateName}" does not accept variable parameters, but ${effectiveBindings.length} were provided.`,
      };
    }
    return { valid: true, normalizedBindings: [] };
  }

  for (const slot of schema.slots) {
    const match = effectiveBindings.find(
      (b) =>
        b.component === slot.component &&
        b.slot === slot.slot &&
        (slot.component !== "BUTTON" || b.buttonIndex === slot.buttonIndex)
    );
    if (!match) {
      return {
        valid: false,
        error: `Template "${templateName}" requires ${schema.slots.length} parameter(s) (missing ${slot.label}).`,
      };
    }
    if (match.source === "static" && !match.value?.trim()) {
      return {
        valid: false,
        error: `Please provide a value for ${slot.label} in template "${templateName}".`,
      };
    }
  }

  return { valid: true, normalizedBindings: effectiveBindings };
}

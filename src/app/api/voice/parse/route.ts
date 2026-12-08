import { NextRequest, NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { getGeminiClient, DEFAULT_GEMINI_MODEL } from "@/lib/gemini";

interface VoiceParseRequest {
  transcript: string;
  organizationId?: string;
  locationId?: string;
  permissions?: string[];
  isOwner?: boolean;
}

const MODULE_ROUTES: Record<string, string> = {
  events: "/events",
  purchase_order: "/purchasing/purchase-orders/create",
  tasks: "/tasks",
};

function checkModulePermission(
  moduleKey: string,
  isOwner: boolean,
  permissions: string[]
): boolean {
  if (isOwner) return true;
  if (moduleKey === "purchase_order") {
    return permissions.includes("purchasing.create_po:create");
  }
  if (moduleKey === "events") {
    // Allow if user has any events create/manage permission, or if no granular events perms are configured
    const hasEventsPerms = permissions.some((p) => p.startsWith("events"));
    return !hasEventsPerms || permissions.some((p) => p.startsWith("events") && (p.includes("create") || p.includes("manage")));
  }
  if (moduleKey === "tasks") {
    const hasTaskPerms = permissions.some((p) => p.startsWith("tasks"));
    return !hasTaskPerms || permissions.some((p) => p.startsWith("tasks") && (p.includes("create") || p.includes("manage")));
  }
  return false;
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await req.json()) as VoiceParseRequest;
    const transcript = body.transcript?.trim();
    if (!transcript) {
      return NextResponse.json({ error: "Transcript is required" }, { status: 400 });
    }

    const ai = getGeminiClient();
    const todayIso = new Date().toISOString().split("T")[0];

    const prompt = `You are a voice-command parser for Kalki BOS (Business Operating System).
Today's date is ${todayIso}.
Active organizationId: ${body.organizationId || "default"}, locationId: ${body.locationId || "default"}.

Classify the user's spoken command into one of these 3 CREATE modules:
1. "events" — Hall booking, function order, engagement, wedding, party, inquiry, reservation.
   Extract fields:
   - date (YYYY-MM-DD)
   - hallName (string, e.g. "Main Hall")
   - pax (number of guests)
   - eventType (string, e.g. "Engagement", "Wedding")
   - status ("Inquiry" or "Confirmed")
   - customerName (string)
   - phone (string, digits only if possible)
   - notes (string, optional)
2. "purchase_order" — Create purchase order, PO, order stock/items from a vendor.
   Extract fields:
   - vendorName (string)
   - paymentMethod ("credit" | "cash" | "upi" | "bank_transfer", default "credit")
   - items (array of { itemName: string, quantity: number, unit?: string })
   - notes (string, optional)
3. "tasks" — Create a task, reminder, follow-up, checklist item.
   Extract fields:
   - title (string)
   - dueDate (YYYY-MM-DD, optional)
   - priority ("low" | "medium" | "high", default "medium")
   - assigneeName (string, optional)
   - description (string, optional)
4. "unknown" — If it does not match any of the above.

Return ONLY valid JSON with this exact shape:
{
  "module": "events" | "purchase_order" | "tasks" | "unknown",
  "fields": { ... },
  "missingFields": ["field1", ...],
  "summary": "Short 1-sentence confirmation summary"
}

User spoken command:
"${transcript}"`;

    const response = await ai.models.generateContent({
      model: DEFAULT_GEMINI_MODEL,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      },
    });

    const rawText = response.text || "{}";
    const parsed = JSON.parse(rawText) as {
      module: "events" | "purchase_order" | "tasks" | "unknown";
      fields?: Record<string, unknown>;
      missingFields?: string[];
      summary?: string;
    };

    if (!parsed.module || parsed.module === "unknown" || !MODULE_ROUTES[parsed.module]) {
      return NextResponse.json({
        allowed: false,
        module: "unknown",
        message: "Could not match your command to Hall Bookings, Purchase Orders, or Tasks. Please try again.",
      });
    }

    const isOwner = Boolean(body.isOwner);
    const permissions = Array.isArray(body.permissions) ? body.permissions : [];
    const allowed = checkModulePermission(parsed.module, isOwner, permissions);

    if (!allowed) {
      return NextResponse.json({
        allowed: false,
        module: parsed.module,
        message: `You do not have permission to create in ${parsed.module.replace("_", " ")} for this location.`,
      });
    }

    return NextResponse.json({
      allowed: true,
      module: parsed.module,
      route: MODULE_ROUTES[parsed.module],
      fields: parsed.fields || {},
      missingFields: parsed.missingFields || [],
      summary: parsed.summary || "",
    });
  } catch (err: unknown) {
    console.error("Voice parse error:", err);
    const message = err instanceof Error ? err.message : "Failed to parse voice command";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

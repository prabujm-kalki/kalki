import { db } from "@/db";
import { vendors, businessRoles, taskDefinitions } from "@/db/schema";
import { eq, and, notInArray, or, isNull } from "drizzle-orm";
import RoutineConfigForm from "./RoutineConfigForm";

export default async function NewSchedulePage({ searchParams }: { searchParams: Promise<{ organizationId?: string; locationId?: string }> }) {
  const resolvedParams = await searchParams;
  const orgId = resolvedParams.organizationId;
  const locId = resolvedParams.locationId;

  // Fetch reference data for the configuration form (only active vendors, scoped to org & location)
  const vendorConditions = [eq(vendors.isActive, true)];
  if (orgId) vendorConditions.push(eq(vendors.organizationId, orgId));
  if (locId) vendorConditions.push(eq(vendors.locationId, locId));
  const allVendors = await db.select().from(vendors).where(and(...vendorConditions));
  const allRoles = orgId
    ? await db
        .select()
        .from(businessRoles)
        .where(
          locId
            ? and(
                eq(businessRoles.organizationId, orgId),
                or(eq(businessRoles.locationId, locId), isNull(businessRoles.locationId))
              )
            : eq(businessRoles.organizationId, orgId)
        )
    : await db.select().from(businessRoles);
  
  const defsConditions = [
    notInArray(taskDefinitions.title, ["Routine Purchase Order", "Perform Daily Stock Assessment"])
  ];
  if (orgId) {
    defsConditions.push(eq(taskDefinitions.organizationId, orgId));
  }

  const allDefs = await db.select({ 
    id: taskDefinitions.id, 
    title: taskDefinitions.title,
    module: taskDefinitions.module,
    completionTimeMins: taskDefinitions.completionTimeMins,
  })
    .from(taskDefinitions)
    .where(and(...defsConditions));

  return (
    <div style={{ minHeight: "100vh", backgroundColor: "var(--background-color, #f8fafc)" }}>
      <RoutineConfigForm 
        vendors={allVendors} 
        roles={allRoles} 
        taskDefinitions={allDefs}
      />
    </div>
  );
}

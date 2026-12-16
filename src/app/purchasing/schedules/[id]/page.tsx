import { db } from "@/db";
import { purchaseSchedules, vendors, businessRoles, taskDefinitions } from "@/db/schema";
import { eq, and, notInArray, or, isNull } from "drizzle-orm";
import RoutineConfigForm from "../new/RoutineConfigForm";
import { notFound } from "next/navigation";

export default async function EditSchedulePage({ params }: { params: Promise<{ id: string }> }) {
  const { id: scheduleId } = await params;

  const [schedule] = await db
    .select()
    .from(purchaseSchedules)
    .where(eq(purchaseSchedules.id, scheduleId))
    .limit(1);

  if (!schedule) {
    notFound();
  }

  // Fetch reference data for the configuration form (scoped to schedule's location & active vendors, plus current vendor if inactive)
  const rawVendors = await db
    .select()
    .from(vendors)
    .where(
      and(
        eq(vendors.organizationId, schedule.organizationId),
        eq(vendors.locationId, schedule.locationId),
        or(eq(vendors.isActive, true), eq(vendors.id, schedule.vendorId))
      )
    );
  const allVendors = rawVendors.map((v) =>
    v.isActive ? v : { ...v, name: `${v.name} (Inactive)` }
  );
  const allRoles = await db
    .select()
    .from(businessRoles)
    .where(
      schedule.locationId
        ? and(
            eq(businessRoles.organizationId, schedule.organizationId),
            or(eq(businessRoles.locationId, schedule.locationId), isNull(businessRoles.locationId))
          )
        : eq(businessRoles.organizationId, schedule.organizationId)
    );
  const allDefs = await db.select({ 
    id: taskDefinitions.id, 
    title: taskDefinitions.title,
    module: taskDefinitions.module,
    completionTimeMins: taskDefinitions.completionTimeMins,
  })
    .from(taskDefinitions)
    .where(
      and(
        eq(taskDefinitions.organizationId, schedule.organizationId),
        notInArray(taskDefinitions.title, ["Routine Purchase Order", "Perform Daily Stock Assessment"])
      )
    );

  return (
    <div style={{ minHeight: "100vh", backgroundColor: "var(--background-color, #f8fafc)" }}>
      <RoutineConfigForm 
        vendors={allVendors} 
        roles={allRoles} 
        initialData={schedule}
        taskDefinitions={allDefs}
      />
    </div>
  );
}

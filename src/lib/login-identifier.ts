import { eq, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { authUsers, employees, people } from "@/db/schema";

export type ResolvedLoginIdentifier =
  | { status: "resolved"; email: string }
  | { status: "ambiguous" };

/**
 * Resolves a login identifier submitted to Better Auth's email sign-in endpoint.
 * Supports:
 * 1. Internal `<phone>@kalki.internal` identifiers (passed through).
 * 2. Direct `authUsers.email` matches (case-insensitive).
 * 3. Employee profile `people.email` mapped to the linked `authUsers.email`.
 */
export async function resolveLoginIdentifier(
  rawIdentifier: string,
): Promise<ResolvedLoginIdentifier> {
  const normalized = rawIdentifier.trim().toLowerCase();
  if (!normalized || normalized.endsWith("@kalki.internal")) {
    return { status: "resolved", email: normalized };
  }

  const [directUser] = await db
    .select({ email: authUsers.email })
    .from(authUsers)
    .where(sql`LOWER(TRIM(${authUsers.email})) = ${normalized}`)
    .limit(1);

  if (directUser) {
    return { status: "resolved", email: directUser.email };
  }

  const matchedUsers = await db
    .selectDistinct({ email: authUsers.email })
    .from(people)
    .innerJoin(employees, eq(employees.personId, people.id))
    .innerJoin(authUsers, eq(authUsers.id, employees.userId))
    .where(
      sql`LOWER(TRIM(${people.email})) = ${normalized} AND ${employees.userId} IS NOT NULL`,
    );

  if (matchedUsers.length === 1) {
    return { status: "resolved", email: matchedUsers[0].email };
  }

  if (matchedUsers.length > 1) {
    return { status: "ambiguous" };
  }

  return { status: "resolved", email: normalized };
}

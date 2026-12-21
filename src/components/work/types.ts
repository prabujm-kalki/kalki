export type SessionScope = {
  organizationId: string;
  locationId: string;
  organizationName: string;
  locationName: string;
  organizationCode: string;
  locationCode: string;
  organizationLogoUrl?: string | null;
  permissions: string[];
};

export type SessionContext = {
  user: { id: string; name: string | null; email: string | null; image?: string | null };
  isOwner: boolean;
  isGlobalUser?: boolean;
  scopes: SessionScope[];
};

export type EvidenceMetadata = Record<string, unknown>;

export type AssignedEmployeeView = {
  id: string;
  employeeCode: string;
  locationId: string;
  isActive: boolean;
  person: { displayName: string };
};

export type WorkInstanceView = {
  id: string;
  organizationId: string;
  locationId: string | null;
  state: "SEEN" | "ACKNOWLEDGED" | "COMPLETED" | "VERIFIED";
  assignedEmployeeId: string | null;
  assignedEmployee: AssignedEmployeeView | null;
  sourceReference: string | null;
  sourceMetadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  definitionSnapshot: {
    title?: string;
    description?: string;
    triggerCategory?: string;
    severity?: string | null;
    reminderEscalationStages?: Array<{ stage: string; position: number }>;
  };
  evidenceRequired: boolean;
  verificationRequired: boolean;
  evidencePresence: { id: string; metadata?: EvidenceMetadata; createdAt?: string; updatedAt?: string } | null;
  verificationPresence: { id: string; metadata?: EvidenceMetadata; createdAt?: string; updatedAt?: string } | null;
  allowedNextState: "ACKNOWLEDGED" | "COMPLETED" | "VERIFIED" | null;
  nextTransitionReady: boolean;
};

export const workStates = ["SEEN", "ACKNOWLEDGED", "COMPLETED", "VERIFIED"] as const;

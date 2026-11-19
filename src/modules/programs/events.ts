export interface ProgramCreatedPayload {
  businessId: string;
  programId: string;
  name: string;
  slug: string;
}

export interface ProgramPublishedPayload {
  businessId: string;
  programId: string;
  slug: string;
}

export interface ProgramArchivedPayload {
  businessId: string;
  programId: string;
}

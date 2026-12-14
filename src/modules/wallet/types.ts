export interface WalletClassPayload {
  id: string; // e.g. `${issuerId}.${classPrefix}_${businessId}_${programId}`
  issuerName: string;
  programName: string;
  hexBackgroundColor: string;
  logoUrl?: string;
  homepageUrl?: string;
  reviewStatus?: 'UNDER_REVIEW' | 'APPROVED' | 'DRAFT';
}

export interface WalletObjectPayload {
  id: string; // e.g. `${issuerId}.${classPrefix}_${cardId}`
  classId: string;
  state: 'ACTIVE' | 'COMPLETED' | 'EXPIRED' | 'INACTIVE';
  barcodeValue: string; // card token
  barcodeAltText?: string;
  customerName?: string;
  loyaltyPoints: {
    balance: number;
    label: string;
  };
  secondaryLoyaltyPoints?: {
    balance: number;
    label: string;
  };
}

export interface WalletJwtPayload {
  loyaltyClasses?: WalletClassPayload[];
  loyaltyObjects?: WalletObjectPayload[];
}

export interface WalletMessagePayload {
  id?: string;
  header: string;
  body: string;
  messageType?: 'TEXT' | 'TEXT_AND_NOTIFY';
}

export interface WalletClient {
  createOrUpdateClass(payload: WalletClassPayload): Promise<WalletClassPayload>;
  getClass(classId: string): Promise<WalletClassPayload | null>;
  createOrUpdateObject(payload: WalletObjectPayload): Promise<WalletObjectPayload>;
  getObject(objectId: string): Promise<WalletObjectPayload | null>;
  patchObject(objectId: string, patch: Partial<WalletObjectPayload>): Promise<WalletObjectPayload>;
  addMessage(
    objectId: string,
    message: WalletMessagePayload,
    options?: { signal?: AbortSignal },
  ): Promise<void>;
  generateSaveLink(payload: WalletJwtPayload): Promise<string>;
}

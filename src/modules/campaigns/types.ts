import type { CampaignSegmentType } from '@/db/schema/campaigns.js';

export interface SegmentRecipient {
  customerId: string;
  name: string;
  phone: string;
  lastVisitAt: Date | null;
  stampsRemaining?: number;
}

export interface CampaignAudiencePreviewResult {
  campaignId: string;
  segmentType: CampaignSegmentType;
  totalCount: number;
  sample: SegmentRecipient[];
}

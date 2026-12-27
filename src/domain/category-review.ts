import {z} from 'zod';

export const category = z.enum(['liked','neutral','disliked']);
export type Category = z.infer<typeof category>;
export type ReviewTarget = {
  viewerId: string; workId: string; editionId: string | null; launchId: string | null;
};
export type VerifyReviewOffer = {
  launchId: string; workId: string; viewerIds: readonly string[];
  /** Caller has checked effective included viewing and measured eligibility. */
  eligible: boolean;
};

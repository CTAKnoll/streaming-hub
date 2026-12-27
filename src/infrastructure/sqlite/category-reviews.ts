import {randomUUID} from 'node:crypto';
import {category, type Category, type ReviewTarget, type VerifyReviewOffer} from '../../domain/category-review';
import type {SqliteDatabase} from './driver';

/** Category-only review. The offer caller verifies effective, included measured viewing. */
export class CategoryReviews {
  constructor(private db: SqliteDatabase, private now: () => number = Date.now) {}

  offer(input: VerifyReviewOffer): string | null {
    return this.db.transaction(() => {
      if (!input.eligible || !input.viewerIds.length || new Set(input.viewerIds).size !== input.viewerIds.length) return null;
      const launch = this.db.prepare(`SELECT 1 FROM launch_session WHERE id=? AND state IN ('completed','failed','interrupted') AND ended_at_ms IS NOT NULL`).get(input.launchId);
      const work = this.db.prepare(`SELECT 1 FROM media_work WHERE id=? AND kind IN ('movie','series')`).get(input.workId);
      if (!launch || !work || this.db.prepare('SELECT 1 FROM review_offer WHERE launch_id=?').get(input.launchId)) return null;
      if (input.viewerIds.some(id => !this.db.prepare('SELECT 1 FROM viewer WHERE id=?').get(id))) return null;
      const id = randomUUID(), at = this.now();
      this.db.prepare(`INSERT INTO review_offer VALUES (?,?,?,?,'offered','category-v1')`).run(id,input.launchId,input.workId,at);
      const insert = this.db.prepare(`INSERT INTO review_milestone(viewer_id,work_id,milestone_key,offer_id,reached_at_ms,status) VALUES (?,?,?,?,?,'offered')`);
      for (const viewer of input.viewerIds) insert.run(viewer,input.workId,`launch:${input.launchId}`,id,at);
      return id;
    }).immediate();
  }

  dismiss(offerId: string): boolean {
    return this.db.transaction(() => {
      const result = this.db.prepare(`UPDATE review_offer SET status='dismissed' WHERE id=? AND status='offered'`).run(offerId);
      if (!result.changes) return false;
      this.db.prepare(`UPDATE review_milestone SET status='dismissed' WHERE offer_id=? AND status='offered'`).run(offerId);
      return true;
    }).immediate();
  }

  rate(target: ReviewTarget, input: Category, offerId?: string): string {
    return this.db.transaction(() => {
      const value = category.parse(input);
      if (!this.db.prepare('SELECT 1 FROM viewer WHERE id=?').get(target.viewerId)) throw new Error('Unknown viewer');
      if (!this.db.prepare(`SELECT 1 FROM media_work WHERE id=? AND kind IN ('movie','series')`).get(target.workId)) throw new Error('Invalid review work');
      if (target.editionId && !this.db.prepare('SELECT 1 FROM media_edition WHERE id=? AND work_id=?').get(target.editionId,target.workId)) throw new Error('Edition does not belong to work');
      if (target.launchId && !this.db.prepare('SELECT 1 FROM launch_session WHERE id=?').get(target.launchId)) throw new Error('Unknown launch');
      if (offerId !== undefined) {
        const offer = this.db.prepare(`SELECT 1 FROM review_offer o JOIN review_milestone m ON m.offer_id=o.id
          WHERE o.id=? AND o.status='offered' AND o.work_id=? AND o.launch_id=? AND m.viewer_id=? AND m.work_id=o.work_id AND m.status='offered'`).get(offerId,target.workId,target.launchId,target.viewerId);
        if (!offer) throw new Error('Viewer or target is not eligible for this offer');
        if (target.editionId && !this.db.prepare(`SELECT 1 FROM viewing_session v JOIN provider_media_mapping m ON m.source_media_id=v.source_media_id
          WHERE v.launch_id=? AND m.work_id=? AND m.edition_id=? AND m.resolution_status='resolved'
          AND m.ledger_seq=(SELECT max(x.ledger_seq) FROM provider_media_mapping x WHERE x.source_media_id=m.source_media_id)`).get(target.launchId,target.workId,target.editionId)) throw new Error('Edition not observed in launch');
      }
      const session = randomUUID(), event = randomUUID(), at = this.now();
      const context = JSON.stringify({initiation: offerId === undefined ? 'manual' : 'automatic', progress: null, launchId: target.launchId});
      this.db.prepare(`INSERT INTO review_session(id,viewer_id,work_id,edition_id,offer_id,launch_id,initiation,context_json,started_at_ms,finished_at_ms,status)
        VALUES (?,?,?,?,?,?,?,?,?,?,'completed')`).run(session,target.viewerId,target.workId,target.editionId,offerId ?? null,target.launchId,offerId === undefined ? 'manual' : 'automatic',context,at,at);
      this.db.prepare(`INSERT INTO rating_event(id,review_session_id,viewer_id,work_id,edition_id,category,occurred_at_ms,context_json) VALUES (?,?,?,?,?,?,?,?)`).run(event,session,target.viewerId,target.workId,target.editionId,value,at,context);
      if (offerId !== undefined) this.db.prepare(`UPDATE review_milestone SET status='reviewed' WHERE offer_id=? AND viewer_id=? AND status='offered'`).run(offerId,target.viewerId);
      return event;
    }).immediate();
  }
}

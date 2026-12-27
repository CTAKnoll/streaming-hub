import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {recordingPermission, type RecordingPermission} from '../../domain/observation';
import type {VerifiedSource} from '../observation/bridge';
import type {SqliteDatabase} from './driver';
import {immediateTransaction} from './database';

const settingKey = 'observation.recording.v1';
const policySchema = z.strictObject({
  global: recordingPermission,
  services: z.record(z.string(), recordingPermission),
});
export type RecordingPolicyState = z.infer<typeof policySchema>;
const disabled = {enabled: false, revision: 'never-enabled'} as const;

export class ObservationPolicy {
  constructor(private readonly db: SqliteDatabase, private readonly now = Date.now) {}
  read(): RecordingPolicyState {
    const row = this.db.prepare('SELECT value_json FROM app_setting WHERE key=?').get(settingKey);
    return row ? policySchema.parse(JSON.parse(String(row.value_json))) :
      {global: disabled, services: {}};
  }
  forService(serviceId: string): RecordingPermission {
    const state = this.read();
    const service = Object.hasOwn(state.services, serviceId) ? state.services[serviceId] : disabled;
    return {enabled: state.global.enabled && service.enabled,
      revision: `${state.global.revision}:${service.revision}`};
  }
  replace(global: boolean, services: Readonly<Record<string, boolean>>): void {
    const serviceEntries = Object.entries(services);
    immediateTransaction(this.db, () => {
      for (const [id] of serviceEntries) {
        if (!this.db.prepare('SELECT 1 FROM service WHERE id=?').get(id)) throw new Error('Unknown recording service');
      }
      // Also used at restore. Never authorize a batch from a prior policy window.
      const next = policySchema.parse({
        global: {enabled: global, revision: randomUUID()},
        services: Object.fromEntries(serviceEntries.map(([id, enabled]) => [id, {enabled, revision: randomUUID()}])),
      });
      this.db.prepare(`INSERT INTO app_setting VALUES (?,?,?) ON CONFLICT(key)
        DO UPDATE SET value_json=excluded.value_json, updated_at_ms=excluded.updated_at_ms`)
        .run(settingKey, JSON.stringify(next), this.now());
    });
  }
}

export function authorizedSource(db: SqliteDatabase, id: string) {
  const row = db.prepare(`SELECT s.id,s.service_id,s.service_profile_id,s.source_kind
    FROM observation_source s JOIN service v ON v.id=s.service_id
    LEFT JOIN service_profile_reference p ON p.id=s.service_profile_id
    WHERE s.id=? AND s.revoked_at_ms IS NULL AND v.enabled=1
      AND (s.service_profile_id IS NULL OR (p.service_id=s.service_id AND p.enabled=1))`).get(id);
  return row ? {
    id: String(row.id), serviceId: String(row.service_id),
    profileId: row.service_profile_id === null ? null : String(row.service_profile_id),
    kind: String(row.source_kind),
  } : null;
}

type Offer = {sourceId: string; launchId: string; target: string; deadline: number};
const claimLifetime = 30_000;
const bindingLifetime = 24 * 60 * 60_000;
export class LaunchBindings {
  private readonly offers = new Map<string, Offer>();
  constructor(private readonly db: SqliteDatabase, private readonly now = Date.now) {}
  /** Main-only. Caller must supply a target selected through the validated launch path. */
  offer(sourceId: string, launchId: string, target: string): string {
    const url = new URL(target);
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid offer target');
    for (const [nonce, offer] of this.offers) if (offer.deadline <= this.now()) this.offers.delete(nonce);
    if (this.offers.size >= 16) throw new Error('Too many pending claims');
    const nonce = randomUUID();
    this.offers.set(nonce, {sourceId, launchId, target, deadline: this.now() + claimLifetime});
    return nonce;
  }
  claim(source: VerifiedSource, input: {nonce: string; bindingId: string; streamKey: string}): {target: string} | null {
    const offer = this.offers.get(input.nonce);
    if (!offer || offer.sourceId !== source.sourceId || offer.deadline <= this.now()) return null;
    const target = immediateTransaction(this.db, () => {
      const identity = authorizedSource(this.db, source.sourceId);
      if (!identity?.profileId || identity.kind !== 'extension') return null;
      const launch = this.db.prepare(`SELECT id FROM launch_session WHERE id=? AND service_id=?
        AND service_profile_id=? AND state IN ('preparing','waiting_window','active')`)
        .get(offer.launchId, identity.serviceId, identity.profileId);
      if (!launch) return null;
      if (this.db.prepare('SELECT 1 FROM source_stream WHERE source_id=? AND external_stream_key=?')
        .get(source.sourceId, input.streamKey)) return null;
      const now = this.now();
      const result = this.db.prepare(`INSERT INTO observation_binding VALUES (?,?,?,?,?,?)
        ON CONFLICT DO NOTHING`).run(input.bindingId, source.sourceId, offer.launchId, input.streamKey, now, now + bindingLifetime);
      return result.changes === 1 ? {target: offer.target} : null;
    });
    if (target) this.offers.delete(input.nonce);
    return target;
  }
  lookup(sourceId: string, bindingId: string, streamKey: string, occurredAtMs: number) {
    return this.db.prepare(`SELECT b.source_id,b.stream_key,l.id,l.initial_viewer_set_id
      FROM observation_binding b JOIN launch_session l ON l.id=b.launch_id
      JOIN observation_source s ON s.id=b.source_id WHERE b.id=? AND (
        b.source_id<>? OR (b.stream_key=? AND s.service_id=l.service_id AND s.service_profile_id=l.service_profile_id
          AND ?>=b.verified_at_ms AND ?<b.expires_at_ms AND (l.ended_at_ms IS NULL OR ?<=l.ended_at_ms)))`)
      .get(bindingId, sourceId, streamKey, occurredAtMs, occurredAtMs, occurredAtMs);
  }
}

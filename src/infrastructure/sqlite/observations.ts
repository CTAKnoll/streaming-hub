import {createHash, randomUUID} from 'node:crypto';
import type {BridgeApplication, VerifiedSource} from '../observation/bridge';
import {wireEvent, type EventAck, type ValidBatch, type WireEvent, type EvidenceAnchor} from '../../domain/observation';
import {deriveIntervals} from '../../domain/played-time';
import {confirmPosition} from '../../domain/confirmation';
import {immediateTransaction} from './database';
import type {SqliteDatabase} from './driver';
import {ObservationPolicy, LaunchBindings, authorizedSource} from './observation-policy';
import {resolveSource, type MediaTarget} from './media-resolution';
import {compareTargets, pointer, writePointer, type PointerCause} from './pointer-writer';
import {assignment, type EventContext} from './corrections';

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value).filter(([, v]) => v !== undefined).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}
const asText = (value: unknown) => typeof value === 'string' ? value : null;
const rejection = (eventId: string, code: 'UNAUTHORIZED' | 'RECORDING_DISABLED' | 'CONFLICT'): EventAck =>
  ({eventId, result: 'rejected-permanent', code});
type Source = NonNullable<ReturnType<typeof authorizedSource>>;

export function effectiveTrace(db: SqliteDatabase, streamId: string, asOfMs: number, limit = -1) {
  const rows = db.prepare(`SELECT e.payload_json,e.source_media_id,e.viewing_session_id,
      v.launch_id,v.default_viewer_set_id,seg.viewing_session_id IS NOT NULL AS stable
    FROM playback_event e JOIN viewing_session v ON v.id=e.viewing_session_id
    LEFT JOIN observation_segment seg ON seg.viewing_session_id=v.id
    WHERE e.source_stream_id=? AND e.received_at_ms<=? ORDER BY e.source_sequence DESC LIMIT ?`)
    .all(streamId,asOfMs,limit).reverse();
  let previous: {event: WireEvent; mediaId: string | null; segmentId: string; launchId: string | null} | null = null;
  return rows.map(row => {
    const event = wireEvent.parse(JSON.parse(String(row.payload_json)));
    const launchId = asText(row.launch_id);
    const contiguous: boolean = previous !== null && previous.event.sequence + 1 === event.sequence &&
      previous.launchId === launchId && previous.event.type !== 'STREAM_CLOSED' && previous.event.type !== 'ENDED' &&
      previous.event.clockEpoch === event.clockEpoch && event.clockEpoch !== null;
    let mediaId = asText(row.source_media_id);
    let segmentId = String(row.viewing_session_id);
    if (!row.stable && event.type !== 'MEDIA_CHANGED' && contiguous && previous) {
      if (mediaId === null) mediaId = previous.mediaId;
      if (mediaId && mediaId === previous.mediaId) segmentId = previous.segmentId;
    }
    if (row.stable && !mediaId && contiguous && previous?.segmentId === segmentId) mediaId = previous.mediaId;
    const context: EventContext = {eventId: event.eventId, streamId, sequence: event.sequence,
      viewingId: row.stable ? segmentId : null, launchId,
      viewerSetId: asText(row.default_viewer_set_id)};
    const resolution = mediaId ? resolveSource(db,mediaId,asOfMs) : null;
    const effective = assignment(db,context);
    // A scoped gap/unknown media for an unstamped event never becomes viewing credit by proximity alone.
    const anchor: EvidenceAnchor = {event,segmentId,timelineId: resolution?.timelineId ?? null,
      assignment: {viewerSetId: mediaId ? effective.viewerSetId : null, included: effective.included}};
    previous = {event,mediaId,segmentId,launchId};
    return {anchor,context,resolution};
  });
}

export class Observations implements BridgeApplication {
  readonly policy: ObservationPolicy;
  readonly bindings: LaunchBindings;
  constructor(private readonly db: SqliteDatabase, private readonly now = Date.now,
    private readonly beforeCommit?: (event: WireEvent) => void) {
    this.policy = new ObservationPolicy(db,now);
    this.bindings = new LaunchBindings(db,now);
  }
  isAuthorized(sourceId: string) { return authorizedSource(this.db,sourceId) !== null; }
  permission(source: VerifiedSource) {
    const identity = authorizedSource(this.db,source.sourceId);
    return identity ? this.policy.forService(identity.serviceId) : {enabled:false,revision:'disabled'};
  }
  claim(source: VerifiedSource, request: Parameters<LaunchBindings['claim']>[1]) {
    return this.bindings.claim(source,request);
  }
  async accept(source: VerifiedSource, batch: ValidBatch): Promise<readonly EventAck[]> {
    return batch.events.map(event => {
      const parsed = wireEvent.safeParse(event);
      if (!parsed.success) return {eventId:null,result:'rejected-permanent',code:'INVALID_INPUT'};
      try {
        return immediateTransaction(this.db, () => this.insert(source, batch.recordingRevision, parsed.data));
      } catch {
        return {eventId:event.eventId,result:'retryable',code:'UNAVAILABLE'};
      }
    });
  }
  private insert(source: VerifiedSource, revision: string, event: WireEvent): EventAck {
    const db = this.db, now = this.now(), eventId = event.eventId;
    const identity = authorizedSource(db,source.sourceId);
    if (!identity) return rejection(eventId,'UNAUTHORIZED');
    const payload = canonical(event);
    const digest = createHash('sha256').update(payload).digest('hex');
    const duplicate = db.prepare(`SELECT e.accepted_payload_digest,e.source_sequence,s.source_id,s.external_stream_key
      FROM playback_event e JOIN source_stream s ON s.id=e.source_stream_id WHERE e.event_id=?`).get(eventId);
    if (duplicate) {
      return duplicate.source_id === identity.id && duplicate.external_stream_key === event.streamKey &&
        duplicate.source_sequence === event.sequence && duplicate.accepted_payload_digest === digest
        ? {eventId,result:'duplicate-identical'} : rejection(eventId,'CONFLICT');
    }
    const policy = this.policy.forService(identity.serviceId);
    if (!policy.enabled || policy.revision !== revision) return rejection(eventId,'RECORDING_DISABLED');
    const bound = event.launchBindingId ? this.bindings.lookup(identity.id,event.launchBindingId,event.streamKey,event.occurredAtMs) : null;
    if (bound && bound.source_id !== identity.id) return rejection(eventId,'UNAUTHORIZED');
    const launchId = asText(bound?.id), setId = asText(bound?.initial_viewer_set_id);
    const existing = db.prepare('SELECT id FROM source_stream WHERE source_id=? AND external_stream_key=?')
      .get(identity.id,event.streamKey);
    const streamId = existing ? String(existing.id) : randomUUID();
    if (existing && db.prepare('SELECT 1 FROM playback_event WHERE source_stream_id=? AND source_sequence=?')
      .get(streamId,event.sequence)) return rejection(eventId,'CONFLICT');
    const stableKey = event.segmentKey ? `${launchId ?? 'unknown'}:${event.segmentKey}` : null;
    const stable = stableKey ? db.prepare(`SELECT v.id,m.source_media_key,m.media_kind_hint FROM observation_segment seg
      JOIN viewing_session v ON v.id=seg.viewing_session_id LEFT JOIN source_media m ON m.id=v.source_media_id
      WHERE seg.source_stream_id=? AND seg.external_segment_key=?`).get(streamId,stableKey) : null;
    if (stable?.source_media_key && event.sourceMedia &&
      (stable.source_media_key !== event.sourceMedia.key || (stable.media_kind_hint !== 'unknown' &&
        event.sourceMedia.kind !== 'unknown' && stable.media_kind_hint !== event.sourceMedia.kind))) {
      return rejection(eventId,'CONFLICT');
    }
    if (!existing) db.prepare('INSERT INTO source_stream VALUES (?,?,?,?)').run(streamId,identity.id,event.streamKey,now);
    const mediaId = this.media(identity,event,now);
    let sessionId = asText(stable?.id);
    const adjacent = db.prepare(`SELECT e.source_sequence,e.event_type,e.source_media_id,v.id,v.launch_id
      FROM playback_event e JOIN viewing_session v ON v.id=e.viewing_session_id
      WHERE e.source_stream_id=? AND e.source_sequence<? ORDER BY e.source_sequence DESC LIMIT 1`)
      .get(streamId,event.sequence);
    if (!stableKey && mediaId && adjacent?.source_sequence === event.sequence-1 && adjacent.source_media_id === mediaId &&
        adjacent.launch_id === launchId && !['ENDED','STREAM_CLOSED'].includes(String(adjacent.event_type)) &&
        event.type !== 'MEDIA_CHANGED') sessionId = String(adjacent.id);
    if (!sessionId) {
      sessionId = randomUUID();
      db.prepare(`INSERT INTO viewing_session(id,source_stream_id,segment_number,launch_id,source_media_id,
        default_viewer_set_id,association_provenance_json,start_sequence,started_at_ms,lifecycle_status)
        VALUES (?,?,(SELECT COALESCE(MAX(segment_number)+1,0) FROM viewing_session WHERE source_stream_id=?),
          ?,?,?,?,?,?,'observing')`).run(sessionId,streamId,streamId,launchId,mediaId,setId,
        JSON.stringify({association: launchId ? 'verified_claim' : 'unknown'}),event.sequence,event.occurredAtMs);
      if (stableKey) db.prepare('INSERT INTO observation_segment VALUES (?,?,?)').run(streamId,stableKey,sessionId);
    } else {
      db.prepare(`UPDATE viewing_session SET source_media_id=COALESCE(source_media_id,?),
        start_sequence=MIN(start_sequence,?),started_at_ms=MIN(started_at_ms,?) WHERE id=?`)
        .run(mediaId,event.sequence,event.occurredAtMs,sessionId);
    }
    const p = event.payload;
    db.prepare(`INSERT INTO playback_event(event_id,protocol_version,source_stream_id,source_sequence,viewing_session_id,
      source_media_id,occurred_at_ms,received_at_ms,clock_epoch,monotonic_ms,event_type,position_ms,runtime_ms,rate,
      player_state,foreground_state,payload_json,accepted_payload_digest,provenance_json)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(eventId,event.protocolVersion,streamId,event.sequence,
      sessionId,mediaId,event.occurredAtMs,now,event.clockEpoch,event.monotonicMs,event.type,p.positionMs,p.runtimeMs,
      p.rate,p.state,p.foreground,payload,digest,JSON.stringify({kind:identity.kind,association:launchId?'verified_claim':'unknown'}));
    if (event.type === 'ENDED' || event.type === 'STREAM_CLOSED') {
      db.prepare(`UPDATE viewing_session SET lifecycle_status=?,ended_at_ms=MAX(started_at_ms,?) WHERE id=?`)
        .run(event.type === 'ENDED' ? 'ended' : 'closed',event.occurredAtMs,sessionId);
    }
    // Late records improve historical evidence, never replay obsolete pointer intent.
    if (!db.prepare('SELECT 1 FROM playback_event WHERE source_stream_id=? AND source_sequence>?')
      .get(streamId,event.sequence)) this.confirm(streamId,event,now);
    this.beforeCommit?.(event);
    return {eventId,result:'accepted'};
  }
  private media(source: Source, event: WireEvent, now: number): string | null {
    if (!event.sourceMedia) return null;
    const ref = event.sourceMedia, scope = source.profileId ?? source.id;
    const db = this.db;
    const row = db.prepare('SELECT id FROM source_media WHERE source_namespace=? AND source_scope_key=? AND source_media_key=?')
      .get(source.serviceId,scope,ref.key);
    if (row) return String(row.id);
    const media = randomUUID(), timeline = randomUUID();
    db.prepare(`INSERT INTO playback_timeline(id,scope_kind,provenance_json,created_at_ms,updated_at_ms)
      VALUES (?,'source_local','{"basis":"source_item"}',?,?)`).run(timeline,now,now);
    db.prepare(`INSERT INTO source_media(id,source_namespace,source_scope_key,source_media_key,service_id,
      media_kind_hint,source_local_timeline_id,created_at_ms) VALUES (?,?,?,?,?,?,?,?)`)
      .run(media,source.serviceId,scope,ref.key,source.serviceId,ref.kind,timeline,now);
    return media;
  }
  private confirm(streamId: string, event: WireEvent, now: number) {
    const trace = effectiveTrace(this.db,streamId,now,256);
    const latest = trace.at(-1);
    const target = latest?.resolution?.target;
    const set = latest?.anchor.assignment.viewerSetId;
    if (!latest || !target || !set || !latest.anchor.assignment.included) return;
    const key = target.scopeWorkId;
    const prior = pointer(this.db,set,key);
    const isObsolete = (old: typeof prior) => old.id !== null && (old.streamId === streamId ?
      Number(old.sequence) >= event.sequence : event.occurredAtMs <= Number(old.occurredAtMs ?? old.committedAtMs));
    if (isObsolete(prior)) return;
    const anchors = trace.map(row => row.anchor).filter(anchor =>
      !prior.id || prior.reason==='confirmed_playback' || prior.reason==='shared_advance' ||
      anchor.event.occurredAtMs>prior.committedAtMs);
    const intervals = deriveIntervals(anchors);
    const result = confirmPosition({anchors,intervals,eventId:event.eventId,viewerSetId:set,
      previousEventId: prior.streamId === streamId && prior.target?.workId === target.workId &&
        prior.target.timelineId === target.timelineId ? asText(prior.eventId) : null});
    if (!result || (event.payload.runtimeMs!==null && result.positionMs>event.payload.runtimeMs)) return;
    const next: MediaTarget = {...target,positionMs:result.positionMs};
    const cause: PointerCause = {reason:'confirmed_playback',atMs:now,eventId:event.eventId,launchId:latest.context.launchId};
    if (prior.target && compareTargets(next,prior.target) === 0) return;
    writePointer(this.db,set,key,prior.id,next,cause);
    const group = this.db.prepare('SELECT member_count FROM viewer_set WHERE id=?').pluck().get(set);
    if (typeof group!=='number' || group<=1) return;
    const members = this.db.prepare(`SELECT v.id FROM viewer_set_member g JOIN viewer v ON v.id=g.viewer_id
      WHERE g.viewer_set_id=? AND v.archived_at_ms IS NULL ORDER BY v.id`).all(set);
    for (const row of members) {
      const viewerId=String(row.id), membership=JSON.stringify([viewerId]);
      const existing=this.db.prepare('SELECT id FROM viewer_set WHERE membership_key=?').pluck().get(membership);
      const soloId=typeof existing==='string'?existing:randomUUID();
      if(!existing){
        this.db.prepare('INSERT INTO viewer_set VALUES (?,?,1,?)').run(soloId,membership,now);
        this.db.prepare('INSERT INTO viewer_set_member VALUES (?,?)').run(soloId,viewerId);
      }
      const solo = pointer(this.db,soloId,key);
      if (!isObsolete(solo) && (!solo.target || compareTargets(next,solo.target) === 1)) {
        writePointer(this.db,soloId,key,solo.id,next,{...cause,reason:'shared_advance'});
      }
    }
  }
}

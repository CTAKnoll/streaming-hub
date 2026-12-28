import type {HistoryScope, ObservedHistoryPage} from '../../domain/catalog';
import {deriveIntervals, measureCoverage} from '../../domain/played-time';
import type {PlayedInterval} from '../../domain/observation';
import type {SqliteDatabase} from './driver';
import {effectiveTrace} from './observations';

// One stream per page bounds both SQLite work and the number of possible rows.
// A capped trace is a suffix: no edge is invented at its first anchor.
const eventCap = 120;
type Groups=Map<string,{work:string;timeline:string;intervals:PlayedInterval[]}>;

export function observedHistory(db: SqliteDatabase, scope: HistoryScope, after: string | null,
  atMs: number): ObservedHistoryPage {
  let cursor = '';
  if (after !== null) {
    if (!/^[A-Za-z0-9_-]{1,160}$/.test(after)) throw new Error('Invalid history cursor');
    cursor = Buffer.from(after, 'base64url').toString('utf8');
    if (!cursor || Buffer.from(cursor).toString('base64url') !== after) throw new Error('Invalid history cursor');
  }
  const streams = db.prepare(`SELECT s.id FROM source_stream s WHERE s.id>?
    AND EXISTS (SELECT 1 FROM playback_event e WHERE e.source_stream_id=s.id AND e.received_at_ms<=?)
    ORDER BY s.id LIMIT 2`).all(cursor,atMs);
  if (!streams.length) return {availability:'collection_unavailable',items:[],next:null,truncated:false};
  const stream = String(streams[0].id);
  const trace = effectiveTrace(db,stream,atMs,eventCap+1);
  const truncated = trace.length > eventCap;
  const anchors = truncated ? trace.slice(1) : trace;
  const groups:Groups=new Map();
  collect(db,scope,anchors,groups);
  const items=metrics(db,groups,truncated).map(({started,...row})=>row);
  return {availability:'collection_unavailable',items,
    next:streams.length > 1 ? Buffer.from(stream).toString('base64url') : null,truncated};
}

function collect(db:SqliteDatabase,scope:HistoryScope,anchors:ReturnType<typeof effectiveTrace>,groups:Groups) {
  const byEvent = new Map(anchors.map(row => [row.anchor.event.eventId,row]));
  const memberships = new Map<string,boolean>();
  for (const interval of deriveIntervals(anchors.map(row => row.anchor))) {
    const set = interval.assignment.viewerSetId;
    if (!interval.assignment.included || !set) continue;
    let eligible = set === scope.setId;
    if (scope.kind === 'viewer') {
      if (!memberships.has(set)) memberships.set(set,!!db.prepare(
        'SELECT 1 FROM viewer_set_member WHERE viewer_set_id=? AND viewer_id=?').get(set,scope.viewerId));
      eligible = memberships.get(set)!;
    }
    if (!eligible) continue;
    const from = byEvent.get(interval.fromEventId)?.resolution?.target;
    const to = byEvent.get(interval.toEventId)?.resolution?.target;
    if (!from || !to || from.workId !== to.workId || from.timelineId !== to.timelineId ||
        from.timelineId !== interval.timelineId) continue;
    const key = JSON.stringify([from.workId,from.timelineId]);
    const group = groups.get(key) ?? {work:from.workId,timeline:from.timelineId,intervals:[]};
    group.intervals.push(interval);
    groups.set(key,group);
  }
}
function metrics(db:SqliteDatabase,groups:Groups,truncated:boolean) {
  return [...groups.values()].map(group => {
    const info = db.prepare(`SELECT w.title,t.runtime_ms FROM media_work w
      JOIN playback_timeline t ON t.id=? WHERE w.id=?`).get(group.timeline,group.work);
    const runtime = typeof info?.runtime_ms === 'number' ? info.runtime_ms : null;
    const coverage = measureCoverage(group.intervals,group.timeline,runtime);
    return {title:typeof info?.title === 'string' ? info.title.slice(0,500) : null,
      activeMs:coverage.activeMs,contentMs:coverage.playedMs,uniqueMs:coverage.uniqueMs,
      started:coverage.started,measuredCount:truncated ? null : coverage.measuredCount};
  });
}

/** On-demand rollup of local evidence. Decline the rollup rather than passing off
 * a bounded suffix as lifetime coverage. Larger ledgers retain paginated detail. */
export function timelineSummary(db:SqliteDatabase,scope:HistoryScope,atMs:number){
  const budget=240,streamBudget=24;
  const streams=db.prepare('SELECT id FROM source_stream ORDER BY id LIMIT ?').all(streamBudget+1);
  if(streams.length>streamBudget)return {limited:true,items:[]};
  let remaining=budget;
  const groups:Groups=new Map();
  for(const stream of streams){
    const anchors=effectiveTrace(db,String(stream.id),atMs,remaining+1);
    if(anchors.length>remaining)return {limited:true,items:[]};
    remaining-=anchors.length;
    collect(db,scope,anchors,groups);
  }
  return {limited:false,items:metrics(db,groups,false)};
}

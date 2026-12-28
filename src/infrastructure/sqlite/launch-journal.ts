import type {SqliteDatabase} from './driver';
import type {LaunchJournal,LaunchInput} from '../../application/ports/playback';
import type {LaunchId,State} from '../../domain/contracts';
const terminal=new Set(['completed','failed','interrupted']);
export class SqliteLaunchJournal implements LaunchJournal{
 constructor(private db:SqliteDatabase){}
 begin(id:LaunchId,input:LaunchInput,at:number){this.db.transaction(()=>{
 const intent=input.intent;
 this.db.prepare(`INSERT INTO launch_session(id,service_id,service_profile_id,initial_viewer_set_id,state,started_at_ms,
 intended_work_id,intended_edition_id,intended_timeline_id,intended_position_ms) VALUES(?,?,?,?,'preparing',?,?,?,?,?)`)
 .run(id,input.serviceId,input.profileId,input.setId,at,intent?.workId??null,intent?.editionId??null,intent?.timelineId??null,intent?.positionMs??null);
 this.db.prepare("INSERT INTO launch_transition(launch_id,state,occurred_at_ms) VALUES(?,'preparing',?)").run(id,at);
 })();}
 transition(id:LaunchId,state:Exclude<State,'idle'|'preparing'>,at:number,reason:string){this.db.transaction(()=>{
 const row=this.db.prepare('SELECT started_at_ms,state FROM launch_session WHERE id=?').get(id) as {started_at_ms:number,state:string}|undefined;
 if(!row||terminal.has(row.state))throw new Error('Invalid launch transition');
 if(terminal.has(state))this.db.prepare('UPDATE launch_session SET state=?,ended_at_ms=?,end_reason=? WHERE id=?').run(state,Math.max(row.started_at_ms,at),reason,id);
 else this.db.prepare('UPDATE launch_session SET state=? WHERE id=?').run(state,id);
 this.db.prepare('INSERT INTO launch_transition(launch_id,state,occurred_at_ms,reason_code) VALUES(?,?,?,?)').run(id,state,at,reason);
 })();}
 recover(at:number){this.db.transaction(()=>{for(const row of this.db.prepare("SELECT id FROM launch_session WHERE state NOT IN ('completed','failed','interrupted')").all() as {id:LaunchId}[])this.transition(row.id,'interrupted',at,'restart');})();}
}

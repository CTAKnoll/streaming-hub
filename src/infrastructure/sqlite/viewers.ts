import type {SqliteDatabase} from './driver';
import { randomUUID } from 'node:crypto';
import { fail, ok, ViewerIdSchema, SetIdSchema, ViewerSchema, ViewerSetSchema, type ViewerId, type SetId, type Viewer, type ViewerSet, type Selection, type Result } from '../../domain/contracts';

const KEY = 'current_viewer_set';
type ViewerRow = { id: string; display_name: string; archived_at_ms: number | null };

export class Viewers {
  private confirmedId: SetId | null = null;
  constructor(private readonly db: SqliteDatabase, private readonly now: () => number = Date.now) {}

  private run<T>(action: () => Result<T>): Result<T> {
    try { return action(); } catch { return fail('IO_ERROR', 'Unable to access viewer data'); }
  }
  private viewer(row: ViewerRow): Viewer { return ViewerSchema.parse({id: row.id, name: row.display_name, archived: row.archived_at_ms !== null}); }
  private getSet(id: string): ViewerSet | null {
    const row = this.db.prepare('SELECT membership_key, member_count FROM viewer_set WHERE id = ?').get(id) as {membership_key: string; member_count: number} | undefined;
    if (!row) return null;
    const members = (this.db.prepare('SELECT viewer_id FROM viewer_set_member WHERE viewer_set_id = ? ORDER BY viewer_id').all(id) as {viewer_id:string}[]).map(x => x.viewer_id);
    if (members.length !== row.member_count || JSON.stringify(members) !== row.membership_key) throw new Error('Invalid viewer set');
    return ViewerSetSchema.parse({id, members});
  }
  private active(set: ViewerSet): boolean {
    const row = this.db.prepare('SELECT count(*) AS n FROM viewer_set_member m JOIN viewer v ON v.id=m.viewer_id WHERE m.viewer_set_id=? AND v.archived_at_ms IS NULL').get(set.id) as {n:number};
    return row.n === set.members.length;
  }
  list(): Result<Viewer[]> { return this.run(() => ok((this.db.prepare('SELECT id,display_name,archived_at_ms FROM viewer ORDER BY created_at_ms,id').all() as ViewerRow[]).map(row => this.viewer(row)))); }
  create(name: string): Result<Viewer> { return this.run(() => {
    const id = ViewerIdSchema.parse(randomUUID());
    const parsed = ViewerSchema.safeParse({id, name, archived:false});
    if (!parsed.success) return fail('INVALID_INPUT','Invalid viewer name');
    this.db.prepare('INSERT INTO viewer(id,display_name,created_at_ms) VALUES (?,?,?)').run(id,parsed.data.name,this.now());
    return ok(parsed.data);
  }); }
  rename(id: ViewerId, name: string): Result<Viewer> { return this.run(() => {
    if (!ViewerIdSchema.safeParse(id).success) return fail('INVALID_INPUT','Invalid viewer ID');
    const parsed = ViewerSchema.safeParse({id,name,archived:false});
    if (!parsed.success) return fail('INVALID_INPUT','Invalid viewer name');
    const row = this.db.prepare('SELECT id,display_name,archived_at_ms FROM viewer WHERE id=?').get(id) as ViewerRow | undefined;
    if (!row) return fail('NOT_FOUND','Viewer not found');
    this.db.prepare('UPDATE viewer SET display_name=? WHERE id=?').run(parsed.data.name,id);
    return ok(this.viewer({...row,display_name:parsed.data.name}));
  }); }
  archive(id: ViewerId): Result<Viewer> { return this.run(() => {
    if (!ViewerIdSchema.safeParse(id).success) return fail('INVALID_INPUT','Invalid viewer ID');
    return this.db.transaction((): Result<Viewer> => {
      const row = this.db.prepare('SELECT id,display_name,archived_at_ms FROM viewer WHERE id=?').get(id) as ViewerRow | undefined;
      if (!row) return fail('NOT_FOUND','Viewer not found');
      if (row.archived_at_ms === null) this.db.prepare('UPDATE viewer SET archived_at_ms=? WHERE id=?').run(this.now(),id);
      const selected = this.readSelection();
      if (selected && selected.members.includes(id)) { this.db.prepare('DELETE FROM app_setting WHERE key=?').run(KEY); this.confirmedId = null; }
      return ok(this.viewer({...row,archived_at_ms:row.archived_at_ms ?? this.now()}));
    }).immediate();
  }); }
  async resolve(ids: readonly ViewerId[]): Promise<Result<ViewerSet>> { return this.resolveNow(ids); }
  private resolveNow(ids: readonly ViewerId[]): Result<ViewerSet> { return this.run(() => {
    if (!Array.isArray(ids) || ids.length === 0 || ids.some(id => !ViewerIdSchema.safeParse(id).success)) return fail('INVALID_INPUT','A nonempty list of valid viewer IDs is required');
    const members = [...new Set(ids)].sort();
    return this.db.transaction((): Result<ViewerSet> => {
      const find = this.db.prepare('SELECT archived_at_ms FROM viewer WHERE id=?');
      for (const id of members) { const row = find.get(id) as {archived_at_ms:number|null}|undefined; if (!row || row.archived_at_ms !== null) return fail('INVALID_INPUT','Viewer is missing or archived'); }
      const key = JSON.stringify(members);
      let row = this.db.prepare('SELECT id FROM viewer_set WHERE membership_key=?').get(key) as {id:string}|undefined;
      if (!row) {
        row = {id:randomUUID()};
        this.db.prepare('INSERT INTO viewer_set VALUES (?,?,?,?)').run(row.id,key,members.length,this.now());
        const insert = this.db.prepare('INSERT INTO viewer_set_member VALUES (?,?)');
        for (const id of members) insert.run(row.id,id);
      }
      const set = this.getSet(row.id); if (!set) throw new Error('Missing set');
      return ok(set);
    }).immediate();
  }); }
  selectWithCorrection(ids: readonly ViewerId[], apply: (set: ViewerSet)=>void): Result<Selection> { return this.run(() => {
    const result = this.db.transaction((): Result<Selection> => {
      const selected=this.resolveNow(ids);
      if(!selected.ok)return selected;
      apply(selected.value);
      this.db.prepare('INSERT INTO app_setting(key,value_json,updated_at_ms) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at_ms=excluded.updated_at_ms')
        .run(KEY,JSON.stringify(selected.value.id),this.now());
      return ok({set:selected.value,confirmed:true});
    }).immediate();
    if(result.ok)this.confirmedId=result.value.set?.id??null;
    return result;
  }); }
  private readSelection(): ViewerSet | null {
    const row = this.db.prepare('SELECT value_json FROM app_setting WHERE key=?').get(KEY) as {value_json:string}|undefined;
    if (!row) return null;
    const id: unknown = JSON.parse(row.value_json);
    if (!SetIdSchema.safeParse(id).success) throw new Error('Invalid selection');
    return this.getSet(id as string);
  }
  confirm(id: SetId): Result<Selection> { return this.run(() => {
    if (!SetIdSchema.safeParse(id).success) return fail('INVALID_INPUT','Invalid viewer set ID');
    const result = this.db.transaction((): Result<Selection> => {
      const set = this.getSet(id); if (!set) return fail('NOT_FOUND','Viewer set not found');
      if (!this.active(set)) return fail('INVALID_INPUT','Viewer set contains an archived viewer');
      this.db.prepare('INSERT INTO app_setting(key,value_json,updated_at_ms) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at_ms=excluded.updated_at_ms').run(KEY,JSON.stringify(id),this.now());
      return ok({set,confirmed:true});
    }).immediate();
    if (result.ok) this.confirmedId = id;
    return result;
  }); }
  current(): Result<Selection> { return this.run<Selection>(() => {
    const set = this.readSelection();
    if (!set || !this.active(set)) { this.confirmedId = null; return ok({set:null,confirmed:false}); }
    return ok({set,confirmed:this.confirmedId === set.id});
  }); }
}

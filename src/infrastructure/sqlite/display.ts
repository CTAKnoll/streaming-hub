import type {SqliteDatabase} from './driver';import {DisplaySchema,type Display,ok,fail} from '../../domain/contracts';
export class DisplayPreference{
 constructor(private db:SqliteDatabase,private now=Date.now){}
 get(displays:Display[]){
  const row=this.db.prepare("SELECT value_json FROM app_setting WHERE key='display.selected'").get() as {value_json:string}|undefined;
  let selected:Display|null=null;
  if(row){const v=DisplaySchema.safeParse(JSON.parse(row.value_json));if(v.success){const hint=v.data;
   const exact=displays.filter(d=>d.id===hint.id&&d.label===hint.label&&d.width===hint.width&&d.height===hint.height);
   const similar=displays.filter(d=>d.label===hint.label&&d.width===hint.width&&d.height===hint.height);
   selected=exact.length===1?exact[0]:similar.length===1?similar[0]:null;
  }}
  return {displays,selected,fallback:!selected};
 }
 select(id:string,displays:Display[]){const selected=displays.find(d=>d.id===id);if(!selected)return fail('NOT_FOUND','Display no longer connected');
 this.db.prepare("INSERT INTO app_setting(key,value_json,updated_at_ms) VALUES('display.selected',?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at_ms=excluded.updated_at_ms").run(JSON.stringify(selected),this.now());return ok(this.get(displays));}
}

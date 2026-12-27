import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {dailyBackup} from '../infrastructure/sqlite/data-operations';
import {SqliteDatabase} from '../infrastructure/sqlite/driver';

/** Read-only database connection. The sole writer is still the application composition. */
export function scheduleBackups(data:string,enabled:boolean) {
  if(!enabled)return ()=>{};
  let inFlight=false, stopped=false, lastDay='';
  async function tick(){
    const now=Date.now(),day=new Date(now).toISOString().slice(0,10);
    if(stopped||inFlight||lastDay===day)return;
    inFlight=true;
    let reader:SqliteDatabase|undefined;
    try{
      const root=join(data,'backups');
      mkdirSync(root,{recursive:true,mode:0o700});
      reader=new SqliteDatabase(join(data,'hub.sqlite'),{readonly:true,fileMustExist:true});
      reader.pragma('busy_timeout = 5000');
      await dailyBackup(reader,root,now);
      lastDay=day;
    }catch{console.warn('Daily viewing history backup unavailable.');}
    finally{reader?.close();inFlight=false;}
  }
  const interval=setInterval(()=>void tick(),60*60_000).unref();
  const first=setTimeout(()=>void tick(),2_000).unref();
  return ()=>{stopped=true;clearInterval(interval);clearTimeout(first);};
}

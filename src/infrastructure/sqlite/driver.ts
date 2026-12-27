import {DatabaseSync,backup,type SQLInputValue,type SQLOutputValue} from 'node:sqlite';
import {existsSync} from 'node:fs';
type Row=Record<string,SQLOutputValue>;
type Params=SQLInputValue[];
/** Main-process SQLite only. Keeps repository calls narrow and portable between host Node and Electron. */
export class SqliteDatabase {
 private handle:DatabaseSync;
 private savepoint=0;
 constructor(file:string,options:{readonly?:boolean,fileMustExist?:boolean}={}){
  if(options.fileMustExist&&!existsSync(file))throw new Error('Database file missing');
  this.handle=new DatabaseSync(file,{readOnly:options.readonly??false,enableForeignKeyConstraints:true,enableDoubleQuotedStringLiterals:false,allowExtension:false});
 }
 get open(){return this.handle.isOpen;}
 get inTransaction(){return this.handle.isTransaction;}
 close(){this.handle.close();}
 exec(sql:string){this.handle.exec(sql);}
 prepare(sql:string){
  const st=this.handle.prepare(sql);
  return {run:(...args:Params)=>st.run(...args),get:(...args:Params):Row|undefined=>{const row=st.get(...args);return row?{...row}:undefined;},all:(...args:Params):Row[]=>st.all(...args).map(r=>({...r})),pluck:()=>({get:(...args:Params)=>{const row=st.get(...args);return row?Object.values(row)[0]:undefined;}})};
 }
 pragma(sql:string,options?:{simple?:boolean}):unknown {
  // Used exclusively with fixed internal strings, never an IPC or provider value.
  const rows=this.prepare('PRAGMA '+sql).all();
  return options?.simple?(rows.length?Object.values(rows[0])[0]:undefined):rows;
 }
 transaction<T>(action:()=>T){
  const run=(immediate:boolean)=>{
   const nested=this.inTransaction,point='hub_sp_'+(++this.savepoint);
   this.exec(nested?'SAVEPOINT '+point:immediate?'BEGIN IMMEDIATE':'BEGIN');
   try{const result=action();if(result&&typeof (result as {then?:unknown}).then==='function')throw new Error('SQLite transaction must be synchronous');this.exec(nested?'RELEASE '+point:'COMMIT');return result;}
   catch(error){if(nested){this.exec('ROLLBACK TO '+point);this.exec('RELEASE '+point);}else if(this.inTransaction)this.exec('ROLLBACK');throw error;}
  };
  return Object.assign(()=>run(false),{immediate:()=>run(true)});
 }
 async backup(destination:string){if(existsSync(destination))throw new Error('Backup destination already exists');return backup(this.handle,destination);}
}

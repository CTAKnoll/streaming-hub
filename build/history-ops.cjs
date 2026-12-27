'use strict';
const {mkdirSync}=require('node:fs');
const {openDatabase,verifyClosedDatabase}=require('../compiled/src/infrastructure/sqlite/database');
const {dailyBackup,restoreOffline}=require('../compiled/src/infrastructure/sqlite/data-operations');

async function main([operation,live,other,confirmation,...extra]){
  if(!live||!other||extra.length)throw Error();
  if(operation==='backup'&&!confirmation){
    verifyClosedDatabase(live);
    mkdirSync(other,{recursive:true,mode:0o700});
    const db=openDatabase(live);
    try{console.log('Verified snapshot:',await dailyBackup(db,other));}finally{db.close();}
  }else if(operation==='restore'&&confirmation==='--replace-offline'){
    console.log('Restored. Original snapshot:',restoreOffline(live,other).preRestore);
  }else throw Error();
}
main(process.argv.slice(2)).catch(()=>{
  console.error('Operation failed or arguments invalid. Build first and close all app instances and DB tools.');
  console.error('Usage: node build/history-ops.cjs backup LIVE.sqlite DEDICATED_DIR');
  console.error('   or: node build/history-ops.cjs restore LIVE.sqlite SNAPSHOT.sqlite --replace-offline');
  process.exitCode=1;
});

import {temporaryDatabase} from './database';
import {sourceId,seedObservation} from './observation-db';
import {LocalCredentials,startBridge} from '../../src/infrastructure/observation/bridge';
import {Observations} from '../../src/infrastructure/sqlite/observations';

async function main() {
  const extensionId=process.argv[2] ?? '';
  if (!/^[a-p]{32}$/.test(extensionId)) throw new Error('Pass the disposable extension ID from edge://extensions');
  if (!process.stdout.isTTY) throw new Error('Use an interactive console, not a saved log');
  const temp=temporaryDatabase();
  try {
    seedObservation(temp.db);
    const credentials=new LocalCredentials();
    const app=new Observations(temp.db);
    const secret=credentials.provision(sourceId);
    const bridge=await startBridge({origin:`chrome-extension://${extensionId}`,credentials,app});
    console.log(`Disposable lab only. Source: ${sourceId}\nEphemeral lab secret: ${secret}\nCtrl+C stops the lab.`);
    const timer=setInterval(()=>console.log('Facts:',temp.db.prepare('SELECT count(*) FROM playback_event').pluck().get()),10000);
    const finish=async()=>{clearInterval(timer);await bridge.close();temp.cleanup();};
    process.once('SIGINT',()=>void finish());process.once('SIGTERM',()=>void finish());
  } catch (error) {temp.cleanup();throw error;}
}
void main().catch(()=>{console.error('Cannot start lab. Check extension ID, console and loopback port.');process.exitCode=1;});

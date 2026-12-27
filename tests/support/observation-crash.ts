import {openDatabase} from '../../src/infrastructure/sqlite/database';
import {fixtureObservationApp} from './observation-db';
import {observation} from './observation';

async function main() {
  const mode = process.argv[3];
  const db = openDatabase(process.argv[2]);
  const {app,source} = fixtureObservationApp(db, () => {
    if (mode === 'before') process.kill(process.pid,'SIGKILL');
  });
  const results = await app.accept(source,{recordingRevision:app.permission(source).revision,events:[observation(4)]});
  if (mode === 'after' && results[0].result === 'accepted') process.kill(process.pid,'SIGKILL');
  db.close();
  process.exitCode = 1; // Both modes must take the termination path.
}
void main();

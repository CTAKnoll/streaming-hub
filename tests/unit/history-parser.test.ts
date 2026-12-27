import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {parseHistory} from '../../src/domain/history-parser';
import {historyMaxBytes} from '../../src/domain/history';

const row = {recordKey: 'r1', mediaKey: 'm1', kind: 'movie', viewedAtMs: 123,
  completed: null, positionMs: null, runtimeMs: null};
const header = 'recordKey,mediaKey,kind,viewedAtMs,completed,positionMs,runtimeMs';
const json = (records: unknown[]) => JSON.stringify({version: 1, records});

test('exact v1 JSON and CSV produce numbered preview rows with unknown fields preserved', () => {
  assert.deepEqual(parseHistory(json([row]), 'json'), {ok: true, rows: [{number: 1, data: row}]});
  assert.deepEqual(parseHistory(`${header}\r\n"r1",m1,movie,123,,,\r\n`, 'csv'),
    {ok: true, rows: [{number: 2, data: row}]});
  assert.deepEqual(parseHistory(`${header}\nr1,m1,episode,123,true,10,20`, 'csv'),
    {ok: true, rows: [{number: 2, data: {...row, kind: 'episode', completed: true, positionMs: 10, runtimeMs: 20}}]});
});

test('malformed, extra, unsafe, and contradictory data are rejected without leaking input', () => {
  for (const value of ['{secret', JSON.stringify({version: 2, records: [row]}),
    JSON.stringify({version: 1, records: [row], secret: 'private'}), json([]),
    json([{...row, viewerId: 'private'}]), json([{...row, viewedAtMs: 1e100}]),
    json([{...row, positionMs: 21, runtimeMs: 20}])]) {
    const result = parseHistory(value, 'json');
    assert.equal(result.ok, false);
    assert.equal(JSON.stringify(result).includes('private'), false);
  }
  for (const value of [
    `${header},extra\nr1,m1,movie,1,,,,x`, `${header}\nr1,m1,movie,1,,, ,x`,
    `${header}\nr1,m1,movie,Infinity,,,`, `${header}\nr1,m1,movie,9007199254740992,,,`,
    `${header}\nr1,m1,movie,1,TRUE,,`, `${header}\n"r1,m1,movie,1,,,`,
    `${header}\n"r1"x,m1,movie,1,,,`, `${header}\nr1,m1,movie,1,,2,1`,
  ]) assert.equal(parseHistory(value, 'csv').ok, false, value);
});

test('duplicate keys reject the entire preview with the logical row number', () => {
  assert.deepEqual(parseHistory(json([row, row]), 'json'), {ok: false, code: 'DUPLICATE_KEY', row: 2});
  assert.deepEqual(parseHistory(`${header}\nr1,m1,movie,1,,,\nr1,m2,movie,2,,,`, 'csv'),
    {ok: false, code: 'DUPLICATE_KEY', row: 3});
});

test('UTF-8 byte limit precedes parsing and row count is bounded', () => {
  assert.deepEqual(parseHistory('é'.repeat(historyMaxBytes / 2 + 1), 'json'), {ok: false, code: 'TOO_LARGE'});
  assert.notEqual((parseHistory(' '.repeat(historyMaxBytes), 'json') as {code?: string}).code, 'TOO_LARGE');
  assert.equal(parseHistory(json(Array(5001).fill(row)), 'json').ok, false);
  assert.equal(parseHistory(`${header}\n${'r1,m1,movie,1,,,\n'.repeat(5001)}`, 'csv').ok, false);
});

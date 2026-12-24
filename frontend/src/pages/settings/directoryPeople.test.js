import test from 'node:test';
import assert from 'node:assert/strict';
import { canAdd, entryLine, needsRole, resultLine } from './directoryPeople.js';

test('describes people and groups on the list', () => {
  assert.equal(entryLine({ kind: 'person', username: 'jlee', role: 'System Technician' }), 'jlee · System Technician');
  assert.equal(entryLine({ kind: 'group' }, 4), '4 people · each new person needs approval');
  assert.equal(entryLine({ kind: 'group' }, null), 'each new person needs approval');
});

test('says what a search result already is', () => {
  assert.equal(resultLine({ kind: 'group', path: 'CORP › Groups', members: 1 }), 'CORP › Groups · 1 person');
  assert.equal(resultLine({ kind: 'person', username: 'sam', account: 'directory' }), 'sam · has an account');
  assert.equal(resultLine({ kind: 'person', username: 'sam', account: 'directory', listed: true }), 'sam · on the list');
});

test('offers only what can be added, and a role only for new people', () => {
  assert.equal(canAdd({ kind: 'person', account: 'local' }), false);
  assert.equal(canAdd({ kind: 'group', listed: true }), false);
  assert.equal(canAdd({ kind: 'person', account: null }), true);
  assert.equal(needsRole({ kind: 'person', account: null }), true);
  assert.equal(needsRole({ kind: 'person', account: 'directory' }), false);
  assert.equal(needsRole({ kind: 'group' }), false);
});

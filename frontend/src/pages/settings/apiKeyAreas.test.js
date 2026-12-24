import test from 'node:test';
import assert from 'node:assert/strict';
import { describeScopes, endsSoon } from './apiKeyAreas.js';

test('says what an API key can do', () => {
  assert.equal(describeScopes({ assets: 'change', tickets: 'read' }), 'Tickets: read. Assets: read and change');
  assert.equal(describeScopes(null, 'Jordan Rivera'), 'Everything Jordan Rivera can do');
});

test('flags API keys that end within two weeks, have ended, or never end', () => {
  const now = Date.parse('2027-01-01T00:00:00Z');
  assert.equal(endsSoon('2027-01-10T00:00:00Z', now), true);
  assert.equal(endsSoon('2026-12-01T00:00:00Z', now), true);
  assert.equal(endsSoon(null, now), true);
  assert.equal(endsSoon('2027-02-01T00:00:00Z', now), false);
});

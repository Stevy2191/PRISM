import test from 'node:test';
import assert from 'node:assert/strict';
import { otherAccessLabel } from './otherAccess.js';

test('names what there is', () => {
  assert.equal(otherAccessLabel({ apiKeys: 2, claudeConnections: 1 }), '2 API keys and 1 Claude connection');
  assert.equal(otherAccessLabel({ apiKeys: 1, claudeConnections: 0 }), '1 API key');
  assert.equal(otherAccessLabel({ apiKeys: 0, claudeConnections: 0 }), '');
});

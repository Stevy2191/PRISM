import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { nameTiles, twoLines } from './nameTiles.js';
import { FIRST_ROWS, WIDTHS, nextTicket } from './tickets.js';

const read = (tiles, size, y) => tiles.filter((t) => t.size === size && t.y === y).map((t) => t.ch).join('');

describe('the name row', () => {
  it('splits the tagline evenly, by whole words', () => {
    assert.deepEqual(twoLines('Project & Request Integrated Service Manager', 30), ['Project & Request', 'Integrated Service Manager']);
    assert.deepEqual(twoLines('Help, fast', 30), ['Help,', 'fast']);
    assert.deepEqual(twoLines('one two three four', 7), ['one two', 'three']);
    assert.deepEqual(twoLines('Incomprehensibilities', 10), ['', '']);
  });

  [false, true].forEach((narrow) => it(`stays on the board, whatever the name (narrow: ${narrow})`, () => {
    ['PRISM', 'Northwind Desk', 'An unreasonably long name for a help desk that never ends', ''].forEach((name) => {
      nameTiles(name, 'Project & Request Integrated Service Manager, and then some more words', narrow)
        .forEach((t) => assert.ok(t.x + (t.size === 'big' ? 60 : 34) <= (narrow ? 918 : 1440)));
    });
  }));

  it('puts a long name in the small tiles', () => {
    assert.equal(read(nameTiles('Northwind Desk', 'Help, fast', false), 'small', 0), 'NORTHWINDDESK');
  });
});

describe('the made-up tickets', () => {
  it('always fit their tiles and stay different', () => {
    let rows = [...FIRST_ROWS];
    for (let i = 0; i < 500; i += 1) {
      const index = i % rows.length;
      rows = rows.map((row, r) => (r === index ? nextTicket(rows, index) : row));
      assert.equal(new Set(rows.map((r) => r.subject)).size, rows.length);
      Object.entries(WIDTHS).forEach(([field, width]) => assert.ok(String(rows[index][field]).length <= width));
    }
  });
});

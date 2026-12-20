import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tokens } from '../../src/game.js';

const RANGE = { easy: [4, 6], medium: [7, 10], hard: [11, 15] };
const all = new Set();
for (const [d, [lo, hi]] of Object.entries(RANGE)) {
  test(`${d} bank`, () => {
    const bank = JSON.parse(readFileSync(new URL(`../../data/${d}.json`, import.meta.url)));
    assert.equal(bank.length, 200);
    for (const it of bank) {
      const tk = tokens(it.s);
      assert.ok(tk.length >= lo && tk.length <= hi, `${it.s}: ${tk.length} words`);
      assert.match(it.s, /^[A-Z]/, it.s);
      assert.match(it.he, /[֐-׿]/, it.s);
      assert.ok(!all.has(it.s.toLowerCase()), 'duplicate ' + it.s);
      all.add(it.s.toLowerCase());
      for (const a of it.alt || []) {
        assert.notEqual(a, it.s);
        assert.deepEqual(tokens(a).sort(), tk.slice().sort(), 'alt not a permutation: ' + a);
      }
    }
  });
}

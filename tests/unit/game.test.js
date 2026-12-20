import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check, hint, points, scramble, rng, roomCode, validCode, orders, tokens } from '../../src/game.js';

const item = { s: 'I bought apples and pears.', he: 'x', alt: ['I bought pears and apples.'] };
const bad = { s: 'Wait.', alt: [] };

test('check accepts every listed order and marks wrong positions', () => {
  assert.equal(check(item, tokens(item.s)).correct, true);
  assert.equal(check(item, tokens(item.alt[0])).correct, true);
  const r = check(item, ['bought', 'I', 'apples', 'and', 'pears.']);
  assert.equal(r.correct, false);
  assert.deepEqual(r.wrong, [0, 1]);
});
test('hint keeps the correct prefix and gives the next word', () => {
  assert.deepEqual(hint(item, []), { keep: 0, next: 'I' });
  assert.deepEqual(hint(item, ['I', 'bought', 'pears']), { keep: 3, next: 'and' });
  assert.deepEqual(hint(item, ['I', 'apples']), { keep: 1, next: 'bought' });
});
test('scramble never returns a solved order and is seedable', () => {
  for (let i = 0; i < 200; i++) {
    const s = scramble(item).join(' ');
    assert.ok(!orders(item).map((o) => o.join(' ')).includes(s));
  }
  assert.deepEqual(scramble(item, rng(5)), scramble(item, rng(5)));
});
test('points: base + speed − penalties, at least 10', () => {
  assert.deepEqual(points('easy', 30, 0, 0), { base: 100, speed: 100, penalty: 0, total: 200 });
  assert.equal(points('hard', 0, 1, 1).total, 300 - 25 - 40);
  assert.equal(points('easy', 0, 9, 9).total, 10);
});
test('room codes are 4 letters', () => {
  for (let i = 0; i < 100; i++) assert.ok(validCode(roomCode()));
  assert.equal(validCode('AB1D'), false);
  assert.equal(validCode('ABCDE'), false);
});

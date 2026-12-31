import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BadTransition, NotAllowed, assertWallet, claim, displayTitle, editRequest,
  setStatus, visibleRequests, type BuildRequest,
} from './request.js';

const AUTHOR = 'o1author';
const BUILDER = 'o1builder';
const base: BuildRequest = {
  id: 'r1', title: 'A block explorer that is actually readable',
  body: 'please', author: AUTHOR, status: 'wanted',
};

test('an unproven wallet can do nothing at all', () => {
  assert.throws(() => claim(base, BUILDER, 1n, false), NotAllowed);
  assert.throws(() => editRequest(base, { title: 'x' }, AUTHOR, false), NotAllowed);
  const building = claim(base, BUILDER, 1n, true);
  assert.throws(() => setStatus(building, 'shipped', BUILDER, false), NotAllowed);
});

test('a builder claims a wanted request', () => {
  const c = claim(base, BUILDER, 445_000n, true);
  assert.equal(c.status, 'building');
  assert.equal(c.claimedBy, BUILDER);
  assert.equal(c.claimedAtHeight, 445_000n);
});

test('two builders cannot claim the same request', () => {
  const c = claim(base, BUILDER, 1n, true);
  assert.throws(() => claim(c, 'o1someoneelse', 2n, true), BadTransition);
});

test('only the claimer can ship it, not the author', () => {
  const c = claim(base, BUILDER, 1n, true);
  assert.throws(() => setStatus(c, 'shipped', AUTHOR, true), NotAllowed);
  assert.equal(setStatus(c, 'shipped', BUILDER, true).status, 'shipped');
});

test('a builder can hand a request back, which clears the claim', () => {
  const c = claim(base, BUILDER, 1n, true);
  const back = setStatus(c, 'wanted', BUILDER, true);
  assert.equal(back.status, 'wanted');
  assert.equal(back.claimedBy, undefined);
  assert.equal(back.claimedAtHeight, undefined);
  // So somebody else can pick it up.
  assert.equal(claim(back, 'o1newbuilder', 2n, true).claimedBy, 'o1newbuilder');
});

test('shipped is final', () => {
  const shipped = setStatus(claim(base, BUILDER, 1n, true), 'shipped', BUILDER, true);
  for (const next of ['wanted', 'building', 'shipped'] as const) {
    assert.throws(() => setStatus(shipped, next, BUILDER, true), BadTransition);
  }
  assert.throws(() => claim(shipped, 'o1x', 2n, true), BadTransition);
});

test('a request cannot be rewritten once work has started', () => {
  const c = claim(base, BUILDER, 1n, true);
  assert.throws(() => editRequest(c, { title: 'bait and switch' }, AUTHOR, true), NotAllowed);
});

test('only the author edits, and a title cannot be emptied', () => {
  assert.throws(() => editRequest(base, { title: 'x' }, BUILDER, true), NotAllowed);
  assert.throws(() => editRequest(base, { title: '   ' }, AUTHOR, true), NotAllowed);
  assert.equal(editRequest(base, { title: 'Clearer title' }, AUTHOR, true).title, 'Clearer title');
});

test('long text is cut rather than rejected', () => {
  const e = editRequest(base, { title: 'x'.repeat(500), body: 'y'.repeat(9_000) }, AUTHOR, true);
  assert.equal(e.title.length, 120);
  assert.equal(e.body.length, 4_000);
});

test('hidden spam leaves the list', () => {
  const list = [base, { ...base, id: 'r2', hidden: true }];
  assert.deepEqual(visibleRequests(list).map((r) => r.id), ['r1']);
});

test('a hidden request cannot be claimed', () => {
  assert.throws(() => claim({ ...base, hidden: true }, BUILDER, 1n, true), NotAllowed);
});

test('an example is always labelled as one', () => {
  // The working rules: never show a sample request as if it were real.
  assert.equal(displayTitle({ ...base, isExample: true }), `[EXAMPLE] ${base.title}`);
  assert.equal(displayTitle(base), base.title);
});

test('assertWallet is case-insensitive but identity-strict', () => {
  assert.doesNotThrow(() => assertWallet(true, 'O1AUTHOR', AUTHOR));
  assert.throws(() => assertWallet(true, 'o1other', AUTHOR), NotAllowed);
  assert.throws(() => assertWallet(false, AUTHOR, AUTHOR), NotAllowed);
});

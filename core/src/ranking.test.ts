import test from 'node:test';
import assert from 'node:assert/strict';
import { concentration, rankRequest, rankRequests, type RankablePledge } from './ranking.js';
import { parseNoid } from './terms.js';

const p = (
  owner: string, noid: string, lockDays: 1 | 7 | 30, state: RankablePledge['state'] = 'locked',
): RankablePledge => ({ owner, amountMicronoid: parseNoid(noid), lockDays, state });

test('only live pledges count', () => {
  const r = rankRequest('r1', [
    p('o1a', '10', 7),
    p('o1b', '100', 30, 'closed'),      // took their NOID back
    p('o1c', '100', 30, 'confirming'),  // could still vanish in a reorg
    p('o1d', '100', 30, 'waiting_for_funds'),
    p('o1e', '100', 30, 'expired'),
  ]);
  assert.equal(r.supporters, 1);
  assert.equal(r.lockedMicronoid, parseNoid('10'));
  assert.equal(r.weight, parseNoid('10') * 7n);
});

test('a long small lock can outweigh a short large one', () => {
  // This is the point of weighting by lock length rather than amount alone.
  const patient = rankRequest('patient', [p('o1a', '10', 30)]);
  const loud = rankRequest('loud', [p('o1b', '100', 1)]);
  assert.ok(patient.weight > loud.weight);
  assert.equal(rankRequests([loud, patient])[0].requestId, 'patient');
});

test('one wallet pledging twice is still one supporter', () => {
  const r = rankRequest('r1', [p('o1a', '5', 7), p('o1a', '5', 7)]);
  assert.equal(r.supporters, 1);
  assert.equal(r.livePledges, 2);
  assert.equal(r.lockedMicronoid, parseNoid('10'));
});

test('the same wallet in different letter case is one supporter', () => {
  const r = rankRequest('r1', [p('o1ABC', '5', 7), p('o1abc', '5', 7)]);
  assert.equal(r.supporters, 1);
});

test('the supporter ranking can disagree with the weight ranking', () => {
  // A whale against a crowd: exactly the case the second ranking exists for.
  const whale = rankRequest('whale', [p('o1whale', '1000', 30)]);
  const crowd = rankRequest('crowd', Array.from({ length: 12 }, (_, i) => p(`o1p${i}`, '1', 7)));

  assert.equal(rankRequests([whale, crowd], 'weight')[0].requestId, 'whale');
  assert.equal(rankRequests([whale, crowd], 'supporters')[0].requestId, 'crowd');
});

test('ordering is total and stable, so everyone sees the same list', () => {
  const a = rankRequest('aaa', [p('o1a', '10', 7)]);
  const b = rankRequest('bbb', [p('o1b', '10', 7)]);  // identical weight and supporters
  assert.deepEqual(rankRequests([a, b]).map((r) => r.requestId), ['aaa', 'bbb']);
  assert.deepEqual(rankRequests([b, a]).map((r) => r.requestId), ['aaa', 'bbb']);
});

test('a request with nothing live ranks at zero rather than throwing', () => {
  const r = rankRequest('r1', [p('o1a', '10', 7, 'closed')]);
  assert.equal(r.weight, 0n);
  assert.equal(r.supporters, 0);
  assert.equal(r.lockedMicronoid, 0n);
});

test('an empty request is handled', () => {
  const r = rankRequest('r1', []);
  assert.equal(r.weight, 0n);
  assert.equal(concentration([]), 0);
});

test('concentration exposes a request that is really one wallet', () => {
  assert.equal(concentration([p('o1whale', '1000', 30), p('o1small', '1', 1)]), 99);
  assert.equal(concentration([p('o1a', '10', 7), p('o1b', '10', 7)]), 50);
  assert.equal(concentration([p('o1a', '10', 7)]), 100);
});

test('concentration ignores pledges that do not count', () => {
  assert.equal(concentration([p('o1a', '10', 7), p('o1b', '1000', 30, 'closed')]), 100);
});

test('weights stay exact at u64 scale', () => {
  const huge = 18_446_744_073_709_551n;
  const r = rankRequest('r1', [{ owner: 'o1a', amountMicronoid: huge, lockDays: 30, state: 'locked' }]);
  assert.equal(r.weight, huge * 30n);
  assert.ok(r.weight > BigInt(Number.MAX_SAFE_INTEGER));
});

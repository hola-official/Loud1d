import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NotLoopback, ParanoidRpc, RpcError, assertLoopback, buildCloseRequest, parseJsonBigIntSafe,
} from './rpc.js';

test('a non-loopback endpoint is refused outright', () => {
  // The docs: contract methods grant local owner scope. Pointing this at a public host
  // would hand someone else's node our wallet authority, or ours to the internet.
  for (const bad of [
    'http://1.2.3.4:9601',
    'https://node.example.com:9601',
    'http://192.168.1.50:9601',
    'http://0.0.0.0:9601',
    'not a url',
  ]) {
    assert.throws(() => assertLoopback(bad), NotLoopback, `should refuse ${bad}`);
    assert.throws(() => new ParanoidRpc(bad), NotLoopback);
  }
});

test('loopback endpoints are allowed', () => {
  for (const ok of [
    'http://127.0.0.1:9601', 'http://localhost:9601',
    'http://[::1]:9601', 'http://127.0.0.2:9601',
  ]) {
    assert.doesNotThrow(() => assertLoopback(ok), `should allow ${ok}`);
  }
});

test('u64 values survive parsing as strings, not rounded numbers', () => {
  const text = '{"result":{"value":18446744073709551615,"slot_index":3,"creation_id":9007199254740993}}';
  const parsed = parseJsonBigIntSafe(text) as { result: Record<string, unknown> };
  assert.equal(parsed.result.value, '18446744073709551615');
  assert.equal(BigInt(parsed.result.value as string), 18_446_744_073_709_551_615n);
  assert.equal(parsed.result.creation_id, '9007199254740993');
  // Small numbers are left alone, so slot indices stay usable as numbers.
  assert.equal(parsed.result.slot_index, 3);
  // JSON.parse alone would have destroyed both large values.
  assert.notEqual(String(JSON.parse(text).result.value), '18446744073709551615');
});

test('a close is terminal with no payout', () => {
  const r = buildCloseRequest({ openingHex: '0xab', slotIndex: 2, creationId: '77' });
  assert.equal(r.terminal, true);
  assert.equal(r.payout, null);
  assert.equal(r.fee_micronoid, '0'); // 0 asks for the required minimum
  assert.equal(r.creation_id, '77');
  assert.equal(r.slot_index, 2);
});

test('instance limits follow the documented 1..256', async () => {
  const rpc = new ParanoidRpc('http://127.0.0.1:9601');
  await assert.rejects(() => rpc.getObjectInstances('0x', 0, 0), RpcError);
  await assert.rejects(() => rpc.getObjectInstances('0x', 0, 257), RpcError);
});

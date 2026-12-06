import test from 'node:test';
import assert from 'node:assert/strict';
import { openRegister, toLbp, businessDate } from './register.ts';
const cart = [{sku:'101',qty:4}];

test('rounds half up and rejects invalid rates', () => {
  assert.equal(toLbp(1, 150), 2);
  assert.equal(toLbp(225), 201375);
  assert.throws(() => toLbp(99,0));
});
test('business days follow Beirut time', () => {
  assert.equal(businessDate(new Date('2026-01-12T23:00Z')), '2026-01-13');
});
test('deduplicates retries and rejects conflicting reuse', () => {
  const r = openRegister();
  assert.equal(r.sell('request-1','LBP',cart),r.sell('request-1','LBP',cart));
  assert.throws(() => r.sell('request-1','USD',cart));
  assert.equal(r.snapshot().products[0].stock,11);
  assert.equal(r.snapshot().receipts[0].lbp,805500);
});
test('a shortage rolls back all previous lines', () => {
  const r = openRegister();
  assert.throws(() => r.sell('request-2','USD',[...cart,{sku:'102',qty:16}]),/Insufficient/);
  assert.equal(r.snapshot().products[0].stock,15);
  assert.equal(r.snapshot().receipts.length,0);
});
test('uses dated stock first and skips expired batches', () => {
  const r = openRegister();
  r.db.exec("INSERT INTO batches(sku,remaining,expiry) VALUES ('101',50,'2001-01-01')");
  r.sell('request-3','USD',cart);
  assert.deepEqual(r.db.prepare("SELECT remaining FROM batches WHERE sku='101' ORDER BY id").all().map(b => b.remaining), [11,0,50]);
});
test('rejects invalid quantities, duplicate lines and unknown products', () => {
  const r = openRegister();
  for (const qty of [0,-1,0.5,Infinity]) assert.throws(() => r.sell('request-4','USD',[{sku:'101',qty}]));
  assert.throws(() => r.sell('request-4','USD',[...cart,...cart]));
  assert.throws(() => r.sell('request-4','USD',[{sku:'404',qty:1}]));
});

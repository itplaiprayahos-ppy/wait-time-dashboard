import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAllowList, ipAllowed, basicAuthOk, normalizeIp } from '../src/access.js';

test('normalizeIp แปลง IPv6-mapped และ ::1', () => {
  assert.equal(normalizeIp('::ffff:192.168.1.5'), '192.168.1.5');
  assert.equal(normalizeIp('::1'), '127.0.0.1');
});

test('ALLOW_IPS รองรับ IP เดี่ยวและ CIDR, แจ้งค่าที่ผิด', () => {
  const { rules, invalid } = parseAllowList('192.168.10.0/24, 10.0.0.5, 300.1.1.1, abc, 10.1.0.0/40');
  assert.equal(rules.length, 2);
  assert.deepEqual(invalid, ['300.1.1.1', 'abc', '10.1.0.0/40']);
  assert.equal(ipAllowed('::ffff:192.168.10.77', rules), true);
  assert.equal(ipAllowed('192.168.11.1', rules), false);
  assert.equal(ipAllowed('10.0.0.5', rules), true);
  assert.equal(ipAllowed('10.0.0.6', rules), false);
  assert.equal(ipAllowed('::1', rules), true); // เครื่องตัวเองเข้าได้เสมอ
  assert.equal(ipAllowed('fe80::1', rules), false); // IPv6 อื่นไม่ผ่าน
});

test('basicAuthOk ตรวจชื่อและรหัสผ่าน', () => {
  const h = (s) => 'Basic ' + Buffer.from(s).toString('base64');
  assert.equal(basicAuthOk(h('opd:s3cret:x'), 'opd', 's3cret:x'), true);
  assert.equal(basicAuthOk(h('opd:wrong'), 'opd', 's3cret'), false);
  assert.equal(basicAuthOk(h('other:s3cret'), 'opd', 's3cret'), false);
  assert.equal(basicAuthOk(undefined, 'opd', 's3cret'), false);
});

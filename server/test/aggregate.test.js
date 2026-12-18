import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isoYearWeek, fiscalYearBE, rollup, bottleneck, kpiStatus, periodOf, pct } from '../src/aggregate.js';
import { validateRange } from '../src/range.js';

const cfg = { targetMin: 120, warnMaxMin: 150 };

test('isoYearWeek ตรงกับ MySQL YEARWEEK(d, 3)', () => {
  assert.equal(isoYearWeek('2026-12-18'), 202651);
  assert.equal(isoYearWeek('2027-01-01'), 202653); // ศุกร์ 1 ม.ค. 2027 ยังเป็นสัปดาห์สุดท้ายของปี 2026
  assert.equal(isoYearWeek('2025-12-29'), 202601); // จันทร์ 29 ธ.ค. 2025 เป็นสัปดาห์ที่ 1 ของปี 2026
});

test('ปีงบประมาณ พ.ศ.', () => {
  assert.equal(fiscalYearBE('2026-09-30'), 2569);
  assert.equal(fiscalYearBE('2026-10-01'), 2570);
});

test('rollup คำนวณค่าเฉลี่ยจากผลรวม ไม่ใช่เฉลี่ยของค่าเฉลี่ย', () => {
  const rows = [
    { vstdate: '2026-12-01', total_visits: 10, valid_visits: 10, pass_visits: 10, good_visits: 5, watch_visits: 0, over_visits: 0, sum_total_min: 600 },
    { vstdate: '2026-12-02', total_visits: 30, valid_visits: 30, pass_visits: 15, good_visits: 5, watch_visits: 10, over_visits: 5, sum_total_min: 3600 },
  ];
  const [r] = rollup(rows, () => 'all');
  assert.equal(r.avg_total_min, 105);
  assert.equal(r.pass_120_pct, 62.5);
  assert.equal(r.start_date, '2026-12-01');
  assert.equal(r.end_date, '2026-12-02');
});

test('คอขวด / สถานะ / ช่วงเวลา', () => {
  assert.equal(bottleneck({ avg_wait_screen_min: 10, avg_wait_doctor_min: 40, avg_pharmacy_min: 40 }), 'wait_doctor');
  assert.equal(bottleneck({ avg_wait_screen_min: 50, avg_wait_doctor_min: 40, avg_pharmacy_min: null }), 'wait_screen');
  assert.equal(kpiStatus(120, cfg), 'pass');
  assert.equal(kpiStatus(150, cfg), 'watch');
  assert.equal(kpiStatus(151, cfg), 'over');
  assert.equal(periodOf(7).order, 1);
  assert.equal(periodOf(10).order, 2);
  assert.equal(periodOf(12).order, 3);
  assert.equal(periodOf(15).order, 4);
  assert.equal(periodOf(16).order, 5);
  assert.equal(pct(1, 0), null);
});

test('validateRange', () => {
  assert.deepEqual(validateRange('2026-12-01', '2026-12-31', 92), { from: '2026-12-01', to: '2026-12-31', days: 31 });
  assert.throws(() => validateRange('2026-02-30', '2026-03-01', 92));
  assert.throws(() => validateRange('2026-12-31', '2026-12-01', 92));
  assert.throws(() => validateRange('2026-01-01', '2026-12-31', 92));
  assert.throws(() => validateRange("2026-01-01'; --", '2026-12-31', 92));
});

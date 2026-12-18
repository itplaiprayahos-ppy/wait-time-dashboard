// ฟังก์ชันคำนวณต่อจากผล SQL (pure functions — ทดสอบได้โดยไม่ต้องมีฐานข้อมูล)

const round = (v, d) => (v === null || v === undefined || Number.isNaN(v) ? null : Number(v.toFixed(d)));
export const pct = (n, d) => (d > 0 ? round((100 * n) / d, 2) : null);

/** เพิ่มเปอร์เซ็นต์ตามนิยามเดิม (ตัวหารคือ visit ที่มีเวลาถูกต้อง 1-480 นาที) */
export function withRates(r) {
  return {
    ...r,
    timed_coverage_pct: pct(r.valid_visits, r.total_visits),
    pass_120_pct: pct(r.pass_visits, r.valid_visits),
    good_90_pct: pct(r.good_visits, r.valid_visits),
    watch_121_150_pct: pct(r.watch_visits, r.valid_visits),
    over_150_pct: pct(r.over_visits, r.valid_visits),
  };
}

export function kpiStatus(avg, cfg) {
  if (avg === null || avg === undefined) return null;
  if (avg <= cfg.targetMin) return 'pass';
  if (avg <= cfg.warnMaxMin) return 'watch';
  return 'over';
}

/** จุดคอขวด = ขั้นตอนรอที่มีค่าเฉลี่ยสูงสุด (ลำดับเมื่อเท่ากันตามส่วนที่ 6: แพทย์ > ยา > ซักประวัติ) */
export function bottleneck(r) {
  const cands = [
    ['wait_doctor', r.avg_wait_doctor_min],
    ['pharmacy', r.avg_pharmacy_min],
    ['wait_screen', r.avg_wait_screen_min],
  ];
  let best = null;
  for (const [k, v] of cands) {
    const val = v ?? 0;
    if (best === null || val > best[1]) best = [k, val];
  }
  return best && best[1] > 0 ? best[0] : null;
}

const SUM_KEYS = ['total_visits', 'valid_visits', 'pass_visits', 'good_visits', 'watch_visits', 'over_visits', 'sum_total_min'];

/** รวมแถวที่มี count/sum ตาม key แล้วคำนวณค่าเฉลี่ยใหม่จากผลรวม (ถูกต้องตามนิยาม ไม่ใช่เฉลี่ยของค่าเฉลี่ย) */
export function rollup(rows, keyFn, extraFn = () => ({})) {
  const map = new Map();
  for (const r of rows) {
    const key = keyFn(r);
    let acc = map.get(key);
    if (!acc) {
      acc = { key, ...extraFn(r), _dates: [] };
      for (const k of SUM_KEYS) acc[k] = 0;
      map.set(key, acc);
    }
    for (const k of SUM_KEYS) acc[k] += Number(r[k] || 0);
    if (r.vstdate) acc._dates.push(r.vstdate);
  }
  return [...map.values()].map(({ _dates, ...acc }) => {
    const out = withRates({
      ...acc,
      avg_total_min: acc.valid_visits > 0 ? round(acc.sum_total_min / acc.valid_visits, 1) : null,
    });
    if (_dates.length) {
      _dates.sort();
      out.start_date = _dates[0];
      out.end_date = _dates[_dates.length - 1];
    }
    return out;
  });
}

export const PERIODS = [
  { order: 1, label: 'ช่วงเช้ามืด (ก่อน 08:00 น.)', test: (h) => h < 8 },
  { order: 2, label: 'ช่วงเช้าหลัก (08:00 - 10:59 น.)', test: (h) => h >= 8 && h <= 10 },
  { order: 3, label: 'ช่วงใกล้เที่ยง (11:00 - 12:59 น.)', test: (h) => h >= 11 && h <= 12 },
  { order: 4, label: 'ช่วงบ่าย (13:00 - 15:59 น.)', test: (h) => h >= 13 && h <= 15 },
  { order: 5, label: 'นอกเวลาราชการ (16:00 น. เป็นต้นไป)', test: () => true },
];
export const periodOf = (h) => PERIODS.find((p) => p.test(h));

/** ISO week แบบ YEARWEEK(d, 3) ของ MySQL เช่น 202650 */
export function isoYearWeek(dateStr) {
  const [y, mo, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  const day = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - day);
  const isoYear = dt.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const week = Math.ceil(((dt - yearStart) / 86400000 + 1) / 7);
  return isoYear * 100 + week;
}

/** ปีงบประมาณ พ.ศ. (ต.ค. ขึ้นปีงบใหม่) */
export function fiscalYearBE(dateStr) {
  const [y, m] = dateStr.split('-').map(Number);
  return m >= 10 ? y + 544 : y + 543;
}

export function buildDashboard({ overview, departments, hourly, daily, groups }, cfg) {
  const ov = withRates(overview);

  const deptRows = departments.map((r) => {
    const x = withRates(r);
    const name = r.department || (r.depcode === 'UNKNOWN' ? 'ไม่ระบุแผนก' : `ไม่ระบุแผนก (${r.depcode})`);
    return {
      ...x,
      department_name: name,
      kpi_status: kpiStatus(r.avg_total_min, cfg),
      bottleneck: bottleneck(r),
      pct_screen_start: pct(r.has_screen_start, r.total_visits),
      pct_screen_end: pct(r.has_screen_end, r.total_visits),
      pct_doctor_start: pct(r.has_doctor_start, r.total_visits),
      pct_doctor_end: pct(r.has_doctor_end, r.total_visits),
      pct_pharmacy_or_exit: pct(r.has_exit_time, r.total_visits),
      full_completeness_pct: pct(r.full_complete, r.total_visits),
    };
  });

  const deptBottleneck = deptRows
    .filter((r) => r.valid_visits >= 10)
    .sort((a, b) => (b.avg_total_min ?? -1) - (a.avg_total_min ?? -1) || b.total_visits - a.total_visits);

  const dataQuality = [...deptRows].sort(
    (a, b) => (a.full_completeness_pct ?? 0) - (b.full_completeness_pct ?? 0) || b.total_visits - a.total_visits,
  );

  const hourlyRows = hourly.map((r) => ({
    ...withRates(r),
    hour_slot: `${String(r.reg_hour).padStart(2, '0')}:00 - ${String(r.reg_hour).padStart(2, '0')}:59`,
  }));

  const periods = rollup(
    hourly,
    (r) => periodOf(r.reg_hour).order,
    (r) => ({ period_order: periodOf(r.reg_hour).order, period_label: periodOf(r.reg_hour).label }),
  ).sort((a, b) => a.period_order - b.period_order);

  const dailyRows = daily.map((r) => withRates(r));
  const weekly = rollup(daily, (r) => isoYearWeek(r.vstdate), (r) => ({ year_week: isoYearWeek(r.vstdate) })).sort(
    (a, b) => a.year_week - b.year_week,
  );
  const monthly = rollup(
    daily,
    (r) => r.vstdate.slice(0, 7),
    (r) => ({ ym: r.vstdate.slice(0, 7), fiscal_year_be: fiscalYearBE(r.vstdate) }),
  ).sort((a, b) => a.ym.localeCompare(b.ym));

  const groupRows = groups.map((r) => {
    const appt = r.is_appt === null ? 'ไม่ทราบ (ไม่มีตาราง oapp)' : r.is_appt ? 'ผู้ป่วยนัดหมาย' : 'ผู้ป่วยทั่วไป (Walk-in)';
    const lab = r.has_labxray ? 'มีตรวจ Lab/X-Ray' : 'ไม่มี Lab/X-Ray';
    return { ...withRates(r), patient_group: `${appt} - ${lab}`, main_bottleneck: bottleneck(r) };
  });

  return {
    overview: { ...ov, kpi_status: kpiStatus(ov.avg_total_min, cfg) },
    departments: deptBottleneck,
    dataQuality,
    hourly: hourlyRows,
    periods,
    daily: dailyRows,
    weekly,
    monthly,
    groups: groupRows,
  };
}

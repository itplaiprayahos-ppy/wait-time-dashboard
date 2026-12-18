// แปลงชุดคิวรี่มาตรฐาน OPD_WAIT_TIME_KPI_STANDARD_QUERIES.sql (MySQL) เป็น PostgreSQL สำหรับ HOSxP XE 4
// สร้าง SQL ตามโครงสร้างจริงของฐาน (ตาราง/คอลัมน์ที่มีอยู่) — SELECT เท่านั้น
import { config } from './config.js';
import { hasTable, hasCol, colType } from './schema.js';

const isTimestampType = (t) => Boolean(t && t.startsWith('timestamp'));

/** a = b โดย cast ::text เฉพาะเมื่อชนิดข้อมูลสองฝั่งต่างกัน (เพื่อให้ยังใช้ index ได้) */
function eq(s, [ta, ca, aa], [tb, cb, ab]) {
  const same = colType(s, ta, ca) === colType(s, tb, cb);
  return same ? `${ab}.${cb} = ${aa}.${ca}` : `${ab}.${cb}::text = ${aa}.${ca}::text`;
}

/** '::text' เมื่อ table.vn ต่างชนิดกับ ovst.vn */
const cast = (s, table) => (colType(s, table, 'vn') === colType(s, 'ovst', 'vn') ? '' : '::text');

/** เวลาของคอลัมน์ service_time เป็น timestamp (NULL หากว่าง / 00:00:00 / ไม่มีคอลัมน์) */
function svtTime(s, col) {
  if (!hasCol(s, 'service_time', col)) return 'NULL::timestamp';
  if (isTimestampType(colType(s, 'service_time', col))) return `svt.${col}`;
  return `(o.vstdate + NULLIF(NULLIF(btrim(svt.${col}::text), ''), '00:00:00')::time)`;
}

const OST_RE = /^ost:([A-Za-z0-9_-]+):(begin|end)$/i;

/** รายการจุดเวลาที่มาจาก ovst_service_time ใน mapping ปัจจุบัน -> [{spec, code, edge, alias}] */
function ostPoints(s) {
  if (!hasCol(s, 'ovst_service_time', 'ovst_service_time_type_code')) return [];
  const specs = [...new Set(Object.values(config.mapping).filter((v) => v && OST_RE.test(v)))];
  return specs.map((spec, i) => {
    const [, code, edge] = spec.match(OST_RE);
    return { spec, code, edge: edge.toLowerCase(), alias: `p${i}` };
  });
}

/** จุดเวลาตาม spec (serviceN หรือ ost:CODE:begin|end) เป็น timestamp หรือ NULL */
function point(s, spec) {
  if (!spec) return 'NULL::timestamp';
  if (OST_RE.test(spec)) {
    const p = ostPoints(s).find((x) => x.spec === spec);
    return p ? `ost.${p.alias}` : 'NULL::timestamp';
  }
  return svtTime(s, spec);
}

/** มีข้อมูลรองรับจุดเวลานี้ในฐานหรือไม่ */
export function pointAvailable(s, spec) {
  if (!spec) return false;
  if (OST_RE.test(spec)) return hasCol(s, 'ovst_service_time', 'ovst_service_time_type_code');
  return hasCol(s, 'service_time', spec);
}

/** TIMESTAMPDIFF(MINUTE, a, b) ของ MySQL */
const mins = (a, b) => `trunc(extract(epoch FROM (${b} - ${a})) / 60)::int`;

/**
 * CTE กลาง: prm (พารามิเตอร์ $1,$2) -> b (เวลาแต่ละจุดต่อ visit) -> m (นาทีแต่ละช่วง)
 * ตัดผู้ป่วยห้องฉุกเฉิน (er_regist) ออกเหมือนต้นฉบับ
 */
/** เวลาแลป (สั่ง -> รายงานผล) ใช้ได้เมื่อ lab_head มีคอลัมน์วันที่+เวลาครบ */
export function labTimingEnabled(s) {
  return ['vn', 'order_date', 'order_time', 'report_date', 'report_time'].every((c) => hasCol(s, 'lab_head', c));
}

export function baseCte(s, { groups = false, lab = false } = {}) {
  const mp = config.mapping;
  const useRx = hasCol(s, 'rx_stat', 'vn') && hasCol(s, 'rx_stat', 'dispense_datetime');
  const useEr = hasCol(s, 'er_regist', 'vn');

  const t0 = isTimestampType(colType(s, 'ovst', 'vsttime'))
    ? 'o.vsttime'
    : `(o.vstdate + NULLIF(btrim(o.vsttime::text), '')::time)`;

  const depParts = [];
  if (hasCol(s, 'service_time', config.depColumn)) {
    depParts.push(`NULLIF(btrim(svt.${config.depColumn}::text), '')`);
  }
  if (hasCol(s, 'ovst', 'main_dep')) depParts.push(`NULLIF(btrim(o.main_dep::text), '')`);
  depParts.push(`'UNKNOWN'`);

  // ตารางรองถูกรวมเป็นชุดต่อ VN ก่อน (เฉพาะ VN ในช่วงวันที่) แล้วค่อย hash join
  // เร็วกว่า subquery ต่อแถว และไม่นับ visit ซ้ำเมื่อ 1 VN มีหลายแถว
  const vnIn = (table, alias) => `${alias}.vn${cast(s, table)} IN (SELECT vn${cast(s, table)} FROM vis)`;
  const ctes = [];
  const joins = [];
  if (useRx) {
    ctes.push(`rx AS (
  SELECT r.vn, MAX(r.dispense_datetime)::timestamp AS dispense_ts
  FROM rx_stat r WHERE ${vnIn('rx_stat', 'r')} GROUP BY r.vn
)`);
    joins.push(`LEFT JOIN rx ON ${eq(s, ['ovst', 'vn', 'o'], ['rx_stat', 'vn', 'rx'])}`);
  }
  const ost = ostPoints(s);
  if (ost.length) {
    // เวลาเริ่มแรกสุด / เสร็จล่าสุด ต่อ VN ต่อจุดบริการ (1 VN มีได้หลายแถวเมื่อเปิดหน้าจอหลายครั้ง)
    const cols = ost
      .map(
        (p) =>
          `(${p.edge === 'begin' ? 'MIN(t.service_begin_datetime)' : 'MAX(t.service_end_datetime)'}` +
          ` FILTER (WHERE t.ovst_service_time_type_code = '${p.code}'))::timestamp AS ${p.alias}`,
      )
      .join(',\n    ');
    const codes = [...new Set(ost.map((p) => `'${p.code}'`))].join(', ');
    ctes.push(`ost AS (
  SELECT t.vn,
    ${cols}
  FROM ovst_service_time t
  WHERE ${vnIn('ovst_service_time', 't')} AND t.ovst_service_time_type_code IN (${codes})
  GROUP BY t.vn
)`);
    joins.push(`LEFT JOIN ost ON ${eq(s, ['ovst', 'vn', 'o'], ['ovst_service_time', 'vn', 'ost'])}`);
  }
  if (useEr) {
    ctes.push(`er AS (SELECT DISTINCT e.vn FROM er_regist e WHERE ${vnIn('er_regist', 'e')})`);
    joins.push(`LEFT JOIN er ON ${eq(s, ['ovst', 'vn', 'o'], ['er_regist', 'vn', 'er'])}`);
  }

  const useLab = lab && labTimingEnabled(s);
  if (useLab) {
    // 1 visit มีหลายใบสั่ง: เวลาสั่งแรกสุด -> เวลารายงานผลล่าสุด
    ctes.push(`lt AS (
  SELECT t.vn,
    MIN(t.order_date + NULLIF(btrim(t.order_time::text), '')::time) AS lab_order_ts,
    MAX(t.report_date + NULLIF(btrim(t.report_time::text), '')::time) AS lab_report_ts
  FROM lab_head t CROSS JOIN prm
  WHERE ${vnIn('lab_head', 't')} AND t.order_date BETWEEN prm.d_from AND prm.d_to
  GROUP BY t.vn
)`);
    joins.push(`LEFT JOIN lt ON ${eq(s, ['ovst', 'vn', 'o'], ['lab_head', 'vn', 'lt'])}`);
  }

  const groupCols = [];
  if (groups) {
    if (hasCol(s, 'oapp', 'hn') && hasCol(s, 'oapp', 'nextdate')) {
      ctes.push(`ap AS (
  SELECT DISTINCT a.hn, a.nextdate FROM oapp a CROSS JOIN prm
  WHERE a.nextdate BETWEEN prm.d_from AND prm.d_to
)`);
      joins.push(`LEFT JOIN ap ON ${eq(s, ['ovst', 'hn', 'o'], ['oapp', 'hn', 'ap'])} AND ap.nextdate = o.vstdate`);
      groupCols.push('(ap.hn IS NOT NULL) AS is_appt');
    } else {
      groupCols.push('NULL::boolean AS is_appt');
    }
    const flags = [];
    for (const [table, alias, dateCol] of [
      ['lab_head', 'lb', 'order_date'],
      ['xray_report', 'xr', 'request_date'],
    ]) {
      if (!hasCol(s, table, 'vn')) continue;
      // กรองวันที่สั่งตรวจตามต้นฉบับ (ช่วยให้ใช้ index บนตารางใหญ่)
      const dateCond = hasCol(s, table, dateCol) ? ` AND t.${dateCol} BETWEEN prm.d_from AND prm.d_to` : '';
      ctes.push(
        `${alias} AS (SELECT DISTINCT t.vn FROM ${table} t CROSS JOIN prm WHERE ${vnIn(table, 't')}${dateCond})`,
      );
      joins.push(`LEFT JOIN ${alias} ON ${eq(s, ['ovst', 'vn', 'o'], [table, 'vn', alias])}`);
      flags.push(`${alias}.vn IS NOT NULL`);
    }
    groupCols.push(`(${flags.length ? flags.join(' OR ') : 'false'}) AS has_labxray`);
  }

  return `
WITH prm AS (
  SELECT $1::date AS d_from, $2::date AS d_to
),
vis AS (
  SELECT o.vn FROM ovst o CROSS JOIN prm WHERE o.vstdate BETWEEN prm.d_from AND prm.d_to
),${ctes.length ? '\n' + ctes.join(',\n') + ',' : ''}
b AS (
  SELECT
    o.vstdate,
    COALESCE(${depParts.join(', ')}) AS depcode,
    ${t0} AS t0,
    ${point(s, mp.screenStart)} AS ts_scr_start,
    ${point(s, mp.screenEnd)} AS ts_scr_end,
    ${point(s, mp.doctorStart)} AS ts_doc_start,
    ${point(s, mp.doctorEnd)} AS ts_doc_end,
    ${point(s, mp.rxArrive)} AS ts_rx_arrive,
    ${point(s, mp.rxDone)} AS ts_rx_done,
    ${point(s, mp.payStart)} AS ts_pay_start,
    ${point(s, mp.payEnd)} AS ts_pay_end,
    ${useLab ? 'lt.lab_order_ts' : 'NULL::timestamp'} AS ts_lab_order,
    ${useLab ? 'lt.lab_report_ts' : 'NULL::timestamp'} AS ts_lab_report,
    ${useRx ? 'rx.dispense_ts' : 'NULL::timestamp'} AS ts_dispense${groupCols.length ? ',\n    ' + groupCols.join(',\n    ') : ''}
  FROM ovst o
  CROSS JOIN prm
  LEFT JOIN service_time svt ON ${eq(s, ['ovst', 'vn', 'o'], ['service_time', 'vn', 'svt'])}
  ${joins.join('\n  ')}
  WHERE o.vstdate BETWEEN prm.d_from AND prm.d_to
  ${useEr ? 'AND er.vn IS NULL' : ''}
  ${config.excludeDepcodes.length ? `AND COALESCE(${depParts.join(', ')}) NOT IN (${config.excludeDepcodes.map((c) => `'${c}'`).join(', ')})` : ''}
),
m AS (
  SELECT
    b.*,
    extract(hour FROM b.t0)::int AS reg_hour,
    ${mins('b.t0', 'COALESCE(b.ts_dispense, b.ts_rx_done, b.ts_rx_arrive, b.ts_doc_end)')} AS total_min,
    ${mins('b.t0', 'b.ts_scr_start')} AS wait_scr_min,
    ${mins('b.ts_scr_start', 'b.ts_scr_end')} AS scr_min,
    ${mins('b.ts_scr_end', 'b.ts_doc_start')} AS wait_doc_min,
    ${mins('b.ts_doc_start', 'b.ts_doc_end')} AS doc_min,
    ${mins('b.ts_rx_arrive', 'COALESCE(b.ts_dispense, b.ts_rx_done)')} AS pharm_min,
    ${mins('b.ts_pay_start', 'b.ts_pay_end')} AS pay_min,
    ${mins('b.ts_lab_order', 'b.ts_lab_report')} AS lab_min
  FROM b
)`;
}

// ---------- ส่วนประกอบ aggregate ----------
const C = () => config;
const VALID = () => `m.total_min BETWEEN 1 AND ${C().maxValidMin}`;
const cnt = (cond) => `COUNT(*) FILTER (WHERE ${cond})`;
const avgStep = (col, lo = 0) =>
  `ROUND((AVG(m.${col}) FILTER (WHERE m.${col} BETWEEN ${lo} AND ${C().maxValidMin}))::numeric, 1)`;
const pctl = (p) =>
  `ROUND((percentile_cont(${p}) WITHIN GROUP (ORDER BY m.total_min) FILTER (WHERE ${VALID()}))::numeric, 1)`;

const kpiCounts = () => `
    COUNT(*) AS total_visits,
    ${cnt(VALID())} AS valid_visits,
    ${cnt(`m.total_min BETWEEN 1 AND ${C().targetMin}`)} AS pass_visits,
    ${cnt(`m.total_min BETWEEN 1 AND ${C().goodMin}`)} AS good_visits,
    ${cnt(`m.total_min > ${C().targetMin} AND m.total_min <= ${C().warnMaxMin}`)} AS watch_visits,
    ${cnt(`m.total_min > ${C().warnMaxMin} AND m.total_min <= ${C().maxValidMin}`)} AS over_visits,
    COALESCE(SUM(m.total_min) FILTER (WHERE ${VALID()}), 0) AS sum_total_min,
    ${avgStep('total_min', 1)} AS avg_total_min`;

const stepAvgs = () => `
    ${avgStep('wait_scr_min')} AS avg_wait_screen_min,
    ${avgStep('scr_min')} AS avg_screening_min,
    ${avgStep('wait_doc_min')} AS avg_wait_doctor_min,
    ${avgStep('doc_min')} AS avg_doctor_exam_min,
    ${avgStep('pharm_min')} AS avg_pharmacy_min,
    ${avgStep('pay_min')} AS avg_payment_min`;

/** เปอร์เซ็นไทล์เวลารอผลแลป (ใช้มัธยฐาน เพราะกระจายเบ้ขวา) */
const labPctl = (p) =>
  `ROUND((percentile_cont(${p}) WITHIN GROUP (ORDER BY m.lab_min) FILTER (WHERE m.lab_min BETWEEN 0 AND ${C().maxValidMin}))::numeric, 1)`;

/** ค่าเฉลี่ยเป็นวินาที (สำหรับแสดง HH:MM:SS) — ใช้นาทีชุดเดียวกับค่าเฉลี่ยนาที */
const avgSec = (col, lo = 0) =>
  `ROUND((AVG(m.${col}) FILTER (WHERE m.${col} BETWEEN ${lo} AND ${C().maxValidMin}))::numeric * 60)::int`;

// ส่วนที่ 1 : ภาพรวมผู้บริหาร
export const overviewSql = (s) => `${baseCte(s, { lab: true })}
SELECT ${kpiCounts()},
    ${pctl(0.5)} AS median_total_min,
    ${pctl(0.9)} AS p90_total_min,${stepAvgs()},
    ${avgSec('total_min', 1)} AS avg_total_sec,
    ${avgSec('wait_scr_min')} AS avg_wait_screen_sec,
    ${avgSec('scr_min')} AS avg_screening_sec,
    ${avgSec('wait_doc_min')} AS avg_wait_doctor_sec,
    ${avgSec('doc_min')} AS avg_doctor_exam_sec,
    ${avgSec('pharm_min')} AS avg_pharmacy_sec,
    ${avgSec('pay_min')} AS avg_payment_sec,
    ${cnt(`m.lab_min BETWEEN 0 AND ${C().maxValidMin}`)} AS lab_visits,
    ${labPctl(0.5)} AS median_lab_min,
    ${labPctl(0.9)} AS p90_lab_min
FROM m`;

// ส่วนที่ 2 + 5 : รายแผนก (คอขวด) และความครบถ้วนการลงเวลา
export function departmentSql(s) {
  const hasDept = hasCol(s, 'kskdepartment', 'depcode') && hasCol(s, 'kskdepartment', 'department');
  return `${baseCte(s)}
SELECT
    m.depcode,
    ${hasDept ? 'MAX(d.department)' : 'NULL::text'} AS department,${kpiCounts()},${stepAvgs()},
    ${cnt('m.ts_scr_start IS NOT NULL')} AS has_screen_start,
    ${cnt('m.ts_scr_end IS NOT NULL')} AS has_screen_end,
    ${cnt('m.ts_doc_start IS NOT NULL')} AS has_doctor_start,
    ${cnt('m.ts_doc_end IS NOT NULL')} AS has_doctor_end,
    ${cnt('COALESCE(m.ts_dispense, m.ts_rx_done, m.ts_rx_arrive) IS NOT NULL')} AS has_exit_time,
    ${cnt(
      'm.ts_scr_start IS NOT NULL AND m.ts_doc_start IS NOT NULL AND m.ts_doc_end IS NOT NULL AND COALESCE(m.ts_dispense, m.ts_rx_done, m.ts_rx_arrive) IS NOT NULL',
    )} AS full_complete
FROM m
${
  hasDept
    ? `LEFT JOIN (
  SELECT depcode::text AS depcode, MAX(department) AS department
  FROM kskdepartment GROUP BY depcode
) d ON d.depcode = m.depcode`
    : ''
}
GROUP BY m.depcode
HAVING COUNT(*) >= 10
ORDER BY m.depcode`;
}

// ส่วนที่ 3 : รายชั่วโมง (ช่วงเวลาบริการรวมจากผลนี้ใน JS)
export const hourlySql = (s) => `${baseCte(s)}
SELECT m.reg_hour,${kpiCounts()}
FROM m
WHERE m.reg_hour IS NOT NULL
GROUP BY m.reg_hour
ORDER BY m.reg_hour`;

// ส่วนที่ 4 : รายวัน (รายสัปดาห์/รายเดือน/ปีงบประมาณ รวมจากผลนี้ใน JS)
export const dailySql = (s) => `${baseCte(s)}
SELECT m.vstdate,${kpiCounts()}
FROM m
GROUP BY m.vstdate
ORDER BY m.vstdate`;

// ส่วนที่ 6 : ผู้ป่วยนัด vs Walk-in และมี Lab/X-Ray vs ไม่มี
export const groupSql = (s) => `${baseCte(s, { groups: true })}
SELECT m.is_appt, m.has_labxray,${kpiCounts()},${stepAvgs()}
FROM m
GROUP BY m.is_appt, m.has_labxray
ORDER BY total_visits DESC`;

// ส่วนที่ 0.1 : ตรวจว่าบันทึกเวลาในคอลัมน์ชุดใด (14 วันล่าสุด)
export function schemaCheckSql(s) {
  // ทุกคอลัมน์ serviceN ที่มี เพื่อช่วยหาคอลัมน์ที่บันทึกเวลาจริง (เช่น จุดชำระเงิน)
  const cols = Object.keys(s.tables.service_time || {})
    .filter((c) => /^service\d+$/.test(c))
    .sort((a, b) => Number(a.slice(7)) - Number(b.slice(7)));
  const parts = cols.map(
    (c) => `COUNT(*) FILTER (WHERE NULLIF(NULLIF(btrim(svt.${c}::text), ''), '00:00:00') IS NOT NULL) AS ${c}`,
  );
  return {
    cols,
    sql: `
SELECT COUNT(*) AS total_rows_14d${parts.length ? ',\n  ' + parts.join(',\n  ') : ''}
FROM ovst o
JOIN service_time svt ON ${eq(s, ['ovst', 'vn', 'o'], ['service_time', 'vn', 'svt'])}
WHERE o.vstdate BETWEEN CURRENT_DATE - 14 AND CURRENT_DATE`,
  };
}

/**
 * ลำดับเวลาของแต่ละคอลัมน์ serviceN: มัธยฐานนาทีหลังลงทะเบียน (14 วันล่าสุด)
 * ใช้ดูว่าโรงพยาบาลบันทึกจุดใดในคอลัมน์ใด — ผลเป็นสถิติรวมเท่านั้น
 */
export function serviceTimingSql(s, cols) {
  const t0 = isTimestampType(colType(s, 'ovst', 'vsttime'))
    ? 'o.vsttime'
    : `(o.vstdate + NULLIF(btrim(o.vsttime::text), '')::time)`;
  const values = cols.map((c) => `('${c}', ${mins(t0, svtTime(s, c))})`).join(',\n    ');
  return `
SELECT v.col,
  COUNT(*) AS n,
  ROUND((percentile_cont(0.5) WITHIN GROUP (ORDER BY v.m))::numeric, 1) AS median_min_after_reg,
  ROUND((percentile_cont(0.25) WITHIN GROUP (ORDER BY v.m))::numeric, 1) AS p25_min,
  ROUND((percentile_cont(0.75) WITHIN GROUP (ORDER BY v.m))::numeric, 1) AS p75_min
FROM ovst o
JOIN service_time svt ON ${eq(s, ['ovst', 'vn', 'o'], ['service_time', 'vn', 'svt'])}
CROSS JOIN LATERAL (VALUES
    ${values}
) AS v(col, m)
WHERE o.vstdate BETWEEN CURRENT_DATE - 14 AND CURRENT_DATE
  AND v.m BETWEEN -60 AND ${config.maxValidMin}
GROUP BY v.col
ORDER BY median_min_after_reg`;
}

/** เทียบคู่คอลัมน์ใน visit เดียวกัน: % ที่ b บันทึกหลัง a และมัธยฐานห่างกันกี่นาที */
export function servicePairSql(s, orderedCols) {
  const pairs = [];
  for (let i = 0; i < orderedCols.length; i++)
    for (let j = i + 1; j < orderedCols.length; j++) pairs.push([orderedCols[i], orderedCols[j]]);
  if (!pairs.length) return null;
  const values = pairs
    .map(([a, b]) => `('${a}', '${b}', ${mins(svtTime(s, a), svtTime(s, b))})`)
    .join(',\n    ');
  return `
SELECT v.a, v.b,
  COUNT(*) AS both_n,
  ROUND(100.0 * COUNT(*) FILTER (WHERE v.m >= 0) / COUNT(*), 1) AS pct_b_after_a,
  ROUND((percentile_cont(0.5) WITHIN GROUP (ORDER BY v.m))::numeric, 1) AS median_gap_min
FROM ovst o
JOIN service_time svt ON ${eq(s, ['ovst', 'vn', 'o'], ['service_time', 'vn', 'svt'])}
CROSS JOIN LATERAL (VALUES
    ${values}
) AS v(a, b, m)
WHERE o.vstdate BETWEEN CURRENT_DATE - 14 AND CURRENT_DATE
  AND v.m IS NOT NULL
GROUP BY v.a, v.b
HAVING COUNT(*) >= 20
ORDER BY v.a, v.b`;
}

export const dataRangeSql = `SELECT MIN(vstdate) AS min_date, MAX(vstdate) AS max_date FROM ovst`;

export function features(s) {
  return {
    rx_stat: hasCol(s, 'rx_stat', 'vn') && hasCol(s, 'rx_stat', 'dispense_datetime'),
    er_regist: hasCol(s, 'er_regist', 'vn'),
    kskdepartment: hasTable(s, 'kskdepartment'),
    dep_column: hasCol(s, 'service_time', config.depColumn),
    main_dep: hasCol(s, 'ovst', 'main_dep'),
    excluded_depcodes: config.excludeDepcodes,
    oapp: hasCol(s, 'oapp', 'nextdate'),
    lab_head: hasCol(s, 'lab_head', 'vn'),
    xray_report: hasCol(s, 'xray_report', 'vn'),
    ovst_service_time: hasCol(s, 'ovst_service_time', 'ovst_service_time_type_code'),
    payment: paymentEnabled(s),
    lab_timing: labTimingEnabled(s),
  };
}

export function paymentEnabled(s) {
  return pointAvailable(s, config.mapping.payStart) && pointAvailable(s, config.mapping.payEnd);
}

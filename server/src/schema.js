// ตรวจโครงสร้างตาราง HOSxP ที่ใช้งาน (อ่าน information_schema เท่านั้น ไม่มีข้อมูลผู้ป่วย)
import { query } from './db.js';
import { config } from './config.js';

export const TABLES = [
  'ovst',
  'service_time',
  'rx_stat',
  'er_regist',
  'kskdepartment',
  'oapp',
  'lab_head',
  'xray_report',
  'ovst_service_time',
];
// หมายเหตุ: ใช้เฉพาะคอลัมน์ vn, hn, vstdate, vsttime, main_dep, serviceN, rx_stat.dispense_datetime,
// oapp.nextdate, lab_head.order_date, xray_report.request_date, kskdepartment.department

let cached = null;

export async function loadSchema(force = false) {
  if (cached && !force) return cached;
  const rows = await query(
    `SELECT table_name, column_name, data_type
       FROM information_schema.columns
      WHERE table_schema = $1 AND table_name = ANY($2::text[])
      ORDER BY table_name, ordinal_position`,
    [config.schema, TABLES],
  );
  const tables = {};
  for (const r of rows) {
    if (config.disabledTables.includes(r.table_name)) continue;
    (tables[r.table_name] ||= {})[r.column_name] = r.data_type;
  }
  const missingRequired = ['ovst', 'service_time'].filter((t) => !tables[t]);
  if (missingRequired.length) {
    throw new Error(
      `ไม่พบตาราง ${missingRequired.join(', ')} ในสคีมา "${config.schema}" — ตรวจ PGSCHEMA และสิทธิ์ของบัญชีฐานข้อมูล`,
    );
  }
  cached = { tables };
  return cached;
}

export const hasTable = (s, t) => Boolean(s.tables[t]);
export const hasCol = (s, t, c) => Boolean(s.tables[t]?.[c]);
export const colType = (s, t, c) => s.tables[t]?.[c] ?? null;

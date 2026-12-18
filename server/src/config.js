import 'dotenv/config';

const int = (v, d) => {
  const n = Number.parseInt(v ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : d;
};

/*
 * ชุดจุดเวลา (time point) แต่ละจุดระบุได้ 2 แบบ:
 *   serviceN                 = คอลัมน์ใน service_time
 *   ost:<TYPE_CODE>:begin|end = เวลาเริ่มแรกสุด / เสร็จล่าสุดใน ovst_service_time ตามรหัสจุดบริการ
 *                               เช่น ost:OPD-DOCTOR:begin
 */
export const TIME_MAPPINGS = {
  // ตามเอกสารส่วนที่ 7.1
  standard: {
    screenStart: 'service1', // T1 เริ่มซักประวัติ
    screenEnd: 'service2', //   T1b เสร็จซักประวัติ
    doctorStart: 'service4', // T2 เข้าพบแพทย์
    doctorEnd: 'service5', //   T2b พบแพทย์เสร็จ
    rxArrive: 'service6', //    ส่งห้องยา
    rxDone: 'service7', //      รับยาเสร็จ
    payStart: null,
    payEnd: null,
    depColumn: 'service4_dep',
  },
  extended: {
    screenStart: 'service4',
    screenEnd: 'service11',
    doctorStart: 'service5',
    doctorEnd: 'service12',
    rxArrive: 'service6',
    rxDone: 'service19',
    payStart: null,
    payEnd: null,
    depColumn: 'service4_dep',
  },
  // HOSxP XE 4 ที่ serviceN เก็บ "เวลาเสร็จ" ของแต่ละจุด และเวลาเริ่มอยู่ใน ovst_service_time
  // (ตรวจเทียบกับข้อมูลจริงของ รพ. แล้ว: service1≈คัดกรองเสร็จ, service2=แพทย์ตรวจเสร็จ,
  //  service5=ห้องยารับใบสั่ง, service7=จ่ายยาเสร็จ, service6=ชำระเงินเสร็จ)
  xe4: {
    screenStart: 'ost:OPD-SCREEN:begin',
    screenEnd: 'service1',
    doctorStart: 'ost:OPD-DOCTOR:begin',
    doctorEnd: 'service2',
    rxArrive: 'service5',
    rxDone: 'service7',
    payStart: 'service7',
    payEnd: 'service6',
    depColumn: 'service2_dep',
  },
};

const mappingName = (process.env.TIME_MAPPING || 'standard').toLowerCase();
if (!TIME_MAPPINGS[mappingName]) {
  throw new Error(`TIME_MAPPING ต้องเป็น ${Object.keys(TIME_MAPPINGS).join(' / ')} (ได้ "${mappingName}")`);
}

const ident = (v, d) => {
  const s = String(v || d).trim();
  if (!/^[a-z_][a-z0-9_]*$/i.test(s)) throw new Error(`ชื่อคอลัมน์/สคีมาไม่ถูกต้อง: ${s}`);
  return s;
};

export const POINT_RE = /^(?:[a-z_][a-z0-9_]*|ost:[A-Za-z0-9_-]+:(?:begin|end))$/i;

// กำหนดทับรายจุดได้ เช่น COL_DOCTOR_START=ost:OPD-DOCTOR:begin หรือ COL_DOCTOR_START=service3
const OVERRIDE_ENV = {
  screenStart: 'COL_SCREEN_START',
  screenEnd: 'COL_SCREEN_END',
  doctorStart: 'COL_DOCTOR_START',
  doctorEnd: 'COL_DOCTOR_END',
  rxArrive: 'COL_RX_ARRIVE',
  rxDone: 'COL_RX_DONE',
  payStart: 'PAYMENT_START_COLUMN',
  payEnd: 'PAYMENT_END_COLUMN',
};
const { depColumn: presetDep, ...presetPoints } = TIME_MAPPINGS[mappingName];
const mapping = { ...presetPoints };
for (const [k, env] of Object.entries(OVERRIDE_ENV)) {
  const v = (process.env[env] || '').trim();
  if (v) {
    if (!POINT_RE.test(v)) throw new Error(`${env} ไม่ถูกต้อง: ${v}`);
    mapping[k] = v;
  }
}

export const config = {
  port: int(process.env.PORT, 3001),
  schema: ident(process.env.PGSCHEMA, 'public'),
  mappingName,
  mapping,
  depColumn: ident(process.env.DEP_COLUMN, presetDep),
  targetMin: int(process.env.TARGET_MIN, 120),
  goodMin: int(process.env.GOOD_MIN, 90),
  warnMaxMin: int(process.env.WARN_MAX_MIN, 150),
  maxValidMin: int(process.env.MAX_VALID_MIN, 480),
  maxRangeDays: int(process.env.MAX_RANGE_DAYS, 92),
  cacheTtlSec: int(process.env.CACHE_TTL_SEC, 60),
  statementTimeoutMs: int(process.env.STATEMENT_TIMEOUT_MS, 60000),
  // รหัสแผนกที่ไม่นับใน KPI (เช่น ไตเทียม ฉีดยา-ทำแผล) รับเฉพาะ A-Z 0-9 . _ - เพื่อใส่ใน SQL ได้ปลอดภัย
  excludeDepcodes: [...new Set((process.env.EXCLUDE_DEPCODES || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^[A-Za-z0-9._-]{1,20}$/.test(s)))],
  disabledTables: (process.env.DISABLE_TABLES || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
};

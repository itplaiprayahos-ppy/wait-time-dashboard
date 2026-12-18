// สร้างไฟล์ SQL (PostgreSQL) ชุดเดียวกับที่ API ใช้ สำหรับนำไปรันเองใน pgAdmin / DBeaver / psql
// ใช้: npm run export-sql  (อ่าน TIME_MAPPING จาก .env หากมี)
// สมมติว่ามีตารางเสริมครบ และ vn เป็นชนิดเดียวกันทุกตาราง — ถ้าไม่มีตารางใดให้ลบส่วนนั้นออก
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../src/config.js';
import { overviewSql, departmentSql, hourlySql, dailySql, groupSql, schemaCheckSql } from '../src/sql.js';

const v = 'character varying';
const t = 'time without time zone';
const svt = { vn: v, vstdate: 'date', [config.depColumn]: v };
for (let i = 1; i <= 20; i++) svt[`service${i}`] = t;
const s = {
  tables: {
    ovst: { vn: v, hn: v, vstdate: 'date', vsttime: t, main_dep: v },
    service_time: svt,
    rx_stat: { vn: v, dispense_datetime: 'timestamp without time zone' },
    er_regist: { vn: v },
    kskdepartment: { depcode: v, department: v },
    oapp: { hn: v, nextdate: 'date' },
    lab_head: { vn: v, order_date: 'date', order_time: 'time', report_date: 'date', report_time: 'time' },
    xray_report: { vn: v, request_date: 'date' },
    ovst_service_time: {
      vn: v,
      ovst_service_time_type_code: v,
      service_begin_datetime: 'timestamp without time zone',
      service_end_datetime: 'timestamp without time zone',
    },
  },
};

const withDates = (sql) =>
  sql.replace('SELECT $1::date AS d_from, $2::date AS d_to', "SELECT DATE '2026-11-01' AS d_from, DATE '2026-11-30' AS d_to  -- << แก้ช่วงวันที่ตรงนี้");

const head = `/* ============================================================================
   ชุดคำสั่ง SQL ระยะเวลารอคอยผู้ป่วยนอก (OPD <= ${config.targetMin} นาที) — ฉบับ PostgreSQL สำหรับ HOSxP XE 4
   แปลงจาก OPD_WAIT_TIME_KPI_STANDARD_QUERIES.sql (MySQL) — READ-ONLY (SELECT เท่านั้น)
   ชุดคอลัมน์เวลา: ${config.mappingName} (${Object.values(config.mapping).join(', ')})
   เกณฑ์: ดีมาก <= ${config.goodMin} | ผ่าน <= ${config.targetMin} | เฝ้าระวัง <= ${config.warnMaxMin} | ตัดค่าเกิน ${config.maxValidMin} นาที
   หมายเหตุ:
   - แก้ช่วงวันที่ในบรรทัด prm ของแต่ละคิวรี่
   - ถ้าฐานไม่มี rx_stat / er_regist / oapp / lab_head / xray_report ให้ลบส่วน JOIN/EXISTS นั้นออก
     (หน้าเว็บ/API ตรวจและปรับให้อัตโนมัติ)
   - ค่าร้อยละ (pass_120_pct ฯลฯ) = pass_visits / valid_visits x 100
   ไฟล์นี้สร้างอัตโนมัติจาก server/scripts/export-sql.js
   ============================================================================ */
`;

const sections = [
  ['ส่วนที่ 0.1 : ตรวจว่าบันทึกเวลาในคอลัมน์ชุดใด (14 วันล่าสุด)', schemaCheckSql(s).sql],
  ['ส่วนที่ 1 : ภาพรวมผู้บริหาร', withDates(overviewSql(s))],
  ['ส่วนที่ 2 + 5 : รายแผนก (คอขวด) และความครบถ้วนการลงเวลา', withDates(departmentSql(s))],
  ['ส่วนที่ 3 : รายชั่วโมง', withDates(hourlySql(s))],
  ['ส่วนที่ 4 : รายวัน (นำไปรวมเป็นรายสัปดาห์/รายเดือน)', withDates(dailySql(s))],
  ['ส่วนที่ 6 : ผู้ป่วยนัด vs Walk-in / มี Lab-X-Ray vs ไม่มี', withDates(groupSql(s))],
];

const out = head + sections.map(([title, sql]) => `\n\n/* ---------- ${title} ---------- */\n${sql.trim()};\n`).join('');
const here = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(here, '../../sql/opd_wait_time_postgres.sql');
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, out, 'utf8');
console.log(`เขียนไฟล์ ${file}`);

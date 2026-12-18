/* ============================================================================
   ชุดคำสั่ง SQL ระยะเวลารอคอยผู้ป่วยนอก (OPD <= 120 นาที) — ฉบับ PostgreSQL สำหรับ HOSxP XE 4
   แปลงจาก OPD_WAIT_TIME_KPI_STANDARD_QUERIES.sql (MySQL) — READ-ONLY (SELECT เท่านั้น)
   ชุดคอลัมน์เวลา: xe4 (ost:OPD-SCREEN:begin, service1, ost:OPD-DOCTOR:begin, service2, service5, service7, service7, service6)
   เกณฑ์: ดีมาก <= 90 | ผ่าน <= 120 | เฝ้าระวัง <= 150 | ตัดค่าเกิน 480 นาที
   หมายเหตุ:
   - แก้ช่วงวันที่ในบรรทัด prm ของแต่ละคิวรี่
   - ถ้าฐานไม่มี rx_stat / er_regist / oapp / lab_head / xray_report ให้ลบส่วน JOIN/EXISTS นั้นออก
     (หน้าเว็บ/API ตรวจและปรับให้อัตโนมัติ)
   - ค่าร้อยละ (pass_120_pct ฯลฯ) = pass_visits / valid_visits x 100
   ไฟล์นี้สร้างอัตโนมัติจาก server/scripts/export-sql.js
   ============================================================================ */


/* ---------- ส่วนที่ 0.1 : ตรวจว่าบันทึกเวลาในคอลัมน์ชุดใด (14 วันล่าสุด) ---------- */
SELECT COUNT(*) AS total_rows_14d,
  COUNT(*) FILTER (WHERE NULLIF(NULLIF(btrim(svt.service1::text), ''), '00:00:00') IS NOT NULL) AS service1,
  COUNT(*) FILTER (WHERE NULLIF(NULLIF(btrim(svt.service2::text), ''), '00:00:00') IS NOT NULL) AS service2,
  COUNT(*) FILTER (WHERE NULLIF(NULLIF(btrim(svt.service3::text), ''), '00:00:00') IS NOT NULL) AS service3,
  COUNT(*) FILTER (WHERE NULLIF(NULLIF(btrim(svt.service4::text), ''), '00:00:00') IS NOT NULL) AS service4,
  COUNT(*) FILTER (WHERE NULLIF(NULLIF(btrim(svt.service5::text), ''), '00:00:00') IS NOT NULL) AS service5,
  COUNT(*) FILTER (WHERE NULLIF(NULLIF(btrim(svt.service6::text), ''), '00:00:00') IS NOT NULL) AS service6,
  COUNT(*) FILTER (WHERE NULLIF(NULLIF(btrim(svt.service7::text), ''), '00:00:00') IS NOT NULL) AS service7,
  COUNT(*) FILTER (WHERE NULLIF(NULLIF(btrim(svt.service8::text), ''), '00:00:00') IS NOT NULL) AS service8,
  COUNT(*) FILTER (WHERE NULLIF(NULLIF(btrim(svt.service9::text), ''), '00:00:00') IS NOT NULL) AS service9,
  COUNT(*) FILTER (WHERE NULLIF(NULLIF(btrim(svt.service10::text), ''), '00:00:00') IS NOT NULL) AS service10,
  COUNT(*) FILTER (WHERE NULLIF(NULLIF(btrim(svt.service11::text), ''), '00:00:00') IS NOT NULL) AS service11,
  COUNT(*) FILTER (WHERE NULLIF(NULLIF(btrim(svt.service12::text), ''), '00:00:00') IS NOT NULL) AS service12,
  COUNT(*) FILTER (WHERE NULLIF(NULLIF(btrim(svt.service13::text), ''), '00:00:00') IS NOT NULL) AS service13,
  COUNT(*) FILTER (WHERE NULLIF(NULLIF(btrim(svt.service14::text), ''), '00:00:00') IS NOT NULL) AS service14,
  COUNT(*) FILTER (WHERE NULLIF(NULLIF(btrim(svt.service15::text), ''), '00:00:00') IS NOT NULL) AS service15,
  COUNT(*) FILTER (WHERE NULLIF(NULLIF(btrim(svt.service16::text), ''), '00:00:00') IS NOT NULL) AS service16,
  COUNT(*) FILTER (WHERE NULLIF(NULLIF(btrim(svt.service17::text), ''), '00:00:00') IS NOT NULL) AS service17,
  COUNT(*) FILTER (WHERE NULLIF(NULLIF(btrim(svt.service18::text), ''), '00:00:00') IS NOT NULL) AS service18,
  COUNT(*) FILTER (WHERE NULLIF(NULLIF(btrim(svt.service19::text), ''), '00:00:00') IS NOT NULL) AS service19,
  COUNT(*) FILTER (WHERE NULLIF(NULLIF(btrim(svt.service20::text), ''), '00:00:00') IS NOT NULL) AS service20
FROM ovst o
JOIN service_time svt ON svt.vn = o.vn
WHERE o.vstdate BETWEEN CURRENT_DATE - 14 AND CURRENT_DATE;


/* ---------- ส่วนที่ 1 : ภาพรวมผู้บริหาร ---------- */
WITH prm AS (
  SELECT DATE '2026-11-01' AS d_from, DATE '2026-11-30' AS d_to  -- << แก้ช่วงวันที่ตรงนี้
),
vis AS (
  SELECT o.vn FROM ovst o CROSS JOIN prm WHERE o.vstdate BETWEEN prm.d_from AND prm.d_to
),
rx AS (
  SELECT r.vn, MAX(r.dispense_datetime)::timestamp AS dispense_ts
  FROM rx_stat r WHERE r.vn IN (SELECT vn FROM vis) GROUP BY r.vn
),
ost AS (
  SELECT t.vn,
    (MIN(t.service_begin_datetime) FILTER (WHERE t.ovst_service_time_type_code = 'OPD-SCREEN'))::timestamp AS p0,
    (MIN(t.service_begin_datetime) FILTER (WHERE t.ovst_service_time_type_code = 'OPD-DOCTOR'))::timestamp AS p1
  FROM ovst_service_time t
  WHERE t.vn IN (SELECT vn FROM vis) AND t.ovst_service_time_type_code IN ('OPD-SCREEN', 'OPD-DOCTOR')
  GROUP BY t.vn
),
er AS (SELECT DISTINCT e.vn FROM er_regist e WHERE e.vn IN (SELECT vn FROM vis)),
lt AS (
  SELECT t.vn,
    MIN(t.order_date + NULLIF(btrim(t.order_time::text), '')::time) AS lab_order_ts,
    MAX(t.report_date + NULLIF(btrim(t.report_time::text), '')::time) AS lab_report_ts
  FROM lab_head t CROSS JOIN prm
  WHERE t.vn IN (SELECT vn FROM vis) AND t.order_date BETWEEN prm.d_from AND prm.d_to
  GROUP BY t.vn
),
b AS (
  SELECT
    o.vstdate,
    COALESCE(NULLIF(btrim(svt.service2_dep::text), ''), NULLIF(btrim(o.main_dep::text), ''), 'UNKNOWN') AS depcode,
    (o.vstdate + NULLIF(btrim(o.vsttime::text), '')::time) AS t0,
    ost.p0 AS ts_scr_start,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service1::text), ''), '00:00:00')::time) AS ts_scr_end,
    ost.p1 AS ts_doc_start,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service2::text), ''), '00:00:00')::time) AS ts_doc_end,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service5::text), ''), '00:00:00')::time) AS ts_rx_arrive,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service7::text), ''), '00:00:00')::time) AS ts_rx_done,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service7::text), ''), '00:00:00')::time) AS ts_pay_start,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service6::text), ''), '00:00:00')::time) AS ts_pay_end,
    lt.lab_order_ts AS ts_lab_order,
    lt.lab_report_ts AS ts_lab_report,
    rx.dispense_ts AS ts_dispense
  FROM ovst o
  CROSS JOIN prm
  LEFT JOIN service_time svt ON svt.vn = o.vn
  LEFT JOIN rx ON rx.vn = o.vn
  LEFT JOIN ost ON ost.vn = o.vn
  LEFT JOIN er ON er.vn = o.vn
  LEFT JOIN lt ON lt.vn = o.vn
  WHERE o.vstdate BETWEEN prm.d_from AND prm.d_to
  AND er.vn IS NULL
  AND COALESCE(NULLIF(btrim(svt.service2_dep::text), ''), NULLIF(btrim(o.main_dep::text), ''), 'UNKNOWN') NOT IN ('018', '063', '064', '068', '017', '014', '015', '099', '050', '047', '035', '083', '087', '090', '030', '016')
),
m AS (
  SELECT
    b.*,
    extract(hour FROM b.t0)::int AS reg_hour,
    trunc(extract(epoch FROM (COALESCE(b.ts_dispense, b.ts_rx_done, b.ts_rx_arrive, b.ts_doc_end) - b.t0)) / 60)::int AS total_min,
    trunc(extract(epoch FROM (b.ts_scr_start - b.t0)) / 60)::int AS wait_scr_min,
    trunc(extract(epoch FROM (b.ts_scr_end - b.ts_scr_start)) / 60)::int AS scr_min,
    trunc(extract(epoch FROM (b.ts_doc_start - b.ts_scr_end)) / 60)::int AS wait_doc_min,
    trunc(extract(epoch FROM (b.ts_doc_end - b.ts_doc_start)) / 60)::int AS doc_min,
    trunc(extract(epoch FROM (COALESCE(b.ts_dispense, b.ts_rx_done) - b.ts_rx_arrive)) / 60)::int AS pharm_min,
    trunc(extract(epoch FROM (b.ts_pay_end - b.ts_pay_start)) / 60)::int AS pay_min,
    trunc(extract(epoch FROM (b.ts_lab_report - b.ts_lab_order)) / 60)::int AS lab_min
  FROM b
)
SELECT 
    COUNT(*) AS total_visits,
    COUNT(*) FILTER (WHERE m.total_min BETWEEN 1 AND 480) AS valid_visits,
    COUNT(*) FILTER (WHERE m.total_min BETWEEN 1 AND 120) AS pass_visits,
    COUNT(*) FILTER (WHERE m.total_min BETWEEN 1 AND 90) AS good_visits,
    COUNT(*) FILTER (WHERE m.total_min > 120 AND m.total_min <= 150) AS watch_visits,
    COUNT(*) FILTER (WHERE m.total_min > 150 AND m.total_min <= 480) AS over_visits,
    COALESCE(SUM(m.total_min) FILTER (WHERE m.total_min BETWEEN 1 AND 480), 0) AS sum_total_min,
    ROUND((AVG(m.total_min) FILTER (WHERE m.total_min BETWEEN 1 AND 480))::numeric, 1) AS avg_total_min,
    ROUND((percentile_cont(0.5) WITHIN GROUP (ORDER BY m.total_min) FILTER (WHERE m.total_min BETWEEN 1 AND 480))::numeric, 1) AS median_total_min,
    ROUND((percentile_cont(0.9) WITHIN GROUP (ORDER BY m.total_min) FILTER (WHERE m.total_min BETWEEN 1 AND 480))::numeric, 1) AS p90_total_min,
    ROUND((AVG(m.wait_scr_min) FILTER (WHERE m.wait_scr_min BETWEEN 0 AND 480))::numeric, 1) AS avg_wait_screen_min,
    ROUND((AVG(m.scr_min) FILTER (WHERE m.scr_min BETWEEN 0 AND 480))::numeric, 1) AS avg_screening_min,
    ROUND((AVG(m.wait_doc_min) FILTER (WHERE m.wait_doc_min BETWEEN 0 AND 480))::numeric, 1) AS avg_wait_doctor_min,
    ROUND((AVG(m.doc_min) FILTER (WHERE m.doc_min BETWEEN 0 AND 480))::numeric, 1) AS avg_doctor_exam_min,
    ROUND((AVG(m.pharm_min) FILTER (WHERE m.pharm_min BETWEEN 0 AND 480))::numeric, 1) AS avg_pharmacy_min,
    ROUND((AVG(m.pay_min) FILTER (WHERE m.pay_min BETWEEN 0 AND 480))::numeric, 1) AS avg_payment_min,
    ROUND((AVG(m.total_min) FILTER (WHERE m.total_min BETWEEN 1 AND 480))::numeric * 60)::int AS avg_total_sec,
    ROUND((AVG(m.wait_scr_min) FILTER (WHERE m.wait_scr_min BETWEEN 0 AND 480))::numeric * 60)::int AS avg_wait_screen_sec,
    ROUND((AVG(m.scr_min) FILTER (WHERE m.scr_min BETWEEN 0 AND 480))::numeric * 60)::int AS avg_screening_sec,
    ROUND((AVG(m.wait_doc_min) FILTER (WHERE m.wait_doc_min BETWEEN 0 AND 480))::numeric * 60)::int AS avg_wait_doctor_sec,
    ROUND((AVG(m.doc_min) FILTER (WHERE m.doc_min BETWEEN 0 AND 480))::numeric * 60)::int AS avg_doctor_exam_sec,
    ROUND((AVG(m.pharm_min) FILTER (WHERE m.pharm_min BETWEEN 0 AND 480))::numeric * 60)::int AS avg_pharmacy_sec,
    ROUND((AVG(m.pay_min) FILTER (WHERE m.pay_min BETWEEN 0 AND 480))::numeric * 60)::int AS avg_payment_sec,
    COUNT(*) FILTER (WHERE m.lab_min BETWEEN 0 AND 480) AS lab_visits,
    ROUND((percentile_cont(0.5) WITHIN GROUP (ORDER BY m.lab_min) FILTER (WHERE m.lab_min BETWEEN 0 AND 480))::numeric, 1) AS median_lab_min,
    ROUND((percentile_cont(0.9) WITHIN GROUP (ORDER BY m.lab_min) FILTER (WHERE m.lab_min BETWEEN 0 AND 480))::numeric, 1) AS p90_lab_min
FROM m;


/* ---------- ส่วนที่ 2 + 5 : รายแผนก (คอขวด) และความครบถ้วนการลงเวลา ---------- */
WITH prm AS (
  SELECT DATE '2026-11-01' AS d_from, DATE '2026-11-30' AS d_to  -- << แก้ช่วงวันที่ตรงนี้
),
vis AS (
  SELECT o.vn FROM ovst o CROSS JOIN prm WHERE o.vstdate BETWEEN prm.d_from AND prm.d_to
),
rx AS (
  SELECT r.vn, MAX(r.dispense_datetime)::timestamp AS dispense_ts
  FROM rx_stat r WHERE r.vn IN (SELECT vn FROM vis) GROUP BY r.vn
),
ost AS (
  SELECT t.vn,
    (MIN(t.service_begin_datetime) FILTER (WHERE t.ovst_service_time_type_code = 'OPD-SCREEN'))::timestamp AS p0,
    (MIN(t.service_begin_datetime) FILTER (WHERE t.ovst_service_time_type_code = 'OPD-DOCTOR'))::timestamp AS p1
  FROM ovst_service_time t
  WHERE t.vn IN (SELECT vn FROM vis) AND t.ovst_service_time_type_code IN ('OPD-SCREEN', 'OPD-DOCTOR')
  GROUP BY t.vn
),
er AS (SELECT DISTINCT e.vn FROM er_regist e WHERE e.vn IN (SELECT vn FROM vis)),
b AS (
  SELECT
    o.vstdate,
    COALESCE(NULLIF(btrim(svt.service2_dep::text), ''), NULLIF(btrim(o.main_dep::text), ''), 'UNKNOWN') AS depcode,
    (o.vstdate + NULLIF(btrim(o.vsttime::text), '')::time) AS t0,
    ost.p0 AS ts_scr_start,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service1::text), ''), '00:00:00')::time) AS ts_scr_end,
    ost.p1 AS ts_doc_start,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service2::text), ''), '00:00:00')::time) AS ts_doc_end,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service5::text), ''), '00:00:00')::time) AS ts_rx_arrive,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service7::text), ''), '00:00:00')::time) AS ts_rx_done,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service7::text), ''), '00:00:00')::time) AS ts_pay_start,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service6::text), ''), '00:00:00')::time) AS ts_pay_end,
    NULL::timestamp AS ts_lab_order,
    NULL::timestamp AS ts_lab_report,
    rx.dispense_ts AS ts_dispense
  FROM ovst o
  CROSS JOIN prm
  LEFT JOIN service_time svt ON svt.vn = o.vn
  LEFT JOIN rx ON rx.vn = o.vn
  LEFT JOIN ost ON ost.vn = o.vn
  LEFT JOIN er ON er.vn = o.vn
  WHERE o.vstdate BETWEEN prm.d_from AND prm.d_to
  AND er.vn IS NULL
  AND COALESCE(NULLIF(btrim(svt.service2_dep::text), ''), NULLIF(btrim(o.main_dep::text), ''), 'UNKNOWN') NOT IN ('018', '063', '064', '068', '017', '014', '015', '099', '050', '047', '035', '083', '087', '090', '030', '016')
),
m AS (
  SELECT
    b.*,
    extract(hour FROM b.t0)::int AS reg_hour,
    trunc(extract(epoch FROM (COALESCE(b.ts_dispense, b.ts_rx_done, b.ts_rx_arrive, b.ts_doc_end) - b.t0)) / 60)::int AS total_min,
    trunc(extract(epoch FROM (b.ts_scr_start - b.t0)) / 60)::int AS wait_scr_min,
    trunc(extract(epoch FROM (b.ts_scr_end - b.ts_scr_start)) / 60)::int AS scr_min,
    trunc(extract(epoch FROM (b.ts_doc_start - b.ts_scr_end)) / 60)::int AS wait_doc_min,
    trunc(extract(epoch FROM (b.ts_doc_end - b.ts_doc_start)) / 60)::int AS doc_min,
    trunc(extract(epoch FROM (COALESCE(b.ts_dispense, b.ts_rx_done) - b.ts_rx_arrive)) / 60)::int AS pharm_min,
    trunc(extract(epoch FROM (b.ts_pay_end - b.ts_pay_start)) / 60)::int AS pay_min,
    trunc(extract(epoch FROM (b.ts_lab_report - b.ts_lab_order)) / 60)::int AS lab_min
  FROM b
)
SELECT
    m.depcode,
    MAX(d.department) AS department,
    COUNT(*) AS total_visits,
    COUNT(*) FILTER (WHERE m.total_min BETWEEN 1 AND 480) AS valid_visits,
    COUNT(*) FILTER (WHERE m.total_min BETWEEN 1 AND 120) AS pass_visits,
    COUNT(*) FILTER (WHERE m.total_min BETWEEN 1 AND 90) AS good_visits,
    COUNT(*) FILTER (WHERE m.total_min > 120 AND m.total_min <= 150) AS watch_visits,
    COUNT(*) FILTER (WHERE m.total_min > 150 AND m.total_min <= 480) AS over_visits,
    COALESCE(SUM(m.total_min) FILTER (WHERE m.total_min BETWEEN 1 AND 480), 0) AS sum_total_min,
    ROUND((AVG(m.total_min) FILTER (WHERE m.total_min BETWEEN 1 AND 480))::numeric, 1) AS avg_total_min,
    ROUND((AVG(m.wait_scr_min) FILTER (WHERE m.wait_scr_min BETWEEN 0 AND 480))::numeric, 1) AS avg_wait_screen_min,
    ROUND((AVG(m.scr_min) FILTER (WHERE m.scr_min BETWEEN 0 AND 480))::numeric, 1) AS avg_screening_min,
    ROUND((AVG(m.wait_doc_min) FILTER (WHERE m.wait_doc_min BETWEEN 0 AND 480))::numeric, 1) AS avg_wait_doctor_min,
    ROUND((AVG(m.doc_min) FILTER (WHERE m.doc_min BETWEEN 0 AND 480))::numeric, 1) AS avg_doctor_exam_min,
    ROUND((AVG(m.pharm_min) FILTER (WHERE m.pharm_min BETWEEN 0 AND 480))::numeric, 1) AS avg_pharmacy_min,
    ROUND((AVG(m.pay_min) FILTER (WHERE m.pay_min BETWEEN 0 AND 480))::numeric, 1) AS avg_payment_min,
    COUNT(*) FILTER (WHERE m.ts_scr_start IS NOT NULL) AS has_screen_start,
    COUNT(*) FILTER (WHERE m.ts_scr_end IS NOT NULL) AS has_screen_end,
    COUNT(*) FILTER (WHERE m.ts_doc_start IS NOT NULL) AS has_doctor_start,
    COUNT(*) FILTER (WHERE m.ts_doc_end IS NOT NULL) AS has_doctor_end,
    COUNT(*) FILTER (WHERE COALESCE(m.ts_dispense, m.ts_rx_done, m.ts_rx_arrive) IS NOT NULL) AS has_exit_time,
    COUNT(*) FILTER (WHERE m.ts_scr_start IS NOT NULL AND m.ts_doc_start IS NOT NULL AND m.ts_doc_end IS NOT NULL AND COALESCE(m.ts_dispense, m.ts_rx_done, m.ts_rx_arrive) IS NOT NULL) AS full_complete
FROM m
LEFT JOIN (
  SELECT depcode::text AS depcode, MAX(department) AS department
  FROM kskdepartment GROUP BY depcode
) d ON d.depcode = m.depcode
GROUP BY m.depcode
HAVING COUNT(*) >= 10
ORDER BY m.depcode;


/* ---------- ส่วนที่ 3 : รายชั่วโมง ---------- */
WITH prm AS (
  SELECT DATE '2026-11-01' AS d_from, DATE '2026-11-30' AS d_to  -- << แก้ช่วงวันที่ตรงนี้
),
vis AS (
  SELECT o.vn FROM ovst o CROSS JOIN prm WHERE o.vstdate BETWEEN prm.d_from AND prm.d_to
),
rx AS (
  SELECT r.vn, MAX(r.dispense_datetime)::timestamp AS dispense_ts
  FROM rx_stat r WHERE r.vn IN (SELECT vn FROM vis) GROUP BY r.vn
),
ost AS (
  SELECT t.vn,
    (MIN(t.service_begin_datetime) FILTER (WHERE t.ovst_service_time_type_code = 'OPD-SCREEN'))::timestamp AS p0,
    (MIN(t.service_begin_datetime) FILTER (WHERE t.ovst_service_time_type_code = 'OPD-DOCTOR'))::timestamp AS p1
  FROM ovst_service_time t
  WHERE t.vn IN (SELECT vn FROM vis) AND t.ovst_service_time_type_code IN ('OPD-SCREEN', 'OPD-DOCTOR')
  GROUP BY t.vn
),
er AS (SELECT DISTINCT e.vn FROM er_regist e WHERE e.vn IN (SELECT vn FROM vis)),
b AS (
  SELECT
    o.vstdate,
    COALESCE(NULLIF(btrim(svt.service2_dep::text), ''), NULLIF(btrim(o.main_dep::text), ''), 'UNKNOWN') AS depcode,
    (o.vstdate + NULLIF(btrim(o.vsttime::text), '')::time) AS t0,
    ost.p0 AS ts_scr_start,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service1::text), ''), '00:00:00')::time) AS ts_scr_end,
    ost.p1 AS ts_doc_start,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service2::text), ''), '00:00:00')::time) AS ts_doc_end,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service5::text), ''), '00:00:00')::time) AS ts_rx_arrive,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service7::text), ''), '00:00:00')::time) AS ts_rx_done,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service7::text), ''), '00:00:00')::time) AS ts_pay_start,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service6::text), ''), '00:00:00')::time) AS ts_pay_end,
    NULL::timestamp AS ts_lab_order,
    NULL::timestamp AS ts_lab_report,
    rx.dispense_ts AS ts_dispense
  FROM ovst o
  CROSS JOIN prm
  LEFT JOIN service_time svt ON svt.vn = o.vn
  LEFT JOIN rx ON rx.vn = o.vn
  LEFT JOIN ost ON ost.vn = o.vn
  LEFT JOIN er ON er.vn = o.vn
  WHERE o.vstdate BETWEEN prm.d_from AND prm.d_to
  AND er.vn IS NULL
  AND COALESCE(NULLIF(btrim(svt.service2_dep::text), ''), NULLIF(btrim(o.main_dep::text), ''), 'UNKNOWN') NOT IN ('018', '063', '064', '068', '017', '014', '015', '099', '050', '047', '035', '083', '087', '090', '030', '016')
),
m AS (
  SELECT
    b.*,
    extract(hour FROM b.t0)::int AS reg_hour,
    trunc(extract(epoch FROM (COALESCE(b.ts_dispense, b.ts_rx_done, b.ts_rx_arrive, b.ts_doc_end) - b.t0)) / 60)::int AS total_min,
    trunc(extract(epoch FROM (b.ts_scr_start - b.t0)) / 60)::int AS wait_scr_min,
    trunc(extract(epoch FROM (b.ts_scr_end - b.ts_scr_start)) / 60)::int AS scr_min,
    trunc(extract(epoch FROM (b.ts_doc_start - b.ts_scr_end)) / 60)::int AS wait_doc_min,
    trunc(extract(epoch FROM (b.ts_doc_end - b.ts_doc_start)) / 60)::int AS doc_min,
    trunc(extract(epoch FROM (COALESCE(b.ts_dispense, b.ts_rx_done) - b.ts_rx_arrive)) / 60)::int AS pharm_min,
    trunc(extract(epoch FROM (b.ts_pay_end - b.ts_pay_start)) / 60)::int AS pay_min,
    trunc(extract(epoch FROM (b.ts_lab_report - b.ts_lab_order)) / 60)::int AS lab_min
  FROM b
)
SELECT m.reg_hour,
    COUNT(*) AS total_visits,
    COUNT(*) FILTER (WHERE m.total_min BETWEEN 1 AND 480) AS valid_visits,
    COUNT(*) FILTER (WHERE m.total_min BETWEEN 1 AND 120) AS pass_visits,
    COUNT(*) FILTER (WHERE m.total_min BETWEEN 1 AND 90) AS good_visits,
    COUNT(*) FILTER (WHERE m.total_min > 120 AND m.total_min <= 150) AS watch_visits,
    COUNT(*) FILTER (WHERE m.total_min > 150 AND m.total_min <= 480) AS over_visits,
    COALESCE(SUM(m.total_min) FILTER (WHERE m.total_min BETWEEN 1 AND 480), 0) AS sum_total_min,
    ROUND((AVG(m.total_min) FILTER (WHERE m.total_min BETWEEN 1 AND 480))::numeric, 1) AS avg_total_min
FROM m
WHERE m.reg_hour IS NOT NULL
GROUP BY m.reg_hour
ORDER BY m.reg_hour;


/* ---------- ส่วนที่ 4 : รายวัน (นำไปรวมเป็นรายสัปดาห์/รายเดือน) ---------- */
WITH prm AS (
  SELECT DATE '2026-11-01' AS d_from, DATE '2026-11-30' AS d_to  -- << แก้ช่วงวันที่ตรงนี้
),
vis AS (
  SELECT o.vn FROM ovst o CROSS JOIN prm WHERE o.vstdate BETWEEN prm.d_from AND prm.d_to
),
rx AS (
  SELECT r.vn, MAX(r.dispense_datetime)::timestamp AS dispense_ts
  FROM rx_stat r WHERE r.vn IN (SELECT vn FROM vis) GROUP BY r.vn
),
ost AS (
  SELECT t.vn,
    (MIN(t.service_begin_datetime) FILTER (WHERE t.ovst_service_time_type_code = 'OPD-SCREEN'))::timestamp AS p0,
    (MIN(t.service_begin_datetime) FILTER (WHERE t.ovst_service_time_type_code = 'OPD-DOCTOR'))::timestamp AS p1
  FROM ovst_service_time t
  WHERE t.vn IN (SELECT vn FROM vis) AND t.ovst_service_time_type_code IN ('OPD-SCREEN', 'OPD-DOCTOR')
  GROUP BY t.vn
),
er AS (SELECT DISTINCT e.vn FROM er_regist e WHERE e.vn IN (SELECT vn FROM vis)),
b AS (
  SELECT
    o.vstdate,
    COALESCE(NULLIF(btrim(svt.service2_dep::text), ''), NULLIF(btrim(o.main_dep::text), ''), 'UNKNOWN') AS depcode,
    (o.vstdate + NULLIF(btrim(o.vsttime::text), '')::time) AS t0,
    ost.p0 AS ts_scr_start,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service1::text), ''), '00:00:00')::time) AS ts_scr_end,
    ost.p1 AS ts_doc_start,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service2::text), ''), '00:00:00')::time) AS ts_doc_end,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service5::text), ''), '00:00:00')::time) AS ts_rx_arrive,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service7::text), ''), '00:00:00')::time) AS ts_rx_done,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service7::text), ''), '00:00:00')::time) AS ts_pay_start,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service6::text), ''), '00:00:00')::time) AS ts_pay_end,
    NULL::timestamp AS ts_lab_order,
    NULL::timestamp AS ts_lab_report,
    rx.dispense_ts AS ts_dispense
  FROM ovst o
  CROSS JOIN prm
  LEFT JOIN service_time svt ON svt.vn = o.vn
  LEFT JOIN rx ON rx.vn = o.vn
  LEFT JOIN ost ON ost.vn = o.vn
  LEFT JOIN er ON er.vn = o.vn
  WHERE o.vstdate BETWEEN prm.d_from AND prm.d_to
  AND er.vn IS NULL
  AND COALESCE(NULLIF(btrim(svt.service2_dep::text), ''), NULLIF(btrim(o.main_dep::text), ''), 'UNKNOWN') NOT IN ('018', '063', '064', '068', '017', '014', '015', '099', '050', '047', '035', '083', '087', '090', '030', '016')
),
m AS (
  SELECT
    b.*,
    extract(hour FROM b.t0)::int AS reg_hour,
    trunc(extract(epoch FROM (COALESCE(b.ts_dispense, b.ts_rx_done, b.ts_rx_arrive, b.ts_doc_end) - b.t0)) / 60)::int AS total_min,
    trunc(extract(epoch FROM (b.ts_scr_start - b.t0)) / 60)::int AS wait_scr_min,
    trunc(extract(epoch FROM (b.ts_scr_end - b.ts_scr_start)) / 60)::int AS scr_min,
    trunc(extract(epoch FROM (b.ts_doc_start - b.ts_scr_end)) / 60)::int AS wait_doc_min,
    trunc(extract(epoch FROM (b.ts_doc_end - b.ts_doc_start)) / 60)::int AS doc_min,
    trunc(extract(epoch FROM (COALESCE(b.ts_dispense, b.ts_rx_done) - b.ts_rx_arrive)) / 60)::int AS pharm_min,
    trunc(extract(epoch FROM (b.ts_pay_end - b.ts_pay_start)) / 60)::int AS pay_min,
    trunc(extract(epoch FROM (b.ts_lab_report - b.ts_lab_order)) / 60)::int AS lab_min
  FROM b
)
SELECT m.vstdate,
    COUNT(*) AS total_visits,
    COUNT(*) FILTER (WHERE m.total_min BETWEEN 1 AND 480) AS valid_visits,
    COUNT(*) FILTER (WHERE m.total_min BETWEEN 1 AND 120) AS pass_visits,
    COUNT(*) FILTER (WHERE m.total_min BETWEEN 1 AND 90) AS good_visits,
    COUNT(*) FILTER (WHERE m.total_min > 120 AND m.total_min <= 150) AS watch_visits,
    COUNT(*) FILTER (WHERE m.total_min > 150 AND m.total_min <= 480) AS over_visits,
    COALESCE(SUM(m.total_min) FILTER (WHERE m.total_min BETWEEN 1 AND 480), 0) AS sum_total_min,
    ROUND((AVG(m.total_min) FILTER (WHERE m.total_min BETWEEN 1 AND 480))::numeric, 1) AS avg_total_min
FROM m
GROUP BY m.vstdate
ORDER BY m.vstdate;


/* ---------- ส่วนที่ 6 : ผู้ป่วยนัด vs Walk-in / มี Lab-X-Ray vs ไม่มี ---------- */
WITH prm AS (
  SELECT DATE '2026-11-01' AS d_from, DATE '2026-11-30' AS d_to  -- << แก้ช่วงวันที่ตรงนี้
),
vis AS (
  SELECT o.vn FROM ovst o CROSS JOIN prm WHERE o.vstdate BETWEEN prm.d_from AND prm.d_to
),
rx AS (
  SELECT r.vn, MAX(r.dispense_datetime)::timestamp AS dispense_ts
  FROM rx_stat r WHERE r.vn IN (SELECT vn FROM vis) GROUP BY r.vn
),
ost AS (
  SELECT t.vn,
    (MIN(t.service_begin_datetime) FILTER (WHERE t.ovst_service_time_type_code = 'OPD-SCREEN'))::timestamp AS p0,
    (MIN(t.service_begin_datetime) FILTER (WHERE t.ovst_service_time_type_code = 'OPD-DOCTOR'))::timestamp AS p1
  FROM ovst_service_time t
  WHERE t.vn IN (SELECT vn FROM vis) AND t.ovst_service_time_type_code IN ('OPD-SCREEN', 'OPD-DOCTOR')
  GROUP BY t.vn
),
er AS (SELECT DISTINCT e.vn FROM er_regist e WHERE e.vn IN (SELECT vn FROM vis)),
ap AS (
  SELECT DISTINCT a.hn, a.nextdate FROM oapp a CROSS JOIN prm
  WHERE a.nextdate BETWEEN prm.d_from AND prm.d_to
),
lb AS (SELECT DISTINCT t.vn FROM lab_head t CROSS JOIN prm WHERE t.vn IN (SELECT vn FROM vis) AND t.order_date BETWEEN prm.d_from AND prm.d_to),
xr AS (SELECT DISTINCT t.vn FROM xray_report t CROSS JOIN prm WHERE t.vn IN (SELECT vn FROM vis) AND t.request_date BETWEEN prm.d_from AND prm.d_to),
b AS (
  SELECT
    o.vstdate,
    COALESCE(NULLIF(btrim(svt.service2_dep::text), ''), NULLIF(btrim(o.main_dep::text), ''), 'UNKNOWN') AS depcode,
    (o.vstdate + NULLIF(btrim(o.vsttime::text), '')::time) AS t0,
    ost.p0 AS ts_scr_start,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service1::text), ''), '00:00:00')::time) AS ts_scr_end,
    ost.p1 AS ts_doc_start,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service2::text), ''), '00:00:00')::time) AS ts_doc_end,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service5::text), ''), '00:00:00')::time) AS ts_rx_arrive,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service7::text), ''), '00:00:00')::time) AS ts_rx_done,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service7::text), ''), '00:00:00')::time) AS ts_pay_start,
    (o.vstdate + NULLIF(NULLIF(btrim(svt.service6::text), ''), '00:00:00')::time) AS ts_pay_end,
    NULL::timestamp AS ts_lab_order,
    NULL::timestamp AS ts_lab_report,
    rx.dispense_ts AS ts_dispense,
    (ap.hn IS NOT NULL) AS is_appt,
    (lb.vn IS NOT NULL OR xr.vn IS NOT NULL) AS has_labxray
  FROM ovst o
  CROSS JOIN prm
  LEFT JOIN service_time svt ON svt.vn = o.vn
  LEFT JOIN rx ON rx.vn = o.vn
  LEFT JOIN ost ON ost.vn = o.vn
  LEFT JOIN er ON er.vn = o.vn
  LEFT JOIN ap ON ap.hn = o.hn AND ap.nextdate = o.vstdate
  LEFT JOIN lb ON lb.vn = o.vn
  LEFT JOIN xr ON xr.vn = o.vn
  WHERE o.vstdate BETWEEN prm.d_from AND prm.d_to
  AND er.vn IS NULL
  AND COALESCE(NULLIF(btrim(svt.service2_dep::text), ''), NULLIF(btrim(o.main_dep::text), ''), 'UNKNOWN') NOT IN ('018', '063', '064', '068', '017', '014', '015', '099', '050', '047', '035', '083', '087', '090', '030', '016')
),
m AS (
  SELECT
    b.*,
    extract(hour FROM b.t0)::int AS reg_hour,
    trunc(extract(epoch FROM (COALESCE(b.ts_dispense, b.ts_rx_done, b.ts_rx_arrive, b.ts_doc_end) - b.t0)) / 60)::int AS total_min,
    trunc(extract(epoch FROM (b.ts_scr_start - b.t0)) / 60)::int AS wait_scr_min,
    trunc(extract(epoch FROM (b.ts_scr_end - b.ts_scr_start)) / 60)::int AS scr_min,
    trunc(extract(epoch FROM (b.ts_doc_start - b.ts_scr_end)) / 60)::int AS wait_doc_min,
    trunc(extract(epoch FROM (b.ts_doc_end - b.ts_doc_start)) / 60)::int AS doc_min,
    trunc(extract(epoch FROM (COALESCE(b.ts_dispense, b.ts_rx_done) - b.ts_rx_arrive)) / 60)::int AS pharm_min,
    trunc(extract(epoch FROM (b.ts_pay_end - b.ts_pay_start)) / 60)::int AS pay_min,
    trunc(extract(epoch FROM (b.ts_lab_report - b.ts_lab_order)) / 60)::int AS lab_min
  FROM b
)
SELECT m.is_appt, m.has_labxray,
    COUNT(*) AS total_visits,
    COUNT(*) FILTER (WHERE m.total_min BETWEEN 1 AND 480) AS valid_visits,
    COUNT(*) FILTER (WHERE m.total_min BETWEEN 1 AND 120) AS pass_visits,
    COUNT(*) FILTER (WHERE m.total_min BETWEEN 1 AND 90) AS good_visits,
    COUNT(*) FILTER (WHERE m.total_min > 120 AND m.total_min <= 150) AS watch_visits,
    COUNT(*) FILTER (WHERE m.total_min > 150 AND m.total_min <= 480) AS over_visits,
    COALESCE(SUM(m.total_min) FILTER (WHERE m.total_min BETWEEN 1 AND 480), 0) AS sum_total_min,
    ROUND((AVG(m.total_min) FILTER (WHERE m.total_min BETWEEN 1 AND 480))::numeric, 1) AS avg_total_min,
    ROUND((AVG(m.wait_scr_min) FILTER (WHERE m.wait_scr_min BETWEEN 0 AND 480))::numeric, 1) AS avg_wait_screen_min,
    ROUND((AVG(m.scr_min) FILTER (WHERE m.scr_min BETWEEN 0 AND 480))::numeric, 1) AS avg_screening_min,
    ROUND((AVG(m.wait_doc_min) FILTER (WHERE m.wait_doc_min BETWEEN 0 AND 480))::numeric, 1) AS avg_wait_doctor_min,
    ROUND((AVG(m.doc_min) FILTER (WHERE m.doc_min BETWEEN 0 AND 480))::numeric, 1) AS avg_doctor_exam_min,
    ROUND((AVG(m.pharm_min) FILTER (WHERE m.pharm_min BETWEEN 0 AND 480))::numeric, 1) AS avg_pharmacy_min,
    ROUND((AVG(m.pay_min) FILTER (WHERE m.pay_min BETWEEN 0 AND 480))::numeric, 1) AS avg_payment_min
FROM m
GROUP BY m.is_appt, m.has_labxray
ORDER BY total_visits DESC;

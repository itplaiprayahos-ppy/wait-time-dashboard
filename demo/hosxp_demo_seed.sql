/* ============================================================================
   ฐานข้อมูลจำลอง (DEMO) โครงสร้างย่อของ HOSxP XE 4 สำหรับทดลองแดชบอร์ด
   ข้อมูลทั้งหมดสุ่มขึ้น ไม่มีข้อมูลผู้ป่วยจริง
   !! ห้ามรันไฟล์นี้บนฐาน HOSxP จริง — ให้สร้างฐานใหม่ก่อน เช่น:
      createdb -U postgres hosxp_demo
      psql -U postgres -d hosxp_demo -f demo/hosxp_demo_seed.sql
   ============================================================================ */

\set ON_ERROR_STOP on
\encoding UTF8

-- ป้องกันการรันผิดฐาน: ต้องชื่อ hosxp_demo และต้องไม่มีตาราง patient (ฐาน HOSxP จริงมีตารางนี้)
DO $$
BEGIN
  IF current_database() <> 'hosxp_demo' THEN
    RAISE EXCEPTION 'หยุด: ไฟล์นี้รันได้เฉพาะฐานชื่อ hosxp_demo (ตอนนี้คือ %)', current_database();
  END IF;
  IF to_regclass('public.patient') IS NOT NULL THEN
    RAISE EXCEPTION 'หยุด: พบตาราง patient — ฐานนี้น่าจะเป็น HOSxP จริง';
  END IF;
END $$;

DROP TABLE IF EXISTS ovst, service_time, rx_stat, er_regist, kskdepartment, oapp, lab_head, xray_report;

CREATE TABLE kskdepartment (depcode varchar(3) PRIMARY KEY, department varchar(150));
CREATE TABLE ovst (vn varchar(13) PRIMARY KEY, hn varchar(9), vstdate date, vsttime time, main_dep varchar(3));
CREATE TABLE service_time (
  vn varchar(13) PRIMARY KEY, vstdate date,
  service1 time, service2 time, service3 time, service4 time, service5 time,
  service6 time, service7 time, service11 time, service12 time, service19 time,
  service4_dep varchar(3)
);
CREATE TABLE rx_stat (vn varchar(13), dispense_datetime timestamp);
CREATE TABLE er_regist (vn varchar(13) PRIMARY KEY);
CREATE TABLE oapp (oapp_id serial PRIMARY KEY, hn varchar(9), nextdate date);
CREATE TABLE lab_head (lab_order_number serial PRIMARY KEY, vn varchar(13), order_date date, order_time time, report_date date, report_time time);
-- ตาราง patient ถูกตรวจในส่วนป้องกันด้านบน จึงไม่สร้างในฐานจำลอง
CREATE TABLE xray_report (xn serial PRIMARY KEY, vn varchar(13), request_date date);
CREATE INDEX ON ovst (vstdate);

INSERT INTO kskdepartment VALUES
 ('010', 'ห้องตรวจอายุรกรรม'), ('011', 'ห้องตรวจศัลยกรรม'), ('012', 'ห้องตรวจเด็ก'),
 ('013', 'คลินิกโรคเรื้อรัง (NCD)'), ('014', 'ห้องตรวจทันตกรรม'), ('015', 'ห้องตรวจแพทย์แผนไทย');

SELECT setseed(0.42);

WITH days AS (
  SELECT d::date AS d
  FROM generate_series(CURRENT_DATE - 120, CURRENT_DATE, INTERVAL '1 day') d
  WHERE extract(isodow FROM d) < 6
),
v AS (
  SELECT
    to_char(days.d, 'YYMMDD') || lpad(n::text, 7, '0')                         AS vn,
    lpad((1 + floor(random() * 40000))::int::text, 9, '0')                     AS hn,
    days.d                                                                     AS vstdate,
    (time '07:00' + make_interval(mins => floor(power(random(), 1.7) * 540)::int)) AS vsttime,
    (ARRAY['010','010','010','011','012','013','013','014','015'])[1 + floor(random() * 9)::int] AS dep
  FROM days CROSS JOIN generate_series(1, 260) n
)
INSERT INTO ovst SELECT vn, hn, vstdate, vsttime, dep FROM v;

WITH s AS (
  SELECT o.vn, o.vstdate, o.main_dep AS dep, o.vsttime AS t0,
    make_interval(mins => floor(random() * 35)::int)                                      AS w_scr,
    make_interval(mins => 3 + floor(random() * 8)::int)                                   AS scr,
    make_interval(mins => floor(random() * (CASE o.main_dep WHEN '010' THEN 110 WHEN '013' THEN 90 ELSE 55 END)
                      + CASE WHEN o.vsttime BETWEEN '08:00' AND '10:59' THEN 25 ELSE 0 END)::int) AS w_doc,
    make_interval(mins => 3 + floor(random() * 12)::int)                                  AS doc,
    make_interval(mins => 2 + floor(random() * 8)::int)                                   AS to_rx,
    make_interval(mins => 8 + floor(random() * 45)::int)                                  AS rx,
    random() AS r1, random() AS r2, random() AS r3
  FROM ovst o
)
INSERT INTO service_time (vn, vstdate, service1, service2, service4, service5, service6, service7, service4_dep)
SELECT vn, vstdate,
  CASE WHEN r1 > 0.08 THEN t0 + w_scr END,
  CASE WHEN r1 > 0.12 THEN t0 + w_scr + scr END,
  CASE WHEN r2 > 0.05 THEN t0 + w_scr + scr + w_doc END,
  CASE WHEN r2 > 0.15 THEN t0 + w_scr + scr + w_doc + doc END,
  CASE WHEN r3 > 0.10 THEN t0 + w_scr + scr + w_doc + doc + to_rx END,
  CASE WHEN r3 > 0.25 THEN t0 + w_scr + scr + w_doc + doc + to_rx + rx END,
  CASE WHEN dep = '015' AND r1 < 0.5 THEN NULL ELSE dep END
FROM s;

INSERT INTO rx_stat
SELECT vn, (vstdate + service7) + INTERVAL '2 minutes'
FROM service_time WHERE service7 IS NOT NULL AND random() < 0.6;

INSERT INTO er_regist SELECT vn FROM ovst WHERE random() < 0.03;
INSERT INTO oapp (hn, nextdate) SELECT hn, vstdate FROM ovst WHERE random() < 0.30;
INSERT INTO lab_head (vn, order_date, order_time)
  SELECT vn, vstdate, (vsttime + make_interval(mins => (random() * 20)::int))::time FROM ovst WHERE random() < 0.25;
-- รายงานผล 20-120 นาทีหลังสั่ง ราว 5% ไม่มีผล
UPDATE lab_head SET report_date = order_date,
  report_time = (order_time + make_interval(mins => (20 + random() * 100)::int))::time
WHERE random() < 0.95 AND order_time < time '21:30';
INSERT INTO xray_report (vn, request_date) SELECT vn, vstdate FROM ovst WHERE random() < 0.08;

ANALYZE;

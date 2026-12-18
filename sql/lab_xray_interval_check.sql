-- ตรวจช่วงเวลาแลป/รังสีของผู้ป่วย OPD ว่าเรียงลำดับถูกและสมเหตุสมผล ก่อนสร้างการ์ดในแดชบอร์ด
-- HOSxP XE 4 / PostgreSQL / อ่านอย่างเดียว / ได้เฉพาะสถิติรวม (n, มัธยฐาน, P90, % ติดลบ) ไม่มีข้อมูลผู้ป่วย
-- 1 visit มีหลายใบสั่ง: ใช้เวลาสั่งแรกสุด (MIN) และเวลารับ/รายงาน/ถ่ายเสร็จล่าสุด (MAX) ต่อ VN
-- ไม่รวม ER และแผนกที่กันออก (แก้รายการรหัสใน CTE ex ให้ตรงกับ EXCLUDE_DEPCODES)
-- แถว "-> แพทย์ตรวจเสร็จ": ค่าติดลบ = ผลออกหลังแพทย์ตรวจเสร็จ (มัธยฐานของ 2 แถวนี้นับค่าติดลบด้วย)
-- ช่วงวันที่: แก้ที่ CTE prm

WITH prm AS (
  SELECT CURRENT_DATE - 30 AS d_from, CURRENT_DATE AS d_to
),
ex AS (
  SELECT unnest(ARRAY['018','063','064','068','017','014','015','099','050','047','035','083','087','090','030','016','020']) AS depcode
),
vis AS (
  SELECT o.vn::text AS vn,
         o.vstdate + NULLIF(btrim(o.vsttime::text), '')::time AS t0,
         o.vstdate + NULLIF(NULLIF(btrim(svt.service2::text), ''), '00:00:00')::time AS doc_end
  FROM ovst o
  CROSS JOIN prm
  LEFT JOIN service_time svt ON svt.vn::text = o.vn::text
  WHERE o.vstdate BETWEEN prm.d_from AND prm.d_to
    AND NOT EXISTS (SELECT 1 FROM er_regist e WHERE e.vn::text = o.vn::text)
    AND COALESCE(NULLIF(btrim(svt.service2_dep::text), ''), NULLIF(btrim(o.main_dep::text), ''), '')
        NOT IN (SELECT depcode FROM ex)
),
lab AS (
  SELECT l.vn::text AS vn,
         MIN(l.order_date + NULLIF(btrim(l.order_time::text), '')::time) AS ord,
         MAX(l.receive_date + NULLIF(btrim(l.receive_time::text), '')::time) AS rcv,
         MAX(l.report_date + NULLIF(btrim(l.report_time::text), '')::time) AS rpt
  FROM lab_head l
  CROSS JOIN prm
  WHERE l.order_date BETWEEN prm.d_from AND prm.d_to
  GROUP BY l.vn
),
xr AS (
  SELECT x.vn::text AS vn,
         MIN(x.request_date + NULLIF(btrim(x.request_time::text), '')::time) AS req,
         MAX(x.accept_date + NULLIF(btrim(x.accept_time::text), '')::time) AS acc,
         MAX(x.confirm_radiology_date + NULLIF(btrim(x.confirm_radiology_time::text), '')::time) AS cfm
  FROM xray_report x
  CROSS JOIN prm
  WHERE x.request_date BETWEEN prm.d_from AND prm.d_to
  GROUP BY x.vn
),
iv AS (
  SELECT 1 AS ord_no, 'lab: มาถึง -> สั่งแลป' AS metric, extract(epoch FROM (lab.ord - vis.t0)) / 60 AS m FROM vis JOIN lab USING (vn)
  UNION ALL SELECT 2, 'lab: สั่ง -> รับสิ่งส่งตรวจ', extract(epoch FROM (lab.rcv - lab.ord)) / 60 FROM vis JOIN lab USING (vn)
  UNION ALL SELECT 3, 'lab: รับสิ่งส่งตรวจ -> รายงานผล', extract(epoch FROM (lab.rpt - lab.rcv)) / 60 FROM vis JOIN lab USING (vn)
  UNION ALL SELECT 4, 'lab: สั่ง -> รายงานผล (รวม)', extract(epoch FROM (lab.rpt - lab.ord)) / 60 FROM vis JOIN lab USING (vn)
  UNION ALL SELECT 5, 'lab: รายงานผล -> แพทย์ตรวจเสร็จ', extract(epoch FROM (vis.doc_end - lab.rpt)) / 60 FROM vis JOIN lab USING (vn)
  UNION ALL SELECT 6, 'xray: มาถึง -> ขอถ่าย', extract(epoch FROM (xr.req - vis.t0)) / 60 FROM vis JOIN xr USING (vn)
  UNION ALL SELECT 7, 'xray: ขอถ่าย -> รับงาน', extract(epoch FROM (xr.acc - xr.req)) / 60 FROM vis JOIN xr USING (vn)
  UNION ALL SELECT 8, 'xray: รับงาน -> ถ่ายเสร็จ', extract(epoch FROM (xr.cfm - xr.acc)) / 60 FROM vis JOIN xr USING (vn)
  UNION ALL SELECT 9, 'xray: ขอถ่าย -> ถ่ายเสร็จ (รวม)', extract(epoch FROM (xr.cfm - xr.req)) / 60 FROM vis JOIN xr USING (vn)
  UNION ALL SELECT 10, 'xray: ถ่ายเสร็จ -> แพทย์ตรวจเสร็จ', extract(epoch FROM (vis.doc_end - xr.cfm)) / 60 FROM vis JOIN xr USING (vn)
)
SELECT metric,
       COUNT(m) AS n,
       ROUND(100.0 * COUNT(*) FILTER (WHERE m < 0) / NULLIF(COUNT(m), 0), 1) AS pct_negative,
       ROUND(100.0 * COUNT(*) FILTER (WHERE m > 480) / NULLIF(COUNT(m), 0), 1) AS pct_over_8h,
       ROUND((percentile_cont(0.5) WITHIN GROUP (ORDER BY m) FILTER (WHERE m BETWEEN CASE WHEN ord_no IN (5, 10) THEN -480 ELSE 0 END AND 480))::numeric, 1) AS median_min,
       ROUND((percentile_cont(0.9) WITHIN GROUP (ORDER BY m) FILTER (WHERE m BETWEEN CASE WHEN ord_no IN (5, 10) THEN -480 ELSE 0 END AND 480))::numeric, 1) AS p90_min
FROM iv
GROUP BY ord_no, metric
ORDER BY ord_no;

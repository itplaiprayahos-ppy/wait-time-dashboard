# แดชบอร์ดระยะเวลารอคอยผู้ป่วยนอก (OPD ≤ 2 ชม.) — HOSxP XE 4 (PostgreSQL)

React (Vite + Recharts) + Node.js (Express + pg) แปลงจากชุดคิวรี่มาตรฐาน `OPD_WAIT_TIME_KPI_STANDARD_QUERIES.sql` (MySQL) มาเป็น PostgreSQL

- **อ่านอย่างเดียว:** ทุก connection ตั้ง `default_transaction_read_only=on` และ `statement_timeout` ไว้ ใช้คำสั่ง SELECT เท่านั้น
- **ไม่มีข้อมูลระบุตัวผู้ป่วย:** API คืนค่าเฉพาะสถิติรวม ไม่มี HN, VN, ชื่อ หรือเลขบัตร
- **ปรับตามฐานจริงให้อัตโนมัติ:** ตอนเริ่มทำงานจะอ่าน `information_schema` ว่ามีตาราง/คอลัมน์ใดบ้าง (`rx_stat`, `er_regist`, `kskdepartment`, `oapp`, `lab_head`, `xray_report`, `service4_dep`, `main_dep`) ถ้าไม่มีก็ข้ามส่วนนั้นไป
- **Cache 60 วินาที** ต่อช่วงวันที่ เพื่อลดภาระฐาน HIS

## หน้าจอ

| แท็บ | เนื้อหา (อ้างอิงส่วนในไฟล์ SQL ต้นฉบับ) |
|---|---|
| ภาพรวม | KPI ผ่านเกณฑ์ ≤ 120 นาที, เวลาเฉลี่ย / มัธยฐาน / P90, สัดส่วนตามกลุ่มสี, เวลาเฉลี่ย 5 ขั้นตอน, แนวโน้มรายวัน (ส่วนที่ 1) |
| รายแผนก | คอขวดแต่ละแผนก/คลินิก (ส่วนที่ 2) |
| ช่วงเวลา | Peak hour รายชั่วโมง + สรุปตามช่วงบริการ (ส่วนที่ 3) |
| แนวโน้ม | รายวัน / รายสัปดาห์ (ISO) / รายเดือน + ปีงบประมาณ พ.ศ. (ส่วนที่ 4) |
| กลุ่มผู้ป่วย | นัด vs Walk-in × มี Lab/X-Ray vs ไม่มี พร้อมจุดคอขวด (ส่วนที่ 6) |
| คุณภาพข้อมูล | % การลงเวลาแต่ละจุดต่อแผนก เกณฑ์ ≥ 80% (ส่วนที่ 5) |
| ตรวจโครงสร้างฐานข้อมูล | นับว่าใช้คอลัมน์เวลาชุดใด ชนิดข้อมูล และตารางที่พบ (ส่วนที่ 0.1) |

## นิยามการคำนวณ (เหมือนต้นฉบับ)

- **เวลารวม** = `ovst.vsttime` (ลงทะเบียน) → เวลาแรกที่มีจาก `rx_stat.dispense_datetime` → `service7` → `service6` → `service5`
- ตัดผู้ป่วยที่อยู่ใน `er_regist` ออก
- **visit ที่มีเวลาถูกต้อง** = เวลารวม 1–480 นาที (ตัดการลืมปิด visit) ใช้เป็นตัวหารของ % ผ่านเกณฑ์
- ช่วงย่อย: รอซักประวัติ (T0→s1), ซักประวัติ (s1→s2), รอพบแพทย์ (s2→s4), พบแพทย์ (s4→s5), รอรับยา (s6→rx_stat/s7)
- แผนก = `service_time.service4_dep` → `ovst.main_dep` → `UNKNOWN`
- สถานะแผนก: เฉลี่ย ≤ 120 ผ่านเกณฑ์ · ≤ 150 เฝ้าระวัง · > 150 เกินเกณฑ์
- ค่าเกณฑ์ทั้งหมดแก้ได้ใน `server/.env`

ส่วนต่างจากต้นฉบับ MySQL: `rx_stat` ถ้ามีหลายแถวต่อ VN จะใช้เวลาล่าสุด (`MAX`) เพื่อไม่ให้นับ visit ซ้ำ, ส่วนที่ 2 กับ 5 รวมเป็นคิวรี่เดียว, รายสัปดาห์/รายเดือนรวมจากผลรายวันใน Node.js (ใช้ผลรวม ไม่ใช่เฉลี่ยของค่าเฉลี่ย ผลเท่ากับคิวรี่เดิม) และเพิ่มค่ามัธยฐาน/P90

## ติดตั้ง

ต้องมี Node.js 18 ขึ้นไป

```powershell
npm run setup
```

```powershell
Copy-Item server\.env.example server\.env
```

แล้วแก้ `server/.env` ให้ชี้ไปที่ฐาน HOSxP XE 4 (แนะนำเครื่อง Slave/Replica)

### สร้างบัญชีฐานข้อมูลแบบอ่านอย่างเดียว (ให้ DBA รันบนฐาน HOSxP)

```sql
CREATE ROLE wait_dashboard_ro LOGIN PASSWORD 'ตั้งรหัสผ่านใหม่';
GRANT CONNECT ON DATABASE hosxp TO wait_dashboard_ro;
GRANT USAGE ON SCHEMA public TO wait_dashboard_ro;
GRANT SELECT ON ovst, service_time, rx_stat, er_regist, kskdepartment, oapp, lab_head, xray_report
  TO wait_dashboard_ro;
ALTER ROLE wait_dashboard_ro SET default_transaction_read_only = on;
```

(ถ้าบางตารางไม่มีในฐาน ให้ตัดชื่อออกจากคำสั่ง GRANT)

## ใช้งาน

**โหมดพัฒนา** (เปิด 2 เทอร์มินัล):

```powershell
npm run dev:api
```

```powershell
npm run dev:web
```

เปิด http://localhost:5173

**โหมดใช้งานจริง** (พอร์ตเดียว — API เสิร์ฟหน้าเว็บให้ด้วย):

```powershell
npm run build
```

```powershell
npm start
```

เปิด http://localhost:3001 (หรือ `http://<IP เครื่อง>:3001` จากเครื่องอื่นในโรงพยาบาล)

### ขั้นตอนแรกหลังเชื่อมฐานจริง

1. เปิดแท็บ **ตรวจโครงสร้างฐานข้อมูล** แล้วกดตรวจ
2. ตั้ง `TIME_MAPPING` ตามที่ระบบแนะนำใน `server/.env` แล้วรีสตาร์ต API
   - `extended` เมื่อมีค่าใน service11/12/19 มากกว่า
   - `xe4` เมื่อไม่มีค่าใน service4 แต่มีตาราง `ovst_service_time` — เวลาเริ่มคัดกรอง/พบแพทย์มาจาก `ovst_service_time` (OPD-SCREEN / OPD-DOCTOR begin), เวลาเสร็จจาก service1 (คัดกรอง), service2 (แพทย์), service5→service7 (ห้องยา), service7→service6 (ชำระเงิน) และแผนกจาก `service2_dep`
   - หน้าตรวจโครงสร้างแสดงลำดับเวลาของทุกคอลัมน์ serviceN (มัธยฐานนาทีหลังลงทะเบียน) และการเทียบคู่ใน visit เดียวกัน ใช้ยืนยันว่าคอลัมน์ไหนคือจุดใด หากต่างจากนี้กำหนดทับรายจุดได้ด้วย `COL_*`
3. ดูชนิดข้อมูลของ `vn` และคอลัมน์เวลา — ถ้า `vn` ต่างชนิดกันระหว่างตาราง ระบบจะ cast `::text` ให้เอง (ช้าลงเล็กน้อย)
4. ถ้าตารางเสริมใดมีแต่ไม่อยากใช้ ใส่ชื่อใน `DISABLE_TABLES`
5. (ไม่บังคับ) การ์ด **รอชำระเงิน** จะแสดงเมื่อตั้ง `PAYMENT_START_COLUMN` และ `PAYMENT_END_COLUMN` เป็นคอลัมน์ `serviceN` ใน `service_time` ที่บันทึกเวลาเริ่ม/เสร็จชำระเงิน (ดูว่าคอลัมน์ไหนมีค่าได้จากหน้าตรวจโครงสร้าง ซึ่งแสดงทุกคอลัมน์ serviceN)
6. (แนะนำ) กันแผนกที่ไม่ได้ผ่านขั้นตอน OPD ปกติ (เช่น ไตเทียม ฉีดยา-ทำแผล กายภาพ) ออกจาก KPI ด้วย `EXCLUDE_DEPCODES=รหัส1,รหัส2` รัน `sql/department_coverage_check.sql` ใน pgAdmin/DBeaver ก่อนเพื่อดูว่าแผนกใดผ่านคัดกรองและแพทย์น้อย (คอลัมน์ `suggestion`)
7. การ์ด **รอผลแลป** (สั่งแลป → รายงานผล, มัธยฐาน) แสดงเองเมื่อ `lab_head` มี `order_date/order_time/report_date/report_time` แยกจาก "รวมเวลาทั้งหมด" เพราะแลปทำคู่ขนานกับการรอแพทย์ ตรวจความครบของเวลาแลป/รังสีได้ด้วย `sql/lab_xray_time_check.sql` และ `sql/lab_xray_interval_check.sql` (รังสียังไม่มีการ์ด เพราะเวลาถ่ายเสร็จบันทึกพร้อมเวลารับงาน)

### จำกัดผู้เข้าถึง
ค่าเริ่มต้น (เว้นว่าง) คือทุกเครื่องในเครือข่ายเปิดได้ ถ้าต้องการจำกัดภายหลัง ตั้งใน `server/.env` ได้สองแบบ (ใช้ร่วมกันได้):
- `ALLOW_IPS=192.168.10.0/24,192.168.20.15` เปิดได้เฉพาะเครื่องในรายการ เครื่องอื่นได้ 403 (เครื่องที่รันเซิร์ฟเวอร์เข้าได้เสมอ)
- `DASHBOARD_USER` + `DASHBOARD_PASSWORD` เบราว์เซอร์จะถามชื่อและรหัสผ่านก่อนเปิด ใช้รหัสที่ไม่ซ้ำกับรหัส HOSxP เพราะส่งผ่าน HTTP ธรรมดาในเครือข่าย

## API

| Endpoint | คำอธิบาย |
|---|---|
| `GET /api/dashboard?from=YYYY-MM-DD&to=YYYY-MM-DD` | ข้อมูลทุกแท็บ (ค.ศ., สูงสุด `MAX_RANGE_DAYS` วัน, ค่าเริ่มต้น 92) |
| `GET /api/schema-check` | ตรวจโครงสร้างและคอลัมน์เวลา |
| `GET /api/config` | เกณฑ์ ชุดคอลัมน์ และตารางที่พบ |
| `GET /api/health` | ทดสอบการเชื่อมต่อฐาน |

## SQL สำหรับรันเองใน pgAdmin / DBeaver

`sql/opd_wait_time_postgres.sql` เป็น SQL ชุดเดียวกับที่ API ใช้ (สร้างด้วย `npm run export-sql`) แก้ช่วงวันที่ในบรรทัด `prm` ของแต่ละคิวรี่ ไฟล์นี้สมมติว่ามีตารางเสริมครบ

## ทดลองด้วยฐานจำลอง (ไม่ต้องมี HOSxP)

`demo/hosxp_demo_seed.sql` สร้างตารางย่อและข้อมูลสุ่ม 4 เดือน **ห้ามรันบนฐาน HOSxP จริง** ให้สร้างฐานใหม่ก่อน:

```powershell
createdb -U postgres hosxp_demo
```

```powershell
psql -U postgres -d hosxp_demo -f demo/hosxp_demo_seed.sql
```

แล้วตั้ง `PGDATABASE=hosxp_demo` ใน `server/.env`

## โครงสร้างโปรเจกต์

```
server/
  src/config.js     ค่าตั้งจาก .env + ชุดคอลัมน์ standard / extended
  src/schema.js     อ่าน information_schema
  src/sql.js        ตัวสร้าง SQL PostgreSQL (CTE กลาง prm → b → m)
  src/aggregate.js  คำนวณ % / รวมรายสัปดาห์-เดือน / คอขวด (มี unit test)
  src/index.js      Express API + cache + เสิร์ฟหน้าเว็บ
client/src/         React (App.jsx, charts.jsx, lib.js, styles.css)
sql/                SQL ฉบับ PostgreSQL สำหรับรันเอง
demo/               ฐานจำลองสำหรับทดลอง
```

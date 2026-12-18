import { useCallback, useEffect, useState } from 'react';
import StageCards from './StageCards.jsx';
import { DistributionBar, StageChart, AvgLine, PassLine, HourlyVolume } from './charts.jsx';
import {
  STAGES,
  STATUS,
  BOTTLENECK_LABEL,
  COLORS,
  fmt,
  fmtPct,
  thDate,
  thMonth,
  presetRange,
  getJson,
} from './lib.js';

const PRESETS = [
  ['today', 'วันนี้'],
  ['7d', '7 วัน'],
  ['30d', '30 วัน'],
  ['mtd', 'เดือนนี้'],
  ['90d', '90 วัน'],
];

const TABS = [
  ['overview', 'ภาพรวม'],
  ['time', 'ช่วงเวลา'],
  ['trend', 'แนวโน้ม'],
  ['group', 'กลุ่มผู้ป่วย'],
  ['quality', 'คุณภาพข้อมูล'],
  ['schema', 'ตรวจโครงสร้างฐานข้อมูล'],
];

function StatusBadge({ status }) {
  const s = STATUS[status];
  if (!s) return <span className="muted">–</span>;
  return (
    <span className={`badge badge-${status}`}>
      <span aria-hidden="true">{s.icon}</span> {s.label}
    </span>
  );
}

function Card({ title, sub, children, className = '' }) {
  return (
    <section className={`card ${className}`}>
      {(title || sub) && (
        <header className="card-head">
          {title && <h2>{title}</h2>}
          {sub && <p>{sub}</p>}
        </header>
      )}
      {children}
    </section>
  );
}

function Kpi({ label, value, unit, foot, status }) {
  return (
    <div className="kpi">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">
        {value}
        {unit && <span className="kpi-unit">{unit}</span>}
      </div>
      <div className="kpi-foot">
        {status && <StatusBadge status={status} />}
        {foot && <span>{foot}</span>}
      </div>
    </div>
  );
}

/** แถบเฉลี่ยในตาราง (มีเส้นเกณฑ์) */
function InlineBar({ value, th }) {
  const max = Math.max(th.warn_max_min + 30, 180);
  const w = Math.min(100, ((value ?? 0) / max) * 100);
  const color = value > th.warn_max_min ? COLORS.critical : value > th.target_min ? COLORS.warning : COLORS.good;
  return (
    <div className="ibar" title={`เส้นตั้ง = เกณฑ์ ${th.target_min} นาที`}>
      <div className="ibar-track">
        <span className="ibar-fill" style={{ width: `${w}%`, background: color }} />
        <span className="ibar-target" style={{ left: `${(th.target_min / max) * 100}%` }} />
      </div>
      <b>{fmt(value)}</b>
    </div>
  );
}

function PctCell({ v, min = 80 }) {
  return <td className={`num ${v !== null && v < min ? 'bad' : ''}`}>{fmtPct(v)}</td>;
}

// ---------------- แท็บ ----------------
function Overview({ d }) {
  const ov = d.overview;
  const th = d.thresholds;
  const waits = STAGES.filter((s) => s.wait).map((s) => [s, ov[s.key] ?? -1]);
  const [worst] = waits.sort((a, b) => b[1] - a[1])[0] || [];
  const passStatus = ov.pass_120_pct === null ? null : ov.pass_120_pct >= 80 ? 'pass' : ov.pass_120_pct >= 60 ? 'watch' : 'over';
  return (
    <>
      <StageCards ov={ov} paymentEnabled={d.payment_enabled} labEnabled={d.lab_timing_enabled} />
      <div className="kpis">
        <Kpi
          label={`ผู้ป่วยที่ใช้เวลา ≤ ${th.target_min} นาที`}
          value={fmtPct(ov.pass_120_pct)}
          status={passStatus}
          foot={`${fmt(ov.pass_visits, 0)} จาก ${fmt(ov.valid_visits, 0)} ราย`}
        />
        <Kpi
          label="เวลารวมเฉลี่ย (ลงทะเบียน → รับยา)"
          value={fmt(ov.avg_total_min)}
          unit="นาที"
          status={ov.kpi_status}
          foot={`มัธยฐาน ${fmt(ov.median_total_min)} · P90 ${fmt(ov.p90_total_min)} นาที`}
        />
        <Kpi
          label="ผู้ป่วยนอก (ไม่รวม ER)"
          value={fmt(ov.total_visits, 0)}
          unit="ราย"
          foot={`มีเวลาครบใช้คำนวณได้ ${fmtPct(ov.timed_coverage_pct)}`}
        />
        <Kpi
          label="จุดรอนานที่สุด"
          value={worst ? worst.label : '–'}
          foot={worst ? `เฉลี่ย ${fmt(ov[worst.key])} นาที` : 'ไม่มีข้อมูลเวลาแต่ละจุด'}
        />
      </div>

      <div className="grid-2">
        <Card title="สัดส่วนผู้ป่วยตามระยะเวลารอคอย" sub={`คิดจากผู้ป่วยที่มีเวลาครบ 1–${th.max_valid_min} นาที`}>
          <DistributionBar ov={ov} th={th} />
        </Card>
        <Card title="เวลาเฉลี่ยแต่ละขั้นตอนบริการ" sub="แท่งสีส้ม = ขั้นตอนรอที่ใช้เวลานานที่สุด (นาที)">
          <StageChart row={ov} />
        </Card>
      </div>

      <Card title="เวลารวมเฉลี่ยรายวัน" sub="เส้นประสีแดง = เกณฑ์มาตรฐาน">
        {d.daily.length ? (
          <AvgLine data={d.daily} xKey="vstdate" xFormat={(s) => thDate(s, { day: 'numeric', month: 'short' })} th={th} tipTitle={(r) => thDate(r.vstdate, { weekday: 'short', day: 'numeric', month: 'short', year: '2-digit' })} />
        ) : (
          <Empty />
        )}
      </Card>

      <Departments d={d} />
    </>
  );
}

function Departments({ d }) {
  const th = d.thresholds;
  return (
    <Card title="วิเคราะห์รายแผนก / คลินิก (คอขวด)" sub="เรียงจากเวลารวมเฉลี่ยมากไปน้อย · เฉพาะแผนกที่มีผู้ป่วยมีเวลาครบ ≥ 10 ราย · หน่วย: นาที">
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>แผนก</th>
              <th className="num">ผู้ป่วย</th>
              <th className="num">ผ่านเกณฑ์</th>
              <th>เวลารวมเฉลี่ย</th>
              <th className="num">รอซักประวัติ</th>
              <th className="num">รอพบแพทย์</th>
              <th className="num">พบแพทย์</th>
              <th className="num">รอรับยา</th>
              <th>จุดคอขวด</th>
              <th>สถานะ</th>
            </tr>
          </thead>
          <tbody>
            {d.departments.map((r) => (
              <tr key={r.depcode}>
                <td>
                  {r.department_name}
                  <small className="muted"> {r.depcode !== 'UNKNOWN' ? r.depcode : ''}</small>
                </td>
                <td className="num">{fmt(r.total_visits, 0)}</td>
                <td className="num">{fmtPct(r.pass_120_pct)}</td>
                <td>
                  <InlineBar value={r.avg_total_min} th={th} />
                </td>
                <td className="num">{fmt(r.avg_wait_screen_min)}</td>
                <td className="num">{fmt(r.avg_wait_doctor_min)}</td>
                <td className="num">{fmt(r.avg_doctor_exam_min)}</td>
                <td className="num">{fmt(r.avg_pharmacy_min)}</td>
                <td>{BOTTLENECK_LABEL[r.bottleneck] || '–'}</td>
                <td>
                  <StatusBadge status={r.kpi_status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!d.departments.length && <Empty />}
      </div>
    </Card>
  );
}

function TimeTab({ d }) {
  const th = d.thresholds;
  return (
    <>
      <div className="grid-2">
        <Card title="จำนวนผู้ป่วยตามชั่วโมงที่ลงทะเบียน" sub="หาช่วงเวลาวิกฤต (Peak Hour)">
          {d.hourly.length ? <HourlyVolume data={d.hourly} /> : <Empty />}
        </Card>
        <Card title="เวลารวมเฉลี่ยตามชั่วโมงที่ลงทะเบียน" sub="ลงทะเบียนชั่วโมงนั้นแล้วใช้เวลาจนรับยาเฉลี่ยกี่นาที">
          {d.hourly.length ? (
            <AvgLine data={d.hourly} xKey="reg_hour" xFormat={(h) => `${String(h).padStart(2, '0')}:00`} th={th} height={240} tipTitle={(r) => `ลงทะเบียน ${r.hour_slot} น.`} />
          ) : (
            <Empty />
          )}
        </Card>
      </div>
      <Card title="สรุปตามช่วงเวลาบริการ">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>ช่วงเวลา</th>
                <th className="num">ผู้ป่วย</th>
                <th className="num">มีเวลาครบ</th>
                <th className="num">ผ่านเกณฑ์</th>
                <th>เวลารวมเฉลี่ย (นาที)</th>
              </tr>
            </thead>
            <tbody>
              {d.periods.map((r) => (
                <tr key={r.period_order}>
                  <td>{r.period_label}</td>
                  <td className="num">{fmt(r.total_visits, 0)}</td>
                  <td className="num">{fmt(r.valid_visits, 0)}</td>
                  <td className="num">{fmtPct(r.pass_120_pct)}</td>
                  <td>
                    <InlineBar value={r.avg_total_min} th={th} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

function TrendTab({ d }) {
  const [gran, setGran] = useState('weekly');
  const th = d.thresholds;
  const cfg = {
    daily: { data: d.daily, x: 'vstdate', fmt: (s) => thDate(s, { day: 'numeric', month: 'short' }), title: (r) => thDate(r.vstdate) },
    weekly: {
      data: d.weekly,
      x: 'start_date',
      fmt: (s) => thDate(s, { day: 'numeric', month: 'short' }),
      title: (r) => `สัปดาห์ ${thDate(r.start_date, { day: 'numeric', month: 'short' })} – ${thDate(r.end_date)}`,
    },
    monthly: { data: d.monthly, x: 'ym', fmt: thMonth, title: (r) => `${thMonth(r.ym)} (ปีงบ ${r.fiscal_year_be})` },
  }[gran];
  return (
    <>
      <div className="seg">
        {[
          ['daily', 'รายวัน'],
          ['weekly', 'รายสัปดาห์'],
          ['monthly', 'รายเดือน'],
        ].map(([k, l]) => (
          <button key={k} className={gran === k ? 'on' : ''} onClick={() => setGran(k)}>
            {l}
          </button>
        ))}
      </div>
      <div className="grid-2">
        <Card title="เวลารวมเฉลี่ย (นาที)">
          {cfg.data.length ? <AvgLine data={cfg.data} xKey={cfg.x} xFormat={cfg.fmt} th={th} tipTitle={cfg.title} /> : <Empty />}
        </Card>
        <Card title={`อัตราผ่านเกณฑ์ ≤ ${th.target_min} นาที (%)`}>
          {cfg.data.length ? <PassLine data={cfg.data} xKey={cfg.x} xFormat={cfg.fmt} height={260} tipTitle={cfg.title} /> : <Empty />}
        </Card>
      </div>
      <Card title="ตารางแนวโน้ม">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>ช่วง</th>
                <th className="num">ผู้ป่วย</th>
                <th className="num">มีเวลาครบ</th>
                <th className="num">ผ่านเกณฑ์</th>
                <th className="num">เวลารวมเฉลี่ย (นาที)</th>
              </tr>
            </thead>
            <tbody>
              {cfg.data.map((r) => (
                <tr key={r[cfg.x]}>
                  <td>{cfg.title(r)}</td>
                  <td className="num">{fmt(r.total_visits, 0)}</td>
                  <td className="num">{fmt(r.valid_visits, 0)}</td>
                  <td className="num">{fmtPct(r.pass_120_pct)}</td>
                  <td className="num">{fmt(r.avg_total_min)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

function GroupTab({ d }) {
  const th = d.thresholds;
  return (
    <Card title="สรุปตามบริบทผู้ป่วย" sub="ผู้ป่วยนัด vs Walk-in และมีตรวจ Lab/X-Ray vs ไม่มี · หน่วย: นาที">
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>กลุ่มผู้ป่วย</th>
              <th className="num">ผู้ป่วย</th>
              <th className="num">ผ่านเกณฑ์</th>
              <th>เวลารวมเฉลี่ย</th>
              <th className="num">รอซักประวัติ</th>
              <th className="num">รอพบแพทย์</th>
              <th className="num">รอรับยา</th>
              <th>จุดคอขวดหลัก</th>
            </tr>
          </thead>
          <tbody>
            {d.groups.map((r) => (
              <tr key={r.patient_group}>
                <td>{r.patient_group}</td>
                <td className="num">{fmt(r.total_visits, 0)}</td>
                <td className="num">{fmtPct(r.pass_120_pct)}</td>
                <td>
                  <InlineBar value={r.avg_total_min} th={th} />
                </td>
                <td className="num">{fmt(r.avg_wait_screen_min)}</td>
                <td className="num">{fmt(r.avg_wait_doctor_min)}</td>
                <td className="num">{fmt(r.avg_pharmacy_min)}</td>
                <td>{BOTTLENECK_LABEL[r.main_bottleneck] || '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!d.groups.length && <Empty />}
      </div>
    </Card>
  );
}

function QualityTab({ d }) {
  return (
    <Card
      title="ความครบถ้วนของการบันทึกเวลา"
      sub="ถ้าลงเวลาไม่ครบ ตัวเลขเวลารอคอยจะคลาดเคลื่อน · เกณฑ์ลงเวลาครบทุกจุด ≥ 80% · ตัวเลขสีแดง = ต่ำกว่า 80%"
    >
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>แผนก</th>
              <th className="num">ผู้ป่วย</th>
              <th className="num">เริ่มซักประวัติ</th>
              <th className="num">เสร็จซักประวัติ</th>
              <th className="num">เข้าพบแพทย์</th>
              <th className="num">พบแพทย์เสร็จ</th>
              <th className="num">ห้องยา/ออก</th>
              <th className="num">ครบทุกจุด</th>
              <th>สถานะ</th>
            </tr>
          </thead>
          <tbody>
            {d.dataQuality.map((r) => (
              <tr key={r.depcode}>
                <td>{r.department_name}</td>
                <td className="num">{fmt(r.total_visits, 0)}</td>
                <PctCell v={r.pct_screen_start} />
                <PctCell v={r.pct_screen_end} />
                <PctCell v={r.pct_doctor_start} />
                <PctCell v={r.pct_doctor_end} />
                <PctCell v={r.pct_pharmacy_or_exit} />
                <PctCell v={r.full_completeness_pct} />
                <td>
                  <StatusBadge status={r.full_completeness_pct >= 80 ? 'pass' : 'over'} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!d.dataQuality.length && <Empty />}
      </div>
    </Card>
  );
}

function SchemaTab() {
  const [st, setSt] = useState({ loading: false, data: null, error: null });
  const run = async () => {
    setSt({ loading: true, data: null, error: null });
    try {
      setSt({ loading: false, data: await getJson('/api/schema-check'), error: null });
    } catch (e) {
      setSt({ loading: false, data: null, error: e.message });
    }
  };
  const x = st.data;
  return (
    <Card
      title="ตรวจโครงสร้าง service_time ของ HOSxP"
      sub="รันครั้งแรกเพื่อดูว่าโรงพยาบาลบันทึกเวลาในคอลัมน์ชุดใด (นับจำนวนใน 14 วันล่าสุด ไม่มีข้อมูลผู้ป่วย)"
    >
      <button className="btn" onClick={run} disabled={st.loading}>
        {st.loading ? 'กำลังตรวจ…' : 'ตรวจโครงสร้างฐานข้อมูล'}
      </button>
      {st.error && <div className="alert">{st.error}</div>}
      {x && (
        <div className="schema">
          <p>
            ชุดคอลัมน์ที่ใช้อยู่: <b>{x.current_mapping}</b> · ระบบแนะนำ: <b>{x.suggested_mapping}</b>
            {x.current_mapping !== x.suggested_mapping && (
              <span className="bad"> — ควรตั้ง TIME_MAPPING={x.suggested_mapping} ในไฟล์ server/.env</span>
            )}
          </p>
          <p>
            ข้อมูลใน ovst: {thDate(x.data_range?.min_date)} – {thDate(x.data_range?.max_date)}
          </p>
          <div className="grid-2">
            <table>
              <thead>
                <tr>
                  <th>คอลัมน์</th>
                  <th className="num">มีค่าเวลา (14 วัน)</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(x.counts_last_14_days).map(([k, v]) => (
                  <tr key={k}>
                    <td>{k === 'total_rows_14d' ? 'จำนวน visit ทั้งหมด' : k}</td>
                    <td className="num">{fmt(v, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <table>
              <thead>
                <tr>
                  <th>ตาราง/คอลัมน์เสริม</th>
                  <th>พบ</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(x.features).map(([k, v]) => (
                  <tr key={k}>
                    <td>{k}</td>
                    <td>{v ? <span className="ok">✓ ใช้งาน</span> : <span className="bad">✕ ไม่พบ</span>}</td>
                  </tr>
                ))}
                {Object.entries(x.column_types).map(([k, v]) => (
                  <tr key={k}>
                    <td className="muted">{k}</td>
                    <td className="muted">{v || '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Card>
  );
}

const Empty = () => <div className="empty">ไม่มีข้อมูลในช่วงวันที่ที่เลือก</div>;

// ---------------- App ----------------
export default function App() {
  const [range, setRange] = useState(() => presetRange('30d'));
  const [preset, setPreset] = useState('30d');
  const [tab, setTab] = useState('overview');
  const [state, setState] = useState({ loading: true, data: null, error: null });

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await getJson(`/api/dashboard?from=${range.from}&to=${range.to}`);
      setState({ loading: false, data, error: null });
    } catch (e) {
      setState((s) => ({ ...s, loading: false, error: e.message }));
    }
  }, [range]);

  useEffect(() => {
    load();
  }, [load]);

  const d = state.data;

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1>ระยะเวลารอคอยผู้ป่วยนอก (OPD ≤ 2 ชม.)</h1>
          <p className="muted">
            HOSxP XE 4 · {thDate(range.from, { day: 'numeric', month: 'short', year: 'numeric' })} –{' '}
            {thDate(range.to, { day: 'numeric', month: 'short', year: 'numeric' })}
            {d && ` · อัปเดต ${new Date(d.generated_at).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })} น.`}
          </p>
        </div>
        <div className="filters">
          <div className="seg">
            {PRESETS.map(([k, l]) => (
              <button
                key={k}
                className={preset === k ? 'on' : ''}
                onClick={() => {
                  setPreset(k);
                  setRange(presetRange(k));
                }}
              >
                {l}
              </button>
            ))}
          </div>
          <label>
            ตั้งแต่
            <input type="date" value={range.from} max={range.to} onChange={(e) => e.target.value && (setPreset(null), setRange((r) => ({ ...r, from: e.target.value })))} />
          </label>
          <label>
            ถึง
            <input type="date" value={range.to} min={range.from} onChange={(e) => e.target.value && (setPreset(null), setRange((r) => ({ ...r, to: e.target.value })))} />
          </label>
          <button className="btn" onClick={load} disabled={state.loading}>
            {state.loading ? 'กำลังโหลด…' : 'รีเฟรช'}
          </button>
          <button className="btn btn-ghost" onClick={() => window.print()} disabled={!d} title="พิมพ์หรือบันทึกเป็น PDF">
            พิมพ์ / PDF
          </button>
        </div>
      </header>

      <nav className="tabs">
        {TABS.map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </nav>

      {state.error && tab !== 'schema' && <div className="alert">{state.error}</div>}

      <main className={state.loading && d ? 'dim' : ''}>
        {tab === 'schema' ? (
          <SchemaTab />
        ) : !d ? (
          state.loading ? <div className="empty">กำลังดึงข้อมูลจาก HOSxP…</div> : null
        ) : (
          <>
            {tab === 'overview' && <Overview d={d} />}
            {tab === 'time' && <TimeTab d={d} />}
            {tab === 'trend' && <TrendTab d={d} />}
            {tab === 'group' && <GroupTab d={d} />}
            {tab === 'quality' && <QualityTab d={d} />}
          </>
        )}
      </main>

      <footer className="foot muted">
        เวลารวม = ลงทะเบียน (ovst.vsttime) ถึงรับยาเสร็จ (rx_stat / ห้องยา / พบแพทย์เสร็จ) · ไม่รวมผู้ป่วยห้องฉุกเฉิน · ตัดค่าเกิน{' '}
        {d?.thresholds.max_valid_min ?? 480} นาที · ข้อมูลสถิติรวม ไม่มีข้อมูลระบุตัวผู้ป่วย
      </footer>
    </div>
  );
}

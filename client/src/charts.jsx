import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Cell,
  LabelList,
} from 'recharts';
import { COLORS, STAGES, fmt, fmtPct } from './lib.js';

const axisProps = {
  tick: { fill: COLORS.ink2, fontSize: 12 },
  tickLine: false,
  axisLine: { stroke: COLORS.axis },
};

function Tip({ active, payload, label, rows, title }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="tip">
      <div className="tip-title">{title ? title(d, label) : label}</div>
      {rows(d).map(([k, v]) => (
        <div key={k} className="tip-row">
          <span>{k}</span>
          <b>{v}</b>
        </div>
      ))}
    </div>
  );
}

/** แท่ง 100% แสดงสัดส่วนตามกลุ่มสี Traffic-Light */
export function DistributionBar({ ov, th }) {
  const okOnly = Math.max(0, (ov.pass_visits ?? 0) - (ov.good_visits ?? 0));
  const segs = [
    { key: 'good', label: `≤ ${th.good_min} นาที (ดีมาก)`, n: ov.good_visits, color: COLORS.good },
    { key: 'pass', label: `${th.good_min + 1}–${th.target_min} นาที (ผ่าน)`, n: okOnly, color: COLORS.pass },
    { key: 'watch', label: `${th.target_min + 1}–${th.warn_max_min} นาที (เฝ้าระวัง)`, n: ov.watch_visits, color: COLORS.warning },
    { key: 'over', label: `> ${th.warn_max_min} นาที (เกินเกณฑ์)`, n: ov.over_visits, color: COLORS.critical },
  ];
  const total = ov.valid_visits || 0;
  return (
    <div>
      <div className="dist-bar" role="img" aria-label="สัดส่วนผู้ป่วยตามช่วงเวลารอคอย">
        {segs.map((s) =>
          s.n > 0 ? (
            <div
              key={s.key}
              className="dist-seg"
              style={{ flexGrow: s.n, background: s.color }}
              title={`${s.label}: ${fmt(s.n, 0)} ราย (${fmtPct((100 * s.n) / total)})`}
            />
          ) : null,
        )}
      </div>
      <ul className="legend">
        {segs.map((s) => (
          <li key={s.key}>
            <i style={{ background: s.color }} />
            <span>{s.label}</span>
            <b>{total ? fmtPct((100 * s.n) / total) : '–'}</b>
            <small>{fmt(s.n, 0)} ราย</small>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** เวลาเฉลี่ยแต่ละขั้นตอน — เน้นขั้นตอนรอที่นานที่สุด */
export function StageChart({ row }) {
  const data = STAGES.map((s) => ({ ...s, value: row[s.key] }));
  const maxWait = Math.max(...data.filter((d) => d.wait).map((d) => d.value ?? 0));
  return (
    <ResponsiveContainer width="100%" height={230}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 56, left: 8, bottom: 4 }} barCategoryGap={10}>
        <CartesianGrid horizontal={false} stroke={COLORS.grid} />
        <XAxis type="number" {...axisProps} unit=" น." />
        <YAxis type="category" dataKey="label" width={92} {...axisProps} axisLine={false} />
        <Tooltip
          cursor={{ fill: 'rgba(0,0,0,0.04)' }}
          content={<Tip rows={(d) => [['เวลาเฉลี่ย', `${fmt(d.value)} นาที`]]} />}
        />
        <Bar dataKey="value" radius={[0, 4, 4, 0]} maxBarSize={26}>
          {data.map((d) => (
            <Cell key={d.key} fill={d.wait && d.value === maxWait && maxWait > 0 ? COLORS.serious : COLORS.series} />
          ))}
          <LabelList dataKey="value" position="right" formatter={(v) => (v === null ? '–' : `${fmt(v)} น.`)} fill="#191919" fontSize={12} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/** กราฟเส้นค่าเฉลี่ย พร้อมเส้นเกณฑ์ */
export function AvgLine({ data, xKey, xFormat, th, height = 260, tipTitle }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 12, right: 64, left: 0, bottom: 4 }}>
        <CartesianGrid vertical={false} stroke={COLORS.grid} />
        <XAxis dataKey={xKey} tickFormatter={xFormat} {...axisProps} minTickGap={16} />
        <YAxis {...axisProps} axisLine={false} unit=" น." width={56} domain={[0, (max) => Math.max(th.warn_max_min, Math.ceil(max / 30) * 30)]} />
        <ReferenceLine y={th.target_min} stroke={COLORS.critical} strokeDasharray="4 4" label={{ value: `เกณฑ์ ${th.target_min}`, position: 'right', fill: COLORS.critical, fontSize: 12 }} />
        <Tooltip
          content={
            <Tip
              title={tipTitle}
              rows={(d) => [
                ['เวลารวมเฉลี่ย', `${fmt(d.avg_total_min)} นาที`],
                ['ผ่านเกณฑ์', fmtPct(d.pass_120_pct)],
                ['ผู้ป่วย', `${fmt(d.total_visits, 0)} ราย`],
              ]}
            />
          }
        />
        <Line type="monotone" dataKey="avg_total_min" stroke={COLORS.series} strokeWidth={2} dot={data.length <= 31 ? { r: 3 } : false} activeDot={{ r: 5 }} connectNulls />
      </LineChart>
    </ResponsiveContainer>
  );
}

/** กราฟเส้นอัตราผ่านเกณฑ์ (%) */
export function PassLine({ data, xKey, xFormat, height = 220, tipTitle, target }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 12, right: target ? 64 : 24, left: 0, bottom: 4 }}>
        <CartesianGrid vertical={false} stroke={COLORS.grid} />
        <XAxis dataKey={xKey} tickFormatter={xFormat} {...axisProps} minTickGap={16} />
        <YAxis {...axisProps} axisLine={false} unit="%" width={56} domain={[0, 100]} />
        {target && (
          <ReferenceLine y={target} stroke={COLORS.critical} strokeDasharray="4 4" label={{ value: `เป้า ${target}%`, position: 'right', fill: COLORS.critical, fontSize: 12 }} />
        )}
        <Tooltip
          content={
            <Tip
              title={tipTitle}
              rows={(d) => [
                ['ผ่านเกณฑ์', fmtPct(d.pass_120_pct)],
                ['ผู้ป่วยที่มีเวลาครบ', `${fmt(d.valid_visits, 0)} ราย`],
              ]}
            />
          }
        />
        <Line type="monotone" dataKey="pass_120_pct" stroke={COLORS.good} strokeWidth={2} dot={data.length <= 31 ? { r: 3 } : false} activeDot={{ r: 5 }} connectNulls />
      </LineChart>
    </ResponsiveContainer>
  );
}

/** จำนวนผู้ป่วยรายชั่วโมงที่ลงทะเบียน */
export function HourlyVolume({ data }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={data} margin={{ top: 12, right: 24, left: 0, bottom: 4 }}>
        <CartesianGrid vertical={false} stroke={COLORS.grid} />
        <XAxis dataKey="reg_hour" tickFormatter={(h) => `${String(h).padStart(2, '0')}:00`} {...axisProps} />
        <YAxis {...axisProps} axisLine={false} width={56} />
        <Tooltip
          cursor={{ fill: 'rgba(0,0,0,0.04)' }}
          content={
            <Tip
              title={(d) => `ลงทะเบียน ${d.hour_slot} น.`}
              rows={(d) => [
                ['ผู้ป่วย', `${fmt(d.total_visits, 0)} ราย`],
                ['เวลารวมเฉลี่ย', `${fmt(d.avg_total_min)} นาที`],
                ['ผ่านเกณฑ์', fmtPct(d.pass_120_pct)],
              ]}
            />
          }
        />
        <Bar dataKey="total_visits" fill={COLORS.series} radius={[4, 4, 0, 0]} maxBarSize={36} />
      </BarChart>
    </ResponsiveContainer>
  );
}

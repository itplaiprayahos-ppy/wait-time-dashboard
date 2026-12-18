// การ์ดเวลาเฉลี่ยแต่ละขั้นตอนบริการ (HH:MM:SS + ~นาที)
import { fmt } from './lib.js';

const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' };

const ICONS = {
  clipboard: (
    <>
      <rect x="6" y="4" width="12" height="17" rx="2" {...P} />
      <path d="M9 4h6v3H9z" {...P} />
      <path d="M9 12h6M9 16h4" {...P} />
    </>
  ),
  notes: (
    <>
      <rect x="4" y="5" width="13" height="15" rx="2" {...P} />
      <path d="M8 3v4M13 3v4M8 11h5M8 15h3" {...P} />
      <path d="M19 13v6M16 16h6" {...P} />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" {...P} />
      <path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" {...P} />
    </>
  ),
  stethoscope: (
    <>
      <path d="M6 3v6a5 5 0 0 0 10 0V3" {...P} />
      <path d="M11 14v2a5 5 0 0 0 10 0v-2" {...P} />
      <circle cx="21" cy="12" r="0.5" {...P} />
    </>
  ),
  pill: (
    <>
      <rect x="3" y="8.5" width="18" height="7" rx="3.5" transform="rotate(-45 12 12)" {...P} />
      <path d="M9.5 9.5l5 5" {...P} />
    </>
  ),
  receipt: (
    <>
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" {...P} />
      <path d="M9 8h6M9 12h6M9 16h3" {...P} />
    </>
  ),
  flask: (
    <>
      <path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3" {...P} />
      <path d="M7.5 15h9" {...P} />
    </>
  ),
  timer: (
    <>
      <circle cx="12" cy="14" r="7" {...P} />
      <path d="M12 14V10M10 3h4M19 7l-1.5 1.5" {...P} />
    </>
  ),
};

/** วินาที -> HH:MM:SS */
export function hms(sec) {
  if (sec === null || sec === undefined || Number.isNaN(sec) || sec < 0) return '--:--:--';
  const s = Math.round(sec);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

const CARDS = [
  { key: 'wait_screen', label: 'รอคัดกรอง', icon: 'clipboard', tone: 'blue', wait: true },
  { key: 'screening', label: 'ซักประวัติ', icon: 'notes', tone: 'green' },
  { key: 'wait_doctor', label: 'รอพบแพทย์', icon: 'user', tone: 'indigo', wait: true },
  { key: 'doctor_exam', label: 'ตรวจรักษา', icon: 'stethoscope', tone: 'purple' },
  { key: 'pharmacy', label: 'รอรับยา', icon: 'pill', tone: 'amber', wait: true },
  { key: 'payment', label: 'รอชำระเงิน', icon: 'receipt', tone: 'teal', wait: true, optional: true },
];

function Card({ label, icon, tone, sec, min, total, flag, side, foot, title }) {
  return (
    <div className={`stage-card ${total ? 'stage-total' : ''} ${flag ? 'stage-flag' : ''} ${side ? 'stage-side' : ''}`} title={title}>
      <div className={`stage-icon tone-${tone}`} aria-hidden="true">
        <svg viewBox="0 0 24 24" width="20" height="20">
          {ICONS[icon]}
        </svg>
      </div>
      <div className="stage-body">
        <div className="stage-label">
          {label}
          {flag && <span className="stage-tag">รอนานสุด</span>}
        </div>
        <div className="stage-time">{hms(sec)}</div>
        <div className="stage-min">{foot ?? (min === null || min === undefined ? 'ไม่มีข้อมูล' : `~${fmt(min)} นาที`)}</div>
      </div>
    </div>
  );
}

export default function StageCards({ ov, paymentEnabled, labEnabled }) {
  const cards = CARDS.filter((c) => !c.optional || paymentEnabled);
  const waitVals = cards.filter((c) => c.wait).map((c) => ov[`avg_${c.key}_min`] ?? -1);
  const maxWait = Math.max(...waitVals);
  return (
    <div className="stage-row">
      {cards.map((c) => (
        <Card
          key={c.key}
          {...c}
          sec={ov[`avg_${c.key}_sec`]}
          min={ov[`avg_${c.key}_min`]}
          flag={c.wait && maxWait > 0 && ov[`avg_${c.key}_min`] === maxWait}
        />
      ))}
      <Card label="รวมเวลาทั้งหมด" icon="timer" tone="total" sec={ov.avg_total_sec} min={ov.avg_total_min} total />
      {labEnabled && (
        <Card
          label="รอผลแลป"
          icon="flask"
          tone="rose"
          side
          sec={ov.median_lab_min === null || ov.median_lab_min === undefined ? null : ov.median_lab_min * 60}
          foot={ov.lab_visits ? `มัธยฐาน · ${fmt(ov.lab_visits, 0)} ราย` : 'ไม่มีข้อมูล'}
          title={`สั่งแลป -> รายงานผล (มัธยฐาน ${fmt(ov.median_lab_min)} นาที, P90 ${fmt(ov.p90_lab_min)} นาที) เฉพาะผู้ป่วยที่ส่งตรวจ ทำคู่ขนานกับการรอแพทย์ จึงไม่รวมใน 'รวมเวลาทั้งหมด'`}
        />
      )}
    </div>
  );
}

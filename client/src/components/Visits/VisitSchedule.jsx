import React, { useCallback, useEffect, useMemo, useState } from 'react';
import './VisitSchedule.css';

// «جدول الزيارات» — the FabLab visit slots of a month, a quarter or a year
// for the project manager and the manager: who is responsible for each
// visit and whether a group booked it. Read only; the admin opens the
// slots and names the responsible employee in «زيارات فاب لاب».
//   api — axios instance; url — the list endpoint (?from&to).

const pad = (n) => String(n).padStart(2, '0');
const riyadhToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date());
const LOCALE = 'ar-SA-u-ca-gregory-nu-latn';
const monthName = (y, m) => new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(LOCALE, { month: 'long', timeZone: 'UTC' });
const dayLabel = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const QUARTERS = ['الأول', 'الثاني', 'الثالث', 'الرابع'];

const PERIODS = [
  { k: 'month', l: 'شهر', step: 1 },
  { k: 'quarter', l: 'ربع سنة', step: 3 },
  { k: 'year', l: 'سنة', step: 12 }
];

// { from, to, label } of the period holding year y / month m.
const rangeOf = (period, y, m) => {
  if (period === 'year') return { from: `${y}-01-01`, to: `${y}-12-31`, label: `سنة ${y}` };
  if (period === 'quarter') {
    const q = Math.floor((m - 1) / 3);
    const m1 = q * 3 + 1; const m3 = m1 + 2;
    return { from: `${y}-${pad(m1)}-01`, to: `${y}-${pad(m3)}-${pad(lastDay(y, m3))}`, label: `الربع ${QUARTERS[q]} ${y}`, sub: `${monthName(y, m1)} – ${monthName(y, m3)}` };
  }
  return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(lastDay(y, m))}`, label: `${monthName(y, m)} ${y}` };
};

const STATUS = {
  booked: { l: 'محجوزة', icon: '✓' },
  open: { l: 'متاحة — لم تُحجز', icon: '○' },
  inactive: { l: 'موقوفة', icon: '⏸' },
  past: { l: 'انتهت دون حجز', icon: '—' }
};
const statusOf = (s) => (s.booking ? 'booked' : s.isPast ? 'past' : !s.isActive ? 'inactive' : 'open');
const stageOf = (b) => (!b ? '' : b.visitorDecision === 'accepted' ? 'تم إشعار الزائر بالقبول'
  : b.approvalStatus === 'approved' ? 'معتمدة من المدير' : b.approvalStatus === 'pending' ? 'بانتظار اعتماد المدير' : 'طلب جديد بانتظار المراجعة');

const VisitSchedule = ({ api, url, theme = 'light' }) => {
  const today = riyadhToday();
  const [period, setPeriod] = useState('month');
  const [ym, setYm] = useState(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) }));
  const [slots, setSlots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [who, setWho] = useState('all');       // 'all' | 'none' | employeeId
  const [status, setStatus] = useState('all'); // 'all' | STATUS key

  const range = rangeOf(period, ym.y, ym.m);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get(url, { params: { from: range.from, to: range.to } });
      setSlots(Array.isArray(data) ? data : []);
    } catch (err) {
      setSlots([]);
      setError(err?.response?.data?.messageAr || err?.response?.data?.message || 'تعذّر تحميل جدول الزيارات');
    } finally {
      setLoading(false);
    }
  }, [api, url, range.from, range.to]);

  useEffect(() => { load(); }, [load]);

  const shift = (dir) => {
    const step = PERIODS.find(p => p.k === period).step * dir;
    setYm(({ y, m }) => {
      const d = new Date(Date.UTC(y, m - 1 + step, 1));
      return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 };
    });
  };
  const isCurrent = (() => {
    const t = rangeOf(period, Number(today.slice(0, 4)), Number(today.slice(5, 7)));
    return t.from === range.from;
  })();

  // Per responsible employee: slots, booked, open, visitors.
  const people = useMemo(() => {
    const m = new Map();
    slots.forEach(s => {
      const key = s.responsible ? s.responsible.employeeId : 'none';
      if (!m.has(key)) m.set(key, { key, name: s.responsible ? s.responsible.name : 'بدون مسؤول', total: 0, booked: 0, open: 0, visitors: 0 });
      const r = m.get(key);
      r.total++;
      const st = statusOf(s);
      if (st === 'booked') { r.booked++; r.visitors += Number(s.booking.visitorsCount) || 0; }
      if (st === 'open') r.open++;
    });
    return [...m.values()].sort((a, b) => (a.key === 'none') - (b.key === 'none') || b.total - a.total || String(a.name).localeCompare(String(b.name), 'ar'));
  }, [slots]);

  const counts = useMemo(() => {
    const c = { all: slots.length, booked: 0, open: 0, inactive: 0, past: 0, none: 0, visitors: 0 };
    slots.forEach(s => {
      const st = statusOf(s);
      c[st]++;
      if (!s.responsible) c.none++;
      if (st === 'booked') c.visitors += Number(s.booking.visitorsCount) || 0;
    });
    return c;
  }, [slots]);

  const shown = slots.filter(s => (who === 'all' || (who === 'none' ? !s.responsible : s.responsible?.employeeId === who))
    && (status === 'all' || statusOf(s) === status));

  // Grouped by month, then by date.
  const groups = useMemo(() => {
    const out = [];
    shown.forEach(s => {
      const mk = s.date.slice(0, 7);
      let g = out[out.length - 1];
      if (!g || g.mk !== mk) { g = { mk, label: `${monthName(Number(mk.slice(0, 4)), Number(mk.slice(5, 7)))} ${mk.slice(0, 4)}`, days: [] }; out.push(g); }
      let d = g.days[g.days.length - 1];
      if (!d || d.date !== s.date) { d = { date: s.date, items: [] }; g.days.push(d); }
      d.items.push(s);
    });
    return out;
  }, [shown]);

  const whoName = who === 'all' ? '' : (people.find(p => p.key === who)?.name || '');

  return (
    <div className="vsch" data-theme={theme} dir="rtl">
      <div className="vsch-head">
        <div>
          <h2>جدول الزيارات</h2>
          <p>مواعيد زيارات فاب لاب، ومن المسؤول عن كل زيارة، وهل حُجزت. يفتح الأدمن المواعيد ويحدد المسؤول من «زيارات فاب لاب».</p>
        </div>
        <button type="button" className="vsch-btn ghost" onClick={load} disabled={loading}>↻ تحديث</button>
      </div>

      <div className="vsch-bar">
        <div className="vsch-pills" role="tablist" aria-label="الفترة">
          {PERIODS.map(p => (
            <button key={p.k} type="button" role="tab" aria-selected={period === p.k} className={period === p.k ? 'is-on' : ''} onClick={() => setPeriod(p.k)}>{p.l}</button>
          ))}
        </div>
        <div className="vsch-nav">
          <button type="button" onClick={() => shift(-1)} aria-label="الفترة السابقة">›</button>
          <div className="vsch-range">
            <b>{range.label}</b>
            {range.sub && <span>{range.sub}</span>}
          </div>
          <button type="button" onClick={() => shift(1)} aria-label="الفترة التالية">‹</button>
          {!isCurrent && (
            <button type="button" className="vsch-btn ghost sm" onClick={() => setYm({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) })}>
              {period === 'year' ? 'السنة الحالية' : period === 'quarter' ? 'الربع الحالي' : 'الشهر الحالي'}
            </button>
          )}
        </div>
      </div>

      <div className="vsch-tiles">
        {[
          { k: 'all', l: 'مواعيد الزيارات', n: counts.all },
          { k: 'booked', l: 'محجوزة', n: counts.booked, sub: counts.visitors ? `${counts.visitors} زائر` : '' },
          { k: 'open', l: 'متاحة لم تُحجز', n: counts.open },
          { k: 'inactive', l: 'موقوفة', n: counts.inactive },
          { k: 'past', l: 'انتهت دون حجز', n: counts.past }
        ].map(t => (
          <button key={t.k} type="button" className={`vsch-tile ${t.k} ${status === t.k ? 'is-on' : ''}`} onClick={() => setStatus(t.k === status ? 'all' : t.k)} aria-pressed={status === t.k}>
            <span className="vsch-tile-n">{t.n}</span>
            <span className="vsch-tile-l">{t.k !== 'all' && <i aria-hidden="true">{STATUS[t.k].icon}</i>}{t.l}</span>
            {t.sub && <span className="vsch-tile-sub">{t.sub}</span>}
          </button>
        ))}
      </div>

      {error && <div className="vsch-error">{error}</div>}

      {people.length > 0 && (
        <div className="vsch-card">
          <div className="vsch-card-head">
            <h3>المسؤولون عن الزيارات</h3>
            {counts.none > 0 && <span className="vsch-warn">⚠ {counts.none} موعد بدون مسؤول</span>}
          </div>
          <div className="vsch-table-wrap">
            <table className="vsch-table">
              <thead>
                <tr><th>المسؤول</th><th>المواعيد</th><th>محجوزة</th><th>متاحة</th><th>الزوار</th><th aria-label="تصفية" /></tr>
              </thead>
              <tbody>
                {people.map(p => (
                  <tr key={p.key} className={`${p.key === 'none' ? 'none' : ''} ${who === p.key ? 'is-on' : ''}`}>
                    <td><b>{p.key === 'none' ? '⚠ ' : '👤 '}{p.name}</b></td>
                    <td>{p.total}</td>
                    <td>{p.booked}</td>
                    <td>{p.open}</td>
                    <td>{p.visitors || '—'}</td>
                    <td>
                      <button type="button" className="vsch-btn ghost sm" onClick={() => setWho(who === p.key ? 'all' : p.key)}>
                        {who === p.key ? 'عرض الكل' : 'زياراته'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {(who !== 'all' || status !== 'all') && (
        <div className="vsch-filter">
          <span>عرض: {who !== 'all' ? <b>{whoName}</b> : 'كل المسؤولين'} · {status !== 'all' ? <b>{STATUS[status].l}</b> : 'كل الحالات'}</span>
          <button type="button" className="vsch-btn ghost sm" onClick={() => { setWho('all'); setStatus('all'); }}>✕ إزالة التصفية</button>
        </div>
      )}

      {loading ? (
        <div className="vsch-empty">جارٍ التحميل…</div>
      ) : !error && shown.length === 0 ? (
        <div className="vsch-empty">{slots.length ? 'لا توجد زيارات تطابق التصفية.' : `لا توجد مواعيد زيارات في ${range.label}.`}</div>
      ) : (
        groups.map(g => (
          <section key={g.mk} className="vsch-month">
            {period !== 'month' && <h3 className="vsch-month-title">{g.label} <span>{g.days.reduce((n, d) => n + d.items.length, 0)} موعد</span></h3>}
            <div className="vsch-days">
              {g.days.map(d => (
                <div key={d.date} className={`vsch-day ${d.date === today ? 'today' : ''} ${d.date < today ? 'past' : ''}`}>
                  <div className="vsch-day-date">{dayLabel(d.date)}{d.date === today && <span className="vsch-today">اليوم</span>}</div>
                  <div className="vsch-day-items">
                    {d.items.map(s => {
                      const st = statusOf(s);
                      const b = s.booking;
                      return (
                        <div key={s.slotId} className={`vsch-row ${st}`}>
                          <span className="vsch-time" dir="ltr">{s.startTime}–{s.endTime}</span>
                          <span className={`vsch-owner ${s.responsible ? '' : 'none'}`}>{s.responsible ? `👤 ${s.responsible.name}` : '⚠ بدون مسؤول'}</span>
                          <span className={`vsch-status ${st}`}><i aria-hidden="true">{STATUS[st].icon}</i>{STATUS[st].l}</span>
                          <span className="vsch-what">
                            {b ? (
                              <>
                                <b dir="ltr">{b.visitNumberLabel}</b> · {b.entityName} · 👥 {b.visitorsCount}
                                <small>{stageOf(b)}</small>
                              </>
                            ) : (
                              <span className="vsch-muted">تتسع لـ {s.capacity} زائر</span>
                            )}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
};

export default VisitSchedule;

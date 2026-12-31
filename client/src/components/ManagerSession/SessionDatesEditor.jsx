import React, { useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import { errMsg, dayMid, timeAr } from './msShared';

// «أوقات الإتاحة» of «جلسات مع المدير»: the manager picks the dates he
// receives people on (a month calendar) and the hours of each date; they are
// cut into 30-minute sessions, 30 minutes apart. No weekly days.
const WEEK = ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];
const DEFAULT_RANGES = [{ from: '16:00', to: '19:00' }];
const pad = (n) => String(n).padStart(2, '0');
const toMin = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); return m ? +m[1] * 60 + +m[2] : null; };
const slotsIn = (r, len, gap) => { const a = toMin(r.from); const b = toMin(r.to); return a != null && b != null && b - a >= len ? Math.floor((b - a + gap) / (len + gap)) : 0; };
const countOf = (ranges, len, gap) => (ranges || []).reduce((a, r) => a + slotsIn(r, len, gap), 0);
const arSlots = (n) => (n === 0 ? 'لا جلسات' : n === 1 ? 'جلسة واحدة' : n === 2 ? 'جلستان' : n <= 10 ? `${n} جلسات` : `${n} جلسة`);
const arDates = (n) => (n === 1 ? 'تاريخ واحد' : n === 2 ? 'تاريخان' : n <= 10 ? `${n} تواريخ` : `${n} تاريخًا`);
const riyadhToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date());
const addDays = (date, n) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const monthAdd = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`; };
const monthTitle = (ym) => new Date(`${ym}-15T12:00:00Z`).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const cloneDates = (dates) => Object.fromEntries(Object.entries(dates || {}).map(([d, rs]) => [d, rs.map(r => ({ ...r }))]));
const sortedKeys = (dates) => Object.keys(dates).sort();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// The cells of a month: blanks before the 1st (weeks start on Sunday).
const monthCells = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [...Array(first).fill(null), ...Array.from({ length: n }, (_, i) => `${ym}-${pad(i + 1)}`)];
};

const SessionDatesEditor = ({ api, base, schedule, closed = [], onSaved }) => {
  const len = Number(schedule.slotMin) || 30;
  const gap = Number(schedule.gapMin) || 0;
  const today = riyadhToday();
  const lastDay = addDays(today, 366);
  const [dates, setDates] = useState(() => cloneDates(schedule.dates));
  const [leadDays, setLeadDays] = useState(schedule.leadDays);
  const [month, setMonth] = useState(() => (sortedKeys(schedule.dates)[0] || today).slice(0, 7));
  const [lastUsed, setLastUsed] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const closedSet = useMemo(() => new Set(closed), [closed]);
  const keys = sortedKeys(dates);
  const firstBookable = addDays(today, Number(leadDays) || 0);
  const total = keys.reduce((a, d) => a + (closedSet.has(d) ? 0 : countOf(dates[d], len, gap)), 0);
  const dirty = !same({ dates, leadDays }, { dates: cloneDates(schedule.dates), leadDays: schedule.leadDays });
  const minMonth = today.slice(0, 7);
  const maxMonth = lastDay.slice(0, 7);

  const setRanges = (d, ranges) => { setDates(v => ({ ...v, [d]: ranges })); setLastUsed(d); };
  const remove = (d) => setDates(v => { const { [d]: _, ...rest } = v; return rest; });
  // A new date takes the hours of the date last edited (else the one before it).
  const toggle = (d) => {
    if (dates[d]) { remove(d); return; }
    const from = (lastUsed && dates[lastUsed]) || dates[keys.filter(x => x < d).pop()] || dates[keys[0]];
    setDates(v => ({ ...v, [d]: (from && from.length ? from : DEFAULT_RANGES).map(r => ({ ...r })) }));
    setLastUsed(d);
  };

  const save = async () => {
    const empty = keys.filter(d => !dates[d].length);
    if (empty.length) { toast.error(`${dayMid(empty[0])}: أضف فترة أو احذف التاريخ`); return; }
    setBusy(true);
    try {
      const { data: r } = await api.put(`${base}/schedule`, { leadDays, dates });
      setResult(r);
      setDates(cloneDates(r.schedule.dates));
      setLeadDays(r.schedule.leadDays);
      onSaved();
      toast.success(`حُفظت أوقات الإتاحة — ${arSlots(r.freeSlots)} متاحة للحجز`);
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر الحفظ'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="cd-sched ms-dates">
      <section className="tk-panel">
        <h4 className="tk-panel-title">تواريخ استقبال الجلسات</h4>
        <p className="tk-hint">اضغط على التواريخ التي تستقبل فيها الجلسات الحضورية، ثم حدد أوقات كل تاريخ — تُقسَّم إلى جلسات مدة كل منها نصف ساعة، وبين كل جلستين نصف ساعة، ويحجز المستفيد ما لم يُحجز منها من الرابط الخاص. التواريخ غير المختارة لا تظهر للحجز.</p>

        <div className="ms-cal" aria-label="اختيار التواريخ">
          <div className="ms-cal-head">
            <button type="button" className="tk-ibtn" aria-label="الشهر السابق" disabled={month <= minMonth} onClick={() => setMonth(m => monthAdd(m, -1))}>›</button>
            <b>{monthTitle(month)}</b>
            <button type="button" className="tk-ibtn" aria-label="الشهر التالي" disabled={month >= maxMonth} onClick={() => setMonth(m => monthAdd(m, 1))}>‹</button>
          </div>
          <div className="ms-cal-grid" role="grid">
            {WEEK.map(w => <span key={w} className="ms-cal-wd" aria-hidden="true">{w}</span>)}
            {monthCells(month).map((d, i) => {
              if (!d) return <span key={`b${i}`} />;
              const past = d < today || d > lastDay;
              const hol = closedSet.has(d);
              const on = !!dates[d];
              const soon = on && d < firstBookable;
              const n = on ? countOf(dates[d], len, gap) : 0;
              const title = hol ? 'إجازة رسمية في التقويم السنوي — مغلق' : past ? '' : soon ? `أقرب من مهلة الحجز (${leadDays} أيام) — لا يظهر للحجز` : on ? `${dayMid(d)} — ${arSlots(n)}` : `إضافة ${dayMid(d)}`;
              return (
                <button key={d} type="button" className={`ms-cal-day${on ? ' on' : ''}${hol ? ' hol' : ''}${soon ? ' soon' : ''}${d === today ? ' today' : ''}`}
                  disabled={past || (hol && !on)} aria-pressed={on} title={title} aria-label={title || dayMid(d)} onClick={() => toggle(d)}>
                  <span>{Number(d.slice(8))}</span>
                  {on && <small>{n}</small>}
                </button>
              );
            })}
          </div>
          <div className="ms-cal-legend" aria-hidden="true">
            <span><i className="on" /> مختار (الرقم = عدد الجلسات)</span>
            <span><i className="soon" /> قبل مهلة الحجز</span>
            <span><i className="hol" /> إجازة رسمية</span>
          </div>
        </div>
      </section>

      <section className="tk-panel">
        <h4 className="tk-panel-title">أوقات كل تاريخ</h4>
        {!keys.length ? (
          <div className="tk-empty"><b>لم تختر أي تاريخ بعد</b><p>اضغط على التواريخ في التقويم أعلاه — لن تظهر مواعيد للحجز حتى تختار تواريخ وتحفظها.</p></div>
        ) : (
          <div className="cd-week">
            {keys.map(d => {
              const ranges = dates[d];
              const hol = closedSet.has(d);
              const soon = d < firstBookable;
              return (
                <div className={`cd-dayrow ms-daterow${ranges.length && !hol ? ' on' : ''}`} key={d}>
                  <div className="ms-datecell">
                    <b>{dayMid(d)}</b>
                    {hol && <small className="bad">إجازة رسمية — مغلق</small>}
                    {!hol && soon && <small className="warn">قبل مهلة الحجز — لا يظهر للحجز</small>}
                  </div>
                  <div className="cd-ranges">
                    {!ranges.length && <span className="cd-none">أضف فترة</span>}
                    {ranges.map((r, i) => (
                      <span className="cd-range" key={i}>
                        <input type="time" step={900} value={r.from} aria-label={`${dayMid(d)}: من`} onChange={(e) => setRanges(d, ranges.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)))} />
                        <span aria-hidden="true">–</span>
                        <input type="time" step={900} value={r.to} aria-label={`${dayMid(d)}: إلى`} onChange={(e) => setRanges(d, ranges.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))} />
                        <button type="button" className="tk-ibtn" aria-label={`حذف الفترة ${i + 1} من ${dayMid(d)}`} onClick={() => setRanges(d, ranges.filter((_, j) => j !== i))}>×</button>
                      </span>
                    ))}
                    {ranges.length < 4 && <button type="button" className="tk-add" onClick={() => setRanges(d, [...ranges, ranges.length ? { from: ranges[ranges.length - 1].to, to: '' } : { ...DEFAULT_RANGES[0] }])}>＋ فترة</button>}
                  </div>
                  <span className="cd-n ms-daterow-end">
                    {hol ? '' : arSlots(countOf(ranges, len, gap))}
                    <button type="button" className="tk-ibtn" aria-label={`إزالة ${dayMid(d)}`} title="إزالة التاريخ" onClick={() => remove(d)}>🗑</button>
                  </span>
                </div>
              );
            })}
          </div>
        )}
        {keys.length > 0 && (
          <div className="cd-week-foot">
            {keys.length > 1
              ? <button type="button" className="tk-btn sm" disabled={!dates[keys[0]].length} onClick={() => setDates(v => Object.fromEntries(keys.map(d => [d, v[keys[0]].map(r => ({ ...r }))])))}>نسخ أوقات {dayMid(keys[0])} إلى كل التواريخ</button>
              : <span />}
            <span className="cd-total">{arDates(keys.length)} — <b>{arSlots(total)}</b></span>
          </div>
        )}
      </section>

      <section className="tk-panel">
        <h4 className="tk-panel-title">إعدادات الحجز</h4>
        <div className="cd-settings">
          <div className="tk-field">
            <span className="tk-lbl">مدة الجلسة</span>
            <p className="tk-hint" style={{ margin: 0 }}><b>نصف ساعة</b> — وبين كل جلستين نصف ساعة</p>
          </div>
          <div className="tk-field">
            <label className="tk-lbl" htmlFor="ms-lead">أقرب موعد يمكن حجزه بعد</label>
            <span className="tk-affix" style={{ '--sfx': '44px' }}>
              <input id="ms-lead" className="tk-in num" type="number" min={1} max={30} value={leadDays} onChange={(e) => setLeadDays(e.target.value === '' ? '' : Number(e.target.value))} />
              <span className="sfx">أيام</span>
            </span>
            <p className="tk-hint">يُرد على الطلب خلال 3 أيام — يُفضّل ألا تقل عن 3. التواريخ الأقرب من ذلك لا تظهر للحجز.</p>
          </div>
        </div>
      </section>

      <div className="cd-savebar">
        <span>{dirty ? 'تعديلات غير محفوظة' : result ? (result.nextFree ? `متاح الآن ${arSlots(result.freeSlots)} — أقربها ${dayMid(result.nextFree.date)} ${timeAr(result.nextFree.start)}` : 'لا توجد مواعيد متاحة للحجز بهذه التواريخ') : ''}</span>
        <button type="button" className="tk-btn primary" onClick={save} disabled={busy || !dirty}>{busy ? 'جارٍ الحفظ…' : 'حفظ أوقات الإتاحة'}</button>
      </div>
    </div>
  );
};

export default SessionDatesEditor;

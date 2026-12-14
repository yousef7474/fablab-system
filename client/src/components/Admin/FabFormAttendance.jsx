import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'react-toastify';
import * as XLSX from 'xlsx';
import api from '../../config/api';

// Admin "نماذج فاب لاب" → «التحضير»: the staff tick who actually came to
// the event, per event day. Any admin ticks; the manager sets the days
// (the day of the event time by default). Lives inside FabFormsTab (.ffa).

const I = ({ d, children }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d ? <path d={d} /> : children}</svg>
);
const Portal = ({ children }) => createPortal(children, document.querySelector('.admin-layout.fx') || document.body);
const errMsg = (err, isRTL, fallback) => {
  const d = err?.response?.data;
  return (isRTL ? d?.messageAr : d?.message) || d?.messageAr || fallback;
};

const RIYADH = 3 * 3600e3;
const todayDay = () => new Date(Date.now() + RIYADH).toISOString().slice(0, 10);
const asDate = (day) => new Date(`${day}T00:00:00Z`);
const addDays = (day, n) => new Date(asDate(day).getTime() + n * 864e5).toISOString().slice(0, 10);
const dayLabel = (day, isRTL, opts = { weekday: 'long', day: 'numeric', month: 'long' }) => new Intl.DateTimeFormat(
  isRTL ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { ...opts, timeZone: 'UTC' }
).format(asDate(day));
const timeOf = (at, isRTL) => (at ? new Date(at).toLocaleTimeString(isRTL ? 'ar-SA-u-nu-latn' : 'en-GB', {
  timeZone: 'Asia/Riyadh', hour: 'numeric', minute: '2-digit'
}) : '');

// Search: Arabic letters / digits folded, phone matched on its digits.
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const fold = (s) => String(s || '').toLowerCase()
  .replace(/[٠-٩]/g, ch => String(AR_DIGITS.indexOf(ch)))
  .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/[ً-ْ]/g, '').trim();
const digits = (s) => fold(s).replace(/\D/g, '');

const RSVP = { yes: ['سيحضر', 'Coming', 'yes'], no: ['اعتذر', 'Not coming', 'no'] };
const PAY = { verified: ['مدفوع', 'Paid'], free: ['مجاني', 'Free'], pending: ['قيد المراجعة', 'Pending'], rejected: ['مرفوض', 'Rejected'] };

// ─────────────── The manager's day list ───────────────
const DaysEditor = ({ isRTL, formId, days, fromEvent, onClose, onSaved }) => {
  const [list, setList] = useState(days);
  const [one, setOne] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [saving, setSaving] = useState(false);

  const add = (more) => setList(l => [...new Set([...l, ...more])].sort());
  const addRange = () => {
    if (!from || !to) return;
    const [a, b] = from <= to ? [from, to] : [to, from];
    const out = [];
    for (let d = a; d <= b && out.length <= 60; d = addDays(d, 1)) out.push(d);
    if (out.length > 60) { toast.error(isRTL ? 'الحد الأقصى 60 يومًا' : 'At most 60 days'); return; }
    add(out); setFrom(''); setTo('');
  };
  const save = async (force = false) => {
    setSaving(true);
    try {
      const { data } = await api.put(`/fablab-forms/${formId}/attendance/days`, { days: list, force });
      toast.success(data.removed
        ? (isRTL ? `حُفظت الأيام وحُذف ${data.removed} تحضيرًا` : `Days saved, ${data.removed} marks removed`)
        : (isRTL ? 'حُفظت أيام التحضير' : 'Attendance days saved'));
      onSaved(data);
    } catch (err) {
      if (err.response?.data?.code === 'HAS_CHECKINS' && !force) {
        const n = err.response.data.count;
        if (window.confirm(isRTL
          ? `في الأيام التي أزلتها ${n} تحضيرًا مسجّلًا، وستُحذف نهائيًا. متابعة؟`
          : `The days you removed have ${n} attendance marks; they will be deleted for good. Continue?`)) {
          setSaving(false);
          save(true);
          return;
        }
      } else toast.error(errMsg(err, isRTL, isRTL ? 'تعذّر الحفظ' : 'Could not save'));
    }
    setSaving(false);
  };

  return (
    <Portal>
      <motion.div className="ffa-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <motion.div className="ffa-modal ffa-detail ffa-days-modal" dir={isRTL ? 'rtl' : 'ltr'} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }}>
          <div className="ffa-modal-head">
            <div className="ffa-modal-title">
              <span className="ffa-kicker">{isRTL ? 'التحضير' : 'Attendance'}</span>
              <h3>{isRTL ? 'أيام الفعالية' : 'Event days'}</h3>
            </div>
            <button type="button" className="ffa-x" onClick={onClose} aria-label={isRTL ? 'إغلاق' : 'Close'}><I d="M18 6 6 18M6 6l12 12" /></button>
          </div>
          <div className="ffa-modal-body">
            <p className="ffa-note">{isRTL
              ? 'الأيام التي يُحضَّر فيها المسجّلون. إن لم تحدّد أيامًا يُستخدم يوم «موعد الفعالية» من إعدادات النموذج.'
              : 'The days attendance is taken. With none set, the day of the form\'s event time is used.'}</p>
            {list.length ? (
              <ul className="ffa-days-list">
                {list.map(d => (
                  <li key={d}>
                    <span>{dayLabel(d, isRTL)}</span><small dir="ltr">{d}</small>
                    {fromEvent && list.length === 1 && d === days[0] && <em>{isRTL ? 'من موعد الفعالية' : 'from the event time'}</em>}
                    <button type="button" className="ffa-icon-btn danger" onClick={() => setList(l => l.filter(x => x !== d))} title={isRTL ? 'إزالة اليوم' : 'Remove'}><I d="M18 6 6 18M6 6l12 12" /></button>
                  </li>
                ))}
              </ul>
            ) : <div className="ffa-empty small">{isRTL ? 'لا توجد أيام بعد' : 'No days yet'}</div>}
            <div className="ffa-days-add">
              <label><span>{isRTL ? 'إضافة يوم' : 'Add a day'}</span>
                <span className="ffa-days-row">
                  <input type="date" value={one} onChange={(e) => setOne(e.target.value)} />
                  <button type="button" className="ffa-btn" disabled={!one} onClick={() => { add([one]); setOne(''); }}>＋ {isRTL ? 'إضافة' : 'Add'}</button>
                </span>
              </label>
              <label><span>{isRTL ? 'أو فترة متتالية' : 'Or a run of days'}</span>
                <span className="ffa-days-row">
                  <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label={isRTL ? 'من' : 'From'} />
                  <span className="ffa-days-to">{isRTL ? 'إلى' : 'to'}</span>
                  <input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label={isRTL ? 'إلى' : 'To'} />
                  <button type="button" className="ffa-btn" disabled={!from || !to} onClick={addRange}>＋ {isRTL ? 'إضافة الفترة' : 'Add'}</button>
                </span>
              </label>
            </div>
          </div>
          <div className="ffa-modal-foot">
            <span className="ffa-grow" />
            <button type="button" className="ffa-btn ghost" onClick={onClose}>{isRTL ? 'إلغاء' : 'Cancel'}</button>
            <button type="button" className="ffa-btn primary" onClick={() => save(false)} disabled={saving}>{saving ? '…' : (isRTL ? 'حفظ الأيام' : 'Save days')}</button>
          </div>
        </motion.div>
      </motion.div>
    </Portal>
  );
};

// ─────────────── The attendance sheet ───────────────
const FabFormAttendance = ({ isRTL, formId, manager, onBack }) => {
  const [data, setData] = useState(null);
  const [day, setDay] = useState(null);
  const [q, setQ] = useState('');
  const [show, setShow] = useState('all'); // all | present | absent
  const [busy, setBusy] = useState(() => new Set());
  const [editDays, setEditDays] = useState(false);
  const inFlight = useRef(0);
  const searchRef = useRef(null);

  const load = useCallback(async (quiet = false) => {
    try {
      const { data: d } = await api.get(`/fablab-forms/${formId}/attendance`);
      // A tick sent while this was loading wins over the older copy.
      if (quiet && inFlight.current) return;
      setData(d);
      setDay(cur => {
        const days = d.form.days || [];
        if (cur && days.includes(cur)) return cur;
        const today = todayDay();
        return days.find(x => x === today) || days.find(x => x > today) || days[days.length - 1] || null;
      });
    } catch (err) {
      if (!quiet) { toast.error(errMsg(err, isRTL, isRTL ? 'تعذّر تحميل التحضير' : 'Could not load attendance')); setData(x => x || { form: null, people: [] }); }
    }
  }, [formId, isRTL]);
  useEffect(() => { load(); }, [load]);
  // Several staff may take attendance at once: refresh every 20 s.
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible' && !inFlight.current) load(true); }, 20000);
    return () => clearInterval(t);
  }, [load]);

  const form = data?.form;
  const days = useMemo(() => form?.days || [], [form]);
  const people = useMemo(() => data?.people || [], [data]);
  const showRsvp = people.some(p => p.rsvp);
  const showPay = !!form?.hasPayment;

  const isIn = (p, d = day) => !!p.marks?.[d];
  const counts = useMemo(() => Object.fromEntries(days.map(d => [d, people.filter(p => p.marks?.[d]).length])), [days, people]);
  const present = day ? counts[day] || 0 : 0;

  const matches = useMemo(() => {
    const needle = fold(q);
    const num = digits(q);
    if (!needle) return people;
    return people.filter(p => fold(p.name).includes(needle) || fold(p.reference).includes(needle) || fold(p.email).includes(needle)
      || (num.length >= 3 && digits(p.phone).includes(num)));
  }, [people, q]);
  const rows = useMemo(() => (show === 'all' ? matches : matches.filter(p => (show === 'present') === isIn(p))), [matches, show, day]); // eslint-disable-line react-hooks/exhaustive-deps

  const mark = async (list, on) => {
    if (!day || !list.length) return;
    const ids = list.map(p => p.responseId);
    const before = Object.fromEntries(list.map(p => [p.responseId, p.marks?.[day] || null]));
    const patch = (fn) => setData(d => ({ ...d, people: d.people.map(p => (ids.includes(p.responseId) ? { ...p, marks: fn(p) } : p)) }));
    // Show it straight away; the server's answer (time, who) replaces it.
    patch(p => {
      const m = { ...(p.marks || {}) };
      if (on) m[day] = m[day] || { at: new Date().toISOString(), by: null, pending: true }; else delete m[day];
      return m;
    });
    setBusy(s => new Set([...s, ...ids]));
    inFlight.current += 1;
    try {
      const { data: r } = await api.put(`/fablab-forms/${formId}/attendance`, { day, responseIds: ids, present: on });
      patch(p => {
        const m = { ...(p.marks || {}) };
        if (r.marks[p.responseId]) m[day] = r.marks[p.responseId]; else delete m[day];
        return m;
      });
      return true;
    } catch (err) {
      patch(p => {
        const m = { ...(p.marks || {}) };
        if (before[p.responseId]) m[day] = before[p.responseId]; else delete m[day];
        return m;
      });
      toast.error(errMsg(err, isRTL, isRTL ? 'تعذّر حفظ التحضير' : 'Could not save'));
      return false;
    } finally {
      inFlight.current -= 1;
      setBusy(s => { const x = new Set(s); ids.forEach(id => x.delete(id)); return x; });
    }
  };

  // Enter in the search box: one match → mark them present (at the door).
  const quickMark = async (e) => {
    e.preventDefault();
    if (!q.trim() || !day) return;
    if (matches.length !== 1) {
      toast.info(matches.length ? (isRTL ? `${matches.length} نتائج — اختر من القائمة` : `${matches.length} matches — pick from the list`)
        : (isRTL ? 'لا يوجد مسجّل مطابق' : 'Nobody matches'));
      return;
    }
    const p = matches[0];
    if (isIn(p)) { toast.info(isRTL ? `${p.name || p.reference} محضَّر مسبقًا` : `${p.name || p.reference} is already marked`); setQ(''); return; }
    if (await mark([p], true)) {
      toast.success(isRTL ? `تم تحضير ${p.name || p.reference}` : `${p.name || p.reference} marked present`);
      setQ('');
      searchRef.current?.focus();
    }
  };

  const markShown = () => {
    const absent = rows.filter(p => !isIn(p));
    if (!absent.length) return;
    if (absent.length > 1 && !window.confirm(isRTL
      ? `تحضير ${absent.length} مسجّلًا ظاهرين في القائمة ليوم ${dayLabel(day, isRTL)}؟`
      : `Mark ${absent.length} listed people present for ${dayLabel(day, isRTL)}?`)) return;
    mark(absent, true).then(ok => ok && toast.success(isRTL ? `تم تحضير ${absent.length}` : `${absent.length} marked present`));
  };

  const exportXlsx = () => {
    const head = [isRTL ? 'م' : '#', isRTL ? 'الاسم' : 'Name', isRTL ? 'الجوال' : 'Phone', isRTL ? 'البريد الإلكتروني' : 'Email', isRTL ? 'رقم التسجيل' : 'Reference',
      ...(showRsvp ? [isRTL ? 'تأكيد الحضور (التذكير)' : 'RSVP'] : []), ...(showPay ? [isRTL ? 'الدفع' : 'Payment'] : []),
      ...days.map(d => dayLabel(d, isRTL, { weekday: 'short', day: 'numeric', month: 'short' })), isRTL ? 'أيام الحضور' : 'Days attended'];
    const body = people.map(p => [
      p.n, p.name || '', p.phone || '', p.email || '', p.reference,
      ...(showRsvp ? [p.rsvp ? RSVP[p.rsvp][isRTL ? 0 : 1] : (isRTL ? 'لم يرد' : '—')] : []),
      ...(showPay ? [p.payment ? (PAY[p.payment]?.[isRTL ? 0 : 1] || p.payment) : (isRTL ? 'لم يدفع' : 'Not paid')] : []),
      ...days.map(d => (p.marks?.[d] ? (isRTL ? `✓ حضر ${timeOf(p.marks[d].at, isRTL)}` : `✓ ${timeOf(p.marks[d].at, isRTL)}`) : (isRTL ? 'لم يحضر' : '—'))),
      days.filter(d => p.marks?.[d]).length
    ]);
    const ws = XLSX.utils.aoa_to_sheet([head, ...body]);
    ws['!cols'] = head.map((h, i) => ({ wch: Math.min(40, Math.max(8, String(h).length + 2, ...body.map(r => String(r[i] ?? '').length + 2))) }));
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: body.length, c: head.length - 1 } }) };
    const sum = [[isRTL ? 'اليوم' : 'Day', isRTL ? 'حضروا' : 'Present', isRTL ? 'لم يحضروا' : 'Absent', isRTL ? 'النسبة' : 'Rate'],
      ...days.map(d => [dayLabel(d, isRTL), counts[d] || 0, people.length - (counts[d] || 0), people.length ? `${Math.round(((counts[d] || 0) / people.length) * 100)}%` : '—']),
      [], [isRTL ? 'عدد المسجّلين' : 'Registered', people.length]];
    const ss = XLSX.utils.aoa_to_sheet(sum);
    ss['!cols'] = [{ wch: 28 }, { wch: 10 }, { wch: 12 }, { wch: 10 }];
    const wb = XLSX.utils.book_new();
    wb.Workbook = { Views: [{ RTL: isRTL }] };
    XLSX.utils.book_append_sheet(wb, ws, isRTL ? 'التحضير' : 'Attendance');
    XLSX.utils.book_append_sheet(wb, ss, isRTL ? 'الملخص' : 'Summary');
    XLSX.writeFile(wb, `${form.slug}-attendance-${todayDay()}.xlsx`);
  };

  const today = todayDay();
  const rate = people.length ? Math.round((present / people.length) * 100) : 0;

  return (
    <motion.div className="ffa-resp ffa-att" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <div className="ffa-resp-head">
        <button type="button" className="ffa-btn ghost" onClick={onBack}>
          <I d={isRTL ? 'm9 18 6-6-6-6' : 'm15 18-6-6 6-6'} />{isRTL ? 'كل النماذج' : 'All forms'}
        </button>
        <div className="ffa-resp-title">
          <h3>{isRTL ? 'التحضير' : 'Attendance'} · {form?.title || '…'}</h3>
          <span>{data ? `${people.length} ${isRTL ? 'مسجّلًا' : 'registered'}${days.length ? ` · ${days.length} ${isRTL ? (days.length === 1 ? 'يوم' : 'أيام') : (days.length === 1 ? 'day' : 'days')}` : ''}` : ''}</span>
        </div>
        <div className="ffa-resp-tools">
          {manager && form && (
            <button type="button" className="ffa-btn" onClick={() => setEditDays(true)}>
              <I><rect x="3" y="4" width="18" height="18" rx="2.5" /><path d="M16 2v4M8 2v4M3 10h18" /></I>{isRTL ? 'أيام الفعالية' : 'Event days'}
            </button>
          )}
          <button type="button" className="ffa-btn excel" onClick={exportXlsx} disabled={!people.length || !days.length}>
            <I><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M9 13l6 6M15 13l-6 6" /></I>
            {isRTL ? 'تصدير Excel' : 'Export Excel'}
          </button>
        </div>
      </div>

      {!data ? <div className="ffa-loading">{isRTL ? 'جارٍ التحميل…' : 'Loading…'}</div>
        : !form ? null
        : !days.length ? (
          <div className="ffa-empty">
            <span>🗓</span>
            <b>{isRTL ? 'لم تُحدَّد أيام الفعالية بعد' : 'No event days yet'}</b>
            {manager
              ? (isRTL ? 'حدّد اليوم أو الأيام التي سيُحضَّر فيها المسجّلون، أو اضبط «موعد الفعالية» في إعدادات النموذج.' : 'Set the day(s) attendance is taken, or set the event time in the form settings.')
              : (isRTL ? 'يحدّد المدير أيام الفعالية أولًا، ثم يبدأ التحضير هنا.' : 'A manager sets the event days first.')}
            {manager && <button type="button" className="ffa-btn primary" onClick={() => setEditDays(true)}>＋ {isRTL ? 'تحديد أيام الفعالية' : 'Set the event days'}</button>}
          </div>
        ) : (
          <>
            <div className="ffa-att-days" role="tablist" aria-label={isRTL ? 'أيام الفعالية' : 'Event days'}>
              {days.map(d => (
                <button key={d} type="button" role="tab" aria-selected={day === d} className={`ffa-att-day${day === d ? ' on' : ''}${d === today ? ' today' : ''}`} onClick={() => setDay(d)}>
                  <span className="wd">{dayLabel(d, isRTL, { weekday: 'long' })}{d === today && <em>{isRTL ? 'اليوم' : 'Today'}</em>}</span>
                  <b>{dayLabel(d, isRTL, { day: 'numeric', month: 'long' })}</b>
                  <small><span className="n">{counts[d] || 0}</span> / {people.length} {isRTL ? 'حضروا' : 'present'}</small>
                  <i style={{ '--p': `${people.length ? ((counts[d] || 0) / people.length) * 100 : 0}%` }} />
                </button>
              ))}
            </div>

            <div className="ffa-kpis four">
              <div className="ffa-kpi navy"><b>{people.length}</b><span>{isRTL ? 'المسجّلون' : 'Registered'}</span></div>
              <div className="ffa-kpi green"><b>{present}</b><span>{isRTL ? 'حضروا هذا اليوم' : 'Present this day'}</span></div>
              <div className="ffa-kpi"><b>{people.length - present}</b><span>{isRTL ? 'لم يحضروا بعد' : 'Not marked'}</span></div>
              <div className="ffa-kpi amber"><b>{rate}%</b><span>{isRTL ? 'نسبة الحضور' : 'Attendance rate'}</span></div>
            </div>

            <div className="ffa-att-bar">
              <form className="ffa-search ffa-att-search" onSubmit={quickMark}>
                <I><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></I>
                <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off"
                  placeholder={isRTL ? 'ابحث بالاسم أو الجوال أو رقم التسجيل — Enter للتحضير' : 'Name, phone or reference — Enter marks present'} />
                {q && <button type="button" className="ffa-att-clear" onClick={() => { setQ(''); searchRef.current?.focus(); }} aria-label={isRTL ? 'مسح' : 'Clear'}><I d="M18 6 6 18M6 6l12 12" /></button>}
              </form>
              <div className="ffa-filter" role="tablist">
                {[['all', isRTL ? 'الكل' : 'All', matches.length], ['present', isRTL ? 'حضروا' : 'Present', matches.filter(p => isIn(p)).length], ['absent', isRTL ? 'لم يحضروا' : 'Not marked', matches.filter(p => !isIn(p)).length]].map(([k, label, n]) => (
                  <button key={k} type="button" role="tab" aria-selected={show === k} className={show === k ? 'on' : ''} onClick={() => setShow(k)}>{label}<i>{n}</i></button>
                ))}
              </div>
              <span className="ffa-grow" />
              {rows.some(p => !isIn(p)) && (
                <button type="button" className="ffa-btn" onClick={markShown}>
                  <I d="M20 6 9 17l-5-5" />{isRTL ? `تحضير الظاهرين (${rows.filter(p => !isIn(p)).length})` : `Mark listed (${rows.filter(p => !isIn(p)).length})`}
                </button>
              )}
            </div>

            {!people.length ? (
              <div className="ffa-empty"><span>📭</span><b>{isRTL ? 'لا يوجد مسجّلون بعد' : 'Nobody registered yet'}</b></div>
            ) : !rows.length ? (
              <div className="ffa-empty small">{q ? (isRTL ? 'لا نتائج مطابقة' : 'No matches') : show === 'present' ? (isRTL ? 'لم يُحضَّر أحد في هذا اليوم بعد' : 'Nobody marked yet') : (isRTL ? 'حضر الجميع 🎉' : 'Everyone is here 🎉')}</div>
            ) : (
              <ul className="ffa-att-list">
                {rows.map(p => {
                  const m = p.marks?.[day];
                  const on = !!m;
                  return (
                    <li key={p.responseId} className={on ? 'in' : ''}>
                      <button type="button" className={`ffa-att-tick${on ? ' on' : ''}`} onClick={() => mark([p], !on)} disabled={busy.has(p.responseId)}
                        aria-pressed={on} aria-label={on ? (isRTL ? `إلغاء تحضير ${p.name || p.reference}` : `Unmark ${p.name || p.reference}`) : (isRTL ? `تحضير ${p.name || p.reference}` : `Mark ${p.name || p.reference} present`)}>
                        <I d="M20 6 9 17l-5-5" />
                      </button>
                      <div className="ffa-att-who">
                        <b>{p.name || (isRTL ? 'بدون اسم' : 'No name')}</b>
                        <span>
                          {p.phone && <span dir="ltr">{p.phone}</span>}
                          <span className="ffa-ref" dir="ltr">{p.reference}</span>
                          {showRsvp && p.rsvp && <span className={`ffa-paychip ${p.rsvp === 'yes' ? 'verified' : 'rejected'}`}>{RSVP[p.rsvp][isRTL ? 0 : 1]}</span>}
                          {showPay && <span className={`ffa-paychip ${p.payment || 'none'}`}>{p.payment ? (PAY[p.payment]?.[isRTL ? 0 : 1] || p.payment) : (isRTL ? 'لم يدفع' : 'Not paid')}</span>}
                        </span>
                      </div>
                      {days.length > 1 && (
                        <span className="ffa-att-dots" title={days.map(d => `${dayLabel(d, isRTL, { weekday: 'short', day: 'numeric', month: 'short' })}: ${p.marks?.[d] ? '✓' : '—'}`).join('\n')}>
                          {days.map(d => <i key={d} className={`${p.marks?.[d] ? 'on' : ''}${d === day ? ' cur' : ''}`} />)}
                        </span>
                      )}
                      <span className="ffa-att-when">
                        {on ? (
                          <>{isRTL ? 'حضر' : 'In'} {m.pending ? '…' : timeOf(m.at, isRTL)}{m.by && <small>{m.by}</small>}</>
                        ) : <span className="ffa-dash">{isRTL ? 'لم يُحضَّر' : 'Not marked'}</span>}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}

      <AnimatePresence>
        {editDays && form && (
          <DaysEditor isRTL={isRTL} formId={formId} days={days} fromEvent={!(form.attendanceDays || []).length}
            onClose={() => setEditDays(false)} onSaved={() => { setEditDays(false); load(); }} />
        )}
      </AnimatePresence>
    </motion.div>
  );
};

export default FabFormAttendance;

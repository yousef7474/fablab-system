import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import employeeApi from '../../config/employeeApi';
import './SectionClosures.css';

// «فترات تعطيل القسم» — the section's employees close it for a period
// (maintenance, an event…). The registration calendar blocks those days
// and the server refuses bookings in them. Shown in «طلبات التسجيل».
// Server: /api/sections/mine (controllers/sectionAvailabilityController.js).

const riyadhToday = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
const dmy = (d) => String(d || '').slice(0, 10).split('-').reverse().join('/');
const days = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5) + 1;
const STATE = { current: ['مغلق الآن', 'now'], upcoming: ['قادم', 'soon'], ended: ['انتهى', 'done'], cancelled: ['أُلغي', 'done'] };
const errOf = (e, fb) => e?.response?.data?.messageAr || e?.response?.data?.message || fb;

const SectionClosures = () => {
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(null); // { id?, section, startDate, endDate, reason }
  const [busy, setBusy] = useState(false);
  const [showPast, setShowPast] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data: d } = await employeeApi.get('/sections/mine');
      setData(d);
    } catch { setData({ sections: [], items: [] }); }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!data || !data.sections.length) return null;
  const active = data.items.filter(i => ['current', 'upcoming'].includes(i.state)).sort((a, b) => a.startDate.localeCompare(b.startDate));
  const past = data.items.filter(i => !['current', 'upcoming'].includes(i.state));
  const now = active.filter(i => i.state === 'current');

  const startNew = () => {
    const t = riyadhToday();
    setForm({ section: data.sections[0].value, startDate: t, endDate: t, reason: '' });
    setOpen(true);
  };
  const edit = (i) => { setForm({ id: i.id, section: i.section, startDate: i.startDate, endDate: i.endDate, reason: i.reason }); setOpen(true); };

  const save = async () => {
    setBusy(true);
    try {
      const body = { startDate: form.startDate, endDate: form.endDate, reason: form.reason };
      const { data: saved } = form.id
        ? await employeeApi.put(`/sections/mine/${form.id}`, body)
        : await employeeApi.post('/sections/mine', { ...body, section: form.section });
      toast.success(form.id ? 'حُفظ التعديل' : 'عُطّل القسم في هذه الفترة — أُغلقت أيامها في التسجيل');
      if (saved.bookings?.length) toast.info(`يوجد ${saved.bookings.length} حجز في هذه الفترة — تواصل مع أصحابها`, { autoClose: 8000 });
      setForm(null);
      load();
    } catch (e) {
      toast.error(errOf(e, 'تعذّر الحفظ'));
    } finally { setBusy(false); }
  };
  const end = async (i) => {
    if (!window.confirm(i.state === 'current' ? `إعادة فتح ${i.sectionAr} الآن وإنهاء التعطيل؟` : `إلغاء التعطيل القادم لـ${i.sectionAr}؟`)) return;
    try {
      await employeeApi.patch(`/sections/mine/${i.id}/end`);
      toast.success(i.state === 'current' ? 'أُعيد فتح القسم' : 'أُلغي التعطيل');
      load();
    } catch (e) { toast.error(errOf(e, 'تعذّر الإلغاء')); }
  };

  const today = riyadhToday();
  return (
    <section className={`scl${now.length ? ' is-closed' : ''}`} dir="rtl">
      <button type="button" className="scl-head" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        <span className="scl-ic" aria-hidden="true">{now.length ? '⛔' : '🗓'}</span>
        <span className="scl-title">
          <b>فترات تعطيل القسم</b>
          <small>
            {now.length ? `${now.map(i => i.sectionAr).join('، ')} مغلق الآن حتى ${dmy(now[0].endDate)}`
              : active.length ? `${active.length} فترة قادمة — أقربها ${dmy(active[0].startDate)}`
                : 'أغلق قسمك لفترة (صيانة، فعالية…) فتُقفل أيامها في تسجيل المستفيدين'}
          </small>
        </span>
        {active.length > 0 && <span className="scl-count">{active.length}</span>}
        <span className="scl-chev" aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>

      {open && (
        <div className="scl-body">
          {!form && <button type="button" className="scl-btn primary" onClick={startNew}>＋ إضافة فترة تعطيل</button>}

          {form && (
            <div className="scl-form">
              <div className="scl-grid">
                <label>
                  <span>القسم</span>
                  <select value={form.section} disabled={!!form.id} onChange={(e) => setForm({ ...form, section: e.target.value })}>
                    {data.sections.map(x => <option key={x.value} value={x.value}>{x.ar}</option>)}
                  </select>
                </label>
                <label>
                  <span>من</span>
                  <input type="date" value={form.startDate} min={form.id ? undefined : today} onChange={(e) => setForm({ ...form, startDate: e.target.value, endDate: form.endDate < e.target.value ? e.target.value : form.endDate })} />
                </label>
                <label>
                  <span>إلى</span>
                  <input type="date" value={form.endDate} min={form.startDate || today} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
                </label>
              </div>
              <label className="scl-wide">
                <span>السبب <small>(يظهر للمستفيد في التسجيل)</small></span>
                <input type="text" value={form.reason} maxLength={500} placeholder="مثال: صيانة أجهزة القسم" onChange={(e) => setForm({ ...form, reason: e.target.value })} />
              </label>
              {form.startDate && form.endDate && form.endDate >= form.startDate && (
                <p className="scl-note">سيُغلق التسجيل في {days(form.startDate, form.endDate)} {days(form.startDate, form.endDate) === 1 ? 'يوم' : 'أيام'} ({dmy(form.startDate)} → {dmy(form.endDate)}).</p>
              )}
              <div className="scl-actions">
                <button type="button" className="scl-btn" onClick={() => setForm(null)} disabled={busy}>إلغاء</button>
                <button type="button" className="scl-btn primary" onClick={save} disabled={busy || form.reason.trim().length < 3 || !form.startDate || !form.endDate}>
                  {busy ? 'جارٍ الحفظ…' : form.id ? 'حفظ التعديل' : 'تعطيل القسم'}
                </button>
              </div>
            </div>
          )}

          {active.length === 0 && !form && <p className="scl-empty">لا توجد فترات تعطيل قادمة — أقسامك متاحة للتسجيل.</p>}
          <ul className="scl-list">
            {active.map(i => (
              <li key={i.id} className={`st-${i.state}`}>
                <div className="scl-row">
                  <span className={`scl-st ${STATE[i.state][1]}`}>{STATE[i.state][0]}</span>
                  <b>{i.sectionAr}</b>
                  <span className="scl-dates">{dmy(i.startDate)} → {dmy(i.endDate)} · {days(i.startDate, i.endDate)} {days(i.startDate, i.endDate) === 1 ? 'يوم' : 'أيام'}</span>
                </div>
                <p className="scl-reason">{i.reason}</p>
                <small className="scl-by">{i.createdBy ? `بواسطة ${i.createdBy}` : ''}</small>
                {i.bookings?.length > 0 && (
                  <details className="scl-bookings">
                    <summary>⚠️ {i.bookings.length} حجز في هذه الفترة — تواصل مع أصحابها لتغيير الموعد</summary>
                    <ul>{i.bookings.map(bk => <li key={bk.id}><span dir="ltr">{bk.id}</span> · {bk.name} · {dmy(bk.date)}{bk.time ? ` ${String(bk.time).slice(0, 5)}` : ''}{bk.phone ? <> · <a href={`tel:${bk.phone}`} dir="ltr">{bk.phone}</a></> : null}</li>)}</ul>
                  </details>
                )}
                <div className="scl-actions">
                  <button type="button" className="scl-btn sm" onClick={() => edit(i)}>تعديل</button>
                  <button type="button" className="scl-btn sm danger" onClick={() => end(i)}>{i.state === 'current' ? 'إعادة فتح القسم' : 'إلغاء التعطيل'}</button>
                </div>
              </li>
            ))}
          </ul>

          {past.length > 0 && (
            <button type="button" className="scl-link" onClick={() => setShowPast(s => !s)}>{showPast ? 'إخفاء' : 'عرض'} الفترات السابقة ({past.length})</button>
          )}
          {showPast && (
            <ul className="scl-list past">
              {past.map(i => (
                <li key={i.id}>
                  <div className="scl-row">
                    <span className={`scl-st ${STATE[i.state][1]}`}>{STATE[i.state][0]}</span>
                    <b>{i.sectionAr}</b>
                    <span className="scl-dates">{dmy(i.startDate)} → {dmy(i.endDate)}</span>
                  </div>
                  <p className="scl-reason">{i.reason}</p>
                  <small className="scl-by">{[i.createdBy && `بواسطة ${i.createdBy}`, i.reactivatedBy && `ألغاه ${i.reactivatedBy}`].filter(Boolean).join(' · ')}</small>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
};

export default SectionClosures;

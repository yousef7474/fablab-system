import React, { useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { AutoArea } from '../TrainingKits/KitParts';
import { Avatar } from './ConsultationBooking';
import { errMsg, dayMid, timeAr, durText } from './consultShared';

const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const WORK = [0, 1, 2, 3, 4];
const LENGTHS = [30, 45, 60, 90, 120];
const HORIZONS = [14, 30, 45, 60, 90];
const toMin = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); return m ? +m[1] * 60 + +m[2] : null; };
// Slots of `len` minutes in a range, `gap` minutes apart.
const slotsIn = (r, len, gap = 0) => { const a = toMin(r.from); const b = toMin(r.to); return a != null && b != null && b - a >= len ? Math.floor((b - a + gap) / (len + gap)) : 0; };
const cloneDays = (days) => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, (days?.[d] || []).map(r => ({ ...r }))]));
const arSlots = (n) => (n === 1 ? 'موعد واحد' : n === 2 ? 'موعدان' : n >= 3 && n <= 10 ? `${n} مواعيد` : `${n} موعدًا`);

// Center-crops to a square and scales to 640px — the photo is shown round.
const squareJpeg = (file) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    const s = Math.min(img.width, img.height); const out = Math.min(640, s);
    const cv = document.createElement('canvas'); cv.width = out; cv.height = out;
    cv.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, out, out);
    URL.revokeObjectURL(url);
    cv.toBlob(b => (b ? resolve(b) : reject(new Error('no image'))), 'image/jpeg', 0.88);
  };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
  img.src = url;
});

// The texts of the consultations' schedule (`labels` replaces any of them —
// «جلسات مع المدير» uses its own).
const CONSULT_LABELS = {
  daysTitle: 'أيام وساعات الاستشارات',
  daysHint: (len) => `حدد الأيام والأوقات التي تستقبل فيها الاستشارات — تُقسَّم إلى مواعيد مدة كل منها ${durText(len)}، ويحجز المستفيد ما لم يُحجز منها.`,
  none: 'لا استشارات',
  offTitle: 'أيام لا تستقبل فيها استشارات',
  offHint: 'إجازة أو ارتباط — لا تظهر مواعيد هذه الأيام للحجز (الطلبات المحجوزة سابقًا تبقى).',
  leadHint: 'الرد على الطلب خلال 3 أيام عمل — يُفضّل ألا تقل عن 3.',
  lengthLabel: 'مدة الاستشارة'
};

/**
 * «جدول المواعيد» — the engineer's weekly days and hours (cut into slots of
 * the consultation length), how early and how far ahead people can book,
 * and days off. view 'profile': his photo, title and short bio as shown on
 * the registration page and the consultation card. fixedLength: the length
 * can't be changed (data.schedule.gapMin — minutes between two slots).
 */
const ConsultScheduleEditor = ({ api, base, data, onSaved, view, fixedLength = false, labels }) => {
  const T = { ...CONSULT_LABELS, ...(labels || {}) };
  const gap = Number(data.schedule.gapMin) || 0;
  const [s, setS] = useState(() => ({ ...data.schedule, days: cloneDays(data.schedule.days), blocked: [...data.schedule.blocked] }));
  const [busy, setBusy] = useState(false);
  const [off, setOff] = useState('');
  const [photo, setPhoto] = useState(data.consultant?.photo || null);
  const [result, setResult] = useState(null);
  const fileRef = useRef(null);
  const set = (k, x) => setS(v => ({ ...v, [k]: x }));
  const setDay = (d, ranges) => setS(v => ({ ...v, days: { ...v.days, [d]: ranges } }));
  const total = useMemo(() => [0, 1, 2, 3, 4, 5, 6].reduce((a, d) => a + s.days[d].reduce((x, r) => x + slotsIn(r, s.slotMin, gap), 0), 0), [s, gap]);
  const dirty = JSON.stringify({ ...s, days: cloneDays(s.days) }) !== JSON.stringify({ ...data.schedule, days: cloneDays(data.schedule.days) });

  const save = async () => {
    setBusy(true);
    try {
      const { data: r } = await api.put(`${base}/schedule`, s);
      setResult(r);
      setS({ ...r.schedule, days: cloneDays(r.schedule.days), blocked: [...r.schedule.blocked] });
      onSaved();
      toast.success(view === 'profile' ? 'حُفظت بياناتك' : `حُفظ الجدول — ${arSlots(r.freeSlots)} متاحة للحجز`);
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر الحفظ'));
    } finally {
      setBusy(false);
    }
  };
  const upload = async (file) => {
    if (!file) return;
    if (!/^image\//.test(file.type)) { toast.error('اختر صورة'); return; }
    setBusy(true);
    try {
      const blob = await squareJpeg(file);
      const { data: r } = await api.put(`${base}/photo`, blob, { headers: { 'Content-Type': 'image/jpeg' } });
      setPhoto(r.photo);
      onSaved();
      toast.success('حُفظت الصورة');
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر رفع الصورة'));
    } finally {
      setBusy(false);
    }
  };
  const removePhoto = async () => {
    if (!window.confirm('حذف الصورة؟')) return;
    try { await api.delete(`${base}/photo`); setPhoto(null); onSaved(); } catch (err) { toast.error(errMsg(err, 'تعذّر الحذف')); }
  };

  if (view === 'profile') {
    return (
      <div className="cd-profile">
        <section className="tk-panel">
          <h4 className="tk-panel-title">صورتك</h4>
          <div className="cd-photo">
            <Avatar photo={photo} name={data.consultant?.name} size={120} />
            <div>
              <p className="tk-hint">صورة واضحة للوجه — تظهر في صفحة التسجيل وصفحة الحجز وبطاقة الاستشارة. تُقص مربعة تلقائيًا.</p>
              <div className="cd-photo-act">
                <button type="button" className="tk-btn" onClick={() => fileRef.current?.click()} disabled={busy}>⬆ {photo ? 'تغيير الصورة' : 'رفع صورة'}</button>
                {photo && <button type="button" className="tk-btn ghost" onClick={removePhoto}>حذف</button>}
              </div>
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} />
            </div>
          </div>
        </section>
        <section className="tk-panel">
          <h4 className="tk-panel-title">تعريفك للمستفيدين</h4>
          <div className="tk-field">
            <label className="tk-lbl" htmlFor="cd-title">المسمى</label>
            <input id="cd-title" className="tk-in" value={s.title} onChange={(e) => set('title', e.target.value)} maxLength={120} />
          </div>
          <div className="tk-field">
            <label className="tk-lbl" htmlFor="cd-bio">نبذة قصيرة (اختياري)</label>
            <AutoArea id="cd-bio" rows={3} value={s.bio} onChange={(x) => set('bio', x)} maxLength={1200} placeholder="خبرتك في براءات الاختراع والاستشارات الهندسية…" />
          </div>
          <div className="cd-preview" aria-label="معاينة">
            <small>هكذا تظهر في صفحة التسجيل:</small>
            <div className="cd-preview-card">
              <Avatar photo={photo} name={data.consultant?.name} size={48} />
              <div><b>استشارة مع {data.consultant?.name}</b><span>{s.title}</span></div>
            </div>
          </div>
          <div className="cd-save"><button type="button" className="tk-btn primary" onClick={save} disabled={busy || !dirty}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button></div>
        </section>
      </div>
    );
  }

  return (
    <div className="cd-sched">
      <section className="tk-panel">
        <h4 className="tk-panel-title">{T.daysTitle}</h4>
        <p className="tk-hint">{T.daysHint(s.slotMin, gap)}</p>
        <div className="cd-week">
          {DAYS.map((name, d) => {
            const ranges = s.days[d];
            const n = ranges.reduce((a, r) => a + slotsIn(r, s.slotMin, gap), 0);
            return (
              <div className={`cd-dayrow${ranges.length ? ' on' : ''}`} key={d}>
                <label className="cd-daytoggle">
                  <input type="checkbox" checked={ranges.length > 0} onChange={(e) => setDay(d, e.target.checked ? [{ from: '16:00', to: '19:00' }] : [])} />
                  <b>{name}</b>
                </label>
                <div className="cd-ranges">
                  {!ranges.length && <span className="cd-none">{T.none}</span>}
                  {ranges.map((r, i) => (
                    <span className="cd-range" key={i}>
                      <input type="time" step={900} value={r.from} aria-label={`${name}: من`} onChange={(e) => setDay(d, ranges.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)))} />
                      <span aria-hidden="true">–</span>
                      <input type="time" step={900} value={r.to} aria-label={`${name}: إلى`} onChange={(e) => setDay(d, ranges.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))} />
                      <button type="button" className="tk-ibtn" aria-label={`حذف الفترة ${i + 1} من ${name}`} onClick={() => setDay(d, ranges.filter((_, j) => j !== i))}>×</button>
                    </span>
                  ))}
                  {ranges.length > 0 && ranges.length < 4 && <button type="button" className="tk-add" onClick={() => setDay(d, [...ranges, { from: ranges[ranges.length - 1].to, to: '' }])}>＋ فترة</button>}
                </div>
                <span className="cd-n">{ranges.length ? arSlots(n) : ''}</span>
              </div>
            );
          })}
        </div>
        <div className="cd-week-foot">
          <button type="button" className="tk-btn sm" disabled={!s.days[0].length} onClick={() => setS(v => ({ ...v, days: { ...v.days, ...Object.fromEntries(WORK.map(d => [d, v.days[0].map(r => ({ ...r }))])) } }))}>نسخ أوقات الأحد إلى أيام العمل (الأحد–الخميس)</button>
          <span className="cd-total">في الأسبوع: <b>{arSlots(total)}</b></span>
        </div>
      </section>

      <section className="tk-panel">
        <h4 className="tk-panel-title">إعدادات الحجز</h4>
        <div className="cd-settings">
          <div className="tk-field">
            <label className="tk-lbl" htmlFor="cd-len">{T.lengthLabel}</label>
            {fixedLength
              ? <p id="cd-len" className="tk-hint" style={{ margin: 0 }}><b>{durText(s.slotMin)}</b>{gap ? ` — وبين كل موعدين ${durText(gap)}` : ''}</p>
              : (
                <select id="cd-len" className="tk-in" value={s.slotMin} onChange={(e) => set('slotMin', Number(e.target.value))}>
                  {LENGTHS.map(n => <option key={n} value={n}>{durText(n)}</option>)}
                </select>
              )}
          </div>
          <div className="tk-field">
            <label className="tk-lbl" htmlFor="cd-lead">أقرب موعد يمكن حجزه بعد</label>
            <span className="tk-affix" style={{ '--sfx': '44px' }}>
              <input id="cd-lead" className="tk-in num" type="number" min={1} max={30} value={s.leadDays} onChange={(e) => set('leadDays', e.target.value === '' ? '' : Number(e.target.value))} />
              <span className="sfx">أيام</span>
            </span>
            <p className="tk-hint">{T.leadHint}</p>
          </div>
          <div className="tk-field">
            <label className="tk-lbl" htmlFor="cd-hor">الحجز مفتوح لمدة</label>
            <select id="cd-hor" className="tk-in" value={s.horizonDays} onChange={(e) => set('horizonDays', Number(e.target.value))}>
              {[...new Set([...HORIZONS, s.horizonDays])].sort((a, b) => a - b).map(n => <option key={n} value={n}>{n} يومًا قادمة</option>)}
            </select>
          </div>
        </div>
      </section>

      <section className="tk-panel">
        <h4 className="tk-panel-title">{T.offTitle}</h4>
        <p className="tk-hint">{T.offHint}</p>
        <div className="cd-off">
          <input type="date" className="tk-in" value={off} onChange={(e) => setOff(e.target.value)} aria-label="اليوم" />
          <button type="button" className="tk-btn" disabled={!off || s.blocked.includes(off)} onClick={() => { set('blocked', [...s.blocked, off].sort()); setOff(''); }}>إضافة</button>
        </div>
        {s.blocked.length > 0 && (
          <div className="cd-chips">
            {s.blocked.map(d => (
              <span key={d} className="cd-chip">{dayMid(d)}<button type="button" aria-label={`إزالة ${dayMid(d)}`} onClick={() => set('blocked', s.blocked.filter(x => x !== d))}>×</button></span>
            ))}
          </div>
        )}
      </section>

      <div className="cd-savebar">
        <span>{result ? (result.nextFree ? `متاح الآن ${arSlots(result.freeSlots)} — أقربها ${dayMid(result.nextFree.date)} ${timeAr(result.nextFree.start)}` : 'لا توجد مواعيد متاحة للحجز بهذا الجدول') : dirty ? 'تعديلات غير محفوظة' : ''}</span>
        <button type="button" className="tk-btn primary" onClick={save} disabled={busy || !dirty}>{busy ? 'جارٍ الحفظ…' : 'حفظ الجدول'}</button>
      </div>
    </div>
  );
};

export default ConsultScheduleEditor;

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { fmtKitNo, ar, NOTES, getPath, setPath, statusOf } from './kitModel';
import { analyzeForm, mediaFid } from './kitForms';
import { AutoArea, Seg } from './KitParts';
import { KIT_ROUTES, uploadFile, compressImage, errorText } from './kitApi';
import MediaFormFields from '../Requests/media/MediaFormFields';
import { mediaFromFinance } from '../Requests/finance/frModel';
import '../Requests/media/Media.css';

/**
 * «نموذج التصميم الإعلامي للحقيبة» — the media design request form
 * (MediaFormFields) filled inside the kit, full screen over the kit
 * editor. It lives in kit.data.forms.media: saved, versioned and approved
 * with the kit; on the manager's approval the server sends it to the
 * design team as a design request.
 */
const KitMediaScreen = ({ data, update, locked, api, kit, theme, focus, save, onClose, onPrint }) => {
  const rootRef = useRef(null);
  const [busy, setBusy] = useState([]);
  const R = useMemo(() => analyzeForm('media', data), [data]);
  const f = data.forms.media;
  const base = 'forms.media';

  const set = useCallback((path, v) => update(n => setPath(n, path, v)), [update]);
  const val = (path) => { const v = getPath(data, path); return v == null ? '' : v; };

  const goto = useCallback((id) => {
    const root = rootRef.current;
    const el = root && id ? root.querySelector(`#${CSS.escape(id)}`) : null;
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const fe = el.matches('input,select,textarea,button') ? el : el.querySelector('textarea,input,select,button,label');
    const ring = el.closest('.tk-field,.ep-sub,.tk-panel') || el;
    setTimeout(() => {
      if (fe && fe.focus) fe.focus({ preventScroll: true });
      ring.classList.remove('tk-flash'); void ring.offsetWidth; ring.classList.add('tk-flash');
    }, 380);
  }, []);
  useEffect(() => {
    if (!focus?.id) return undefined;
    const t = setTimeout(() => goto(focus.id), 140);
    return () => clearTimeout(t);
  }, [focus, goto]);

  const addImages = async (files) => {
    const list = Array.from(files || []).filter(x => /^image\//.test(x.type));
    if (!list.length) { toast.error('اختر صورة بصيغة PNG أو JPG'); return; }
    for (const file of list) {
      setBusy(b => [...b, file.name]);
      try {
        const up = await uploadFile(api, kit.kitId, await compressImage(file), 'image');
        update(n => { n.forms.media.images.push({ fileId: up.fileId, name: up.name, size: up.size, mime: up.mime, caption: '' }); });
      } catch (err) {
        toast.error(errorText(err, `تعذّر رفع الصورة ${file.name}`));
      } finally {
        setBusy(b => b.filter(x => x !== file.name));
      }
    }
  };
  const removeImage = (j) => {
    const im = f.images[j];
    update(n => { n.forms.media.images.splice(j, 1); });
    if (im?.fileId) api.delete(KIT_ROUTES.mine.dropFile(kit.kitId, im.fileId)).catch(() => {});
  };

  // Field builders for MediaFormFields, bound to forms.media of the kit.
  const text = (path, o = {}) => (
    <input className={`tk-in ${o.cls || ''}`} type="text" id={mediaFid(path)} value={val(path)} placeholder={o.ph || ''} dir={o.dir}
      aria-label={o.label} autoComplete="off" disabled={locked} onChange={(e) => set(path, e.target.value)} />
  );
  const area = (path, o = {}) => (
    <AutoArea id={mediaFid(path)} value={val(path)} rows={o.rows || 1} placeholder={o.ph || ''} aria-label={o.label} disabled={locked} onChange={(v) => set(path, v)} />
  );
  const dateIn = (path, label) => (
    <input className="tk-in" type="date" id={mediaFid(path)} value={val(path)} aria-label={label} disabled={locked} onChange={(e) => set(path, e.target.value)} />
  );
  const timeIn = (path, label) => (
    <input className="tk-in ep-time" type="time" id={mediaFid(path)} value={val(path)} aria-label={label} disabled={locked} onChange={(e) => set(path, e.target.value)} />
  );
  const numIn = (path, o = {}) => {
    const input = (
      <input className="tk-in num" type="number" inputMode="decimal" id={mediaFid(path)} value={val(path)} min={o.min == null ? 0 : o.min} step="1"
        placeholder={o.ph || ''} aria-label={o.label} disabled={locked}
        onChange={(e) => { const v = e.target.value; set(path, v === '' ? '' : (isFinite(+v) ? +v : '')); }} />
    );
    return o.sfx ? <span className="tk-affix" style={o.sfxW ? { '--sfx': `${o.sfxW}px` } : undefined}>{input}<span className="sfx">{o.sfx}</span></span> : input;
  };
  const segIn = (path, opts, labelId) => <Seg id={mediaFid(path)} options={opts} value={val(path)} labelledBy={labelId} onChange={(v) => !locked && set(path, v)} />;
  const field = (o) => (
    <div className={`tk-field${o.wide ? ' wide' : ''}`} key={o.key}>
      {o.for
        ? <label className="tk-lbl" htmlFor={o.for}>{o.label}{o.req && <span className="tk-req" aria-hidden="true">*</span>}</label>
        : <span className="tk-lbl" id={o.labelId}>{o.label}{o.req && <span className="tk-req" aria-hidden="true">*</span>}</span>}
      {o.hint && <p className="tk-hint">{o.hint}</p>}
      {o.control}
    </div>
  );
  const C = { field, text, area, num: numIn, date: dateIn, time: timeIn, seg: segIn, id: mediaFid, update, get: getPath };
  const images = { api, url: (fid) => KIT_ROUTES.mine.file(fid), add: addImages, remove: removeImage, busy };

  return (
    <div ref={rootRef} className="tk tk-overlay" data-theme={theme} dir="rtl" lang="ar" role="dialog" aria-label="نموذج التصميم الإعلامي للحقيبة">
      <header className="tk-top">
        <button type="button" className="tk-btn ghost" onClick={onClose}>→ <span className="hide-sm">مرفقات الحقيبة</span></button>
        <div className="tk-top-title"><b>📣 نموذج التصميم الإعلامي للحقيبة</b><span>{data.card.name || 'حقيبة تدريبية'} · <span className="mono">{fmtKitNo(kit.kitNumber)}</span></span></div>
        <span className="tk-sp" />
        <span className={`tk-save ${save.state === 'pending' ? 'pending' : save.state === 'error' ? 'err' : ''}`} role="status"><i aria-hidden="true" /><span className="hide-sm">{save.text}</span></span>
        <button type="button" className="tk-btn" onClick={onPrint}>🖨 <span className="hide-sm">معاينة وطباعة</span></button>
        <button type="button" className="tk-btn primary" onClick={onClose}>✓ <span className="hide-sm">تم</span></button>
      </header>

      <div className="tk-wrap" style={{ display: 'grid', gap: 12, paddingTop: 18 }}>
        <div className="tk-note cyan">
          <span className="tk-note-ico">📣</span>
          <div><b>نموذج اعتماد طلب تصميم إعلان — ضمن الحقيبة</b>يُحفظ مع الحقيبة ويُراجع معها. عند اعتماد طلب ورشة من الحقيبة (تحويلها إلى ورشة) يصدر نموذج المالية تلقائيًا للمدير، وباعتماده يُفتح طلب التصميم من هذا النموذج (بعنوان الورشة وتواريخها) ويُرسل مباشرة إلى المشرف العام على الإعلام، ثم يمر التصميم على صفحة الإدارة ومسؤول إدارة المشاريع والمدير. تتابعه في «الطلبات ← طلبات التصميم».</div>
        </div>
        {locked && <div className="tk-note cyan"><span className="tk-note-ico">🔒</span><div><b>{statusOf(kit).label}</b>النموذج للاطلاع فقط.</div></div>}

        <section className="tk-panel">
          <div className="tk-done-top">
            <b className="tk-big">{R.pct}%</b>
            <div><div className="tk-meter lg"><i style={{ width: `${R.pct}%` }} /></div><p className="tk-done-sum">{R.issues.length ? `${ar(R.issues.length, NOTES)} لاكتمال النموذج — اضغط أي ملاحظة للانتقال إليها.` : 'اكتمل النموذج — يُحفظ تلقائيًا مع الحقيبة.'}</p></div>
          </div>
          {R.issues.length > 0 && !locked && <div className="tk-issues">{R.issues.map((x, i) => <button type="button" key={i} className="tk-issue" onClick={() => goto(x.target)}>{x.text}</button>)}</div>}
        </section>

        <section className="tk-panel">
          <div className="tk-panel-head"><h3 className="tk-panel-title">بيانات الإعلان</h3><p className="tk-panel-note">الحقول المعلَّمة بـ * مطلوبة قبل إرسال الحقيبة.</p></div>
          <MediaFormFields f={f} base={base} c={C} locked={locked} images={images} datesOptional fixedAxes costKit={{ value: mediaFromFinance(data.forms.finance).cost }} />
        </section>

        <div className="tkf-done-bar">
          <button type="button" className="tk-btn primary" onClick={onClose}>✓ تم — العودة إلى مرفقات الحقيبة</button>
        </div>
      </div>
    </div>
  );
};

export default KitMediaScreen;

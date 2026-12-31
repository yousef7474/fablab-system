import React, { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { download, printHtml, Uploader } from './ProjectFinance';
import './ProjectHandover.css';

/**
 * «نموذج استلام المشروع» (PHR-####) of a supported project — inside the
 * follow-up detail, for the officer (mode="employee") and the manager.
 *
 *   • The officer fills it: who receives (the beneficiary, or a delegate on
 *     their behalf), when and where, the items delivered and their
 *     condition, notes, photos of the handover.
 *   • The receiver signs — on the screen (the acknowledgements, the media
 *     consent and a signature pad, then the officer signs too), or on the
 *     printed form, whose scan is uploaded back.
 *   • Signed = locked; the manager may reopen it with a reason.
 *   • Printed: page 1 = personal data + declaration + signatures, page 2 =
 *     the items, notes and photos (when there are any).
 *
 * API: /project-followups/{mine|admin}/:id/handover… — or `base` (an
 * approved product: /product-executions; a standalone form: /handovers).
 * A product's form is also signed by the manager (optional otherwise).
 */

const BASE = '/project-followups';
const errText = (err, fallback) => err?.response?.data?.messageAr || err?.response?.data?.message || fallback;
const fmt = (d) => (d ? new Date(String(d).length <= 10 ? `${d}T12:00:00` : d).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { year: 'numeric', month: 'short', day: 'numeric' }) : '—');
const uid = () => Math.random().toString(36).slice(2, 9);
const COND = { good: 'سليم ويعمل', new: 'جديد', issue: 'به ملاحظات' };
// [key, the declaration, required, short label for the signed summary]
const ACKS = [
  ['received', 'استلمت المشروع ومكوّناته كاملةً وبحالة سليمة، كما في كشف الاستلام.', true, 'الاستلام كاملًا وسليمًا'],
  ['tested', 'جُرِّب المشروع أمامي ويعمل بالشكل المتفق عليه.', false, 'تجربته أمامه'],
  ['trained', 'تلقيت شرحًا لطريقة تشغيله واستخدامه والعناية به.', false, 'شرح التشغيل والعناية'],
  ['responsibility', 'أتحمّل مسؤولية المحافظة على المشروع واستخدامه فيما نُفِّذ من أجله بعد استلامه.', true, 'تحمّل مسؤولية المحافظة عليه']
];
const ACTION = { created: 'أُنشئ النموذج', signed: 'وُقّع', scan_replaced: 'استُبدلت النسخة الموقّعة', reopened: 'أُعيد فتحه للتعديل', manager_signed: 'وقّع المدير', subject: 'عُدّلت بيانات المشروع والمستفيد' };
// «المشروع» → «المنتج» for a product's form.
const wording = (product) => (t) => (product ? String(t).replace(/المشروع/g, 'المنتج').replace(/مشروع/g, 'منتج') : t);

// ── A signature drawn with a finger / pen / mouse → PNG data URL ──
const SignaturePad = ({ label, hint, onChange, disabled }) => {
  const ref = useRef(null);
  const drawing = useRef(false);
  const [empty, setEmpty] = useState(true);
  const setup = useCallback(() => {
    const c = ref.current;
    if (!c) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const { width, height } = c.getBoundingClientRect();
    c.width = Math.round(width * ratio);
    c.height = Math.round(height * ratio);
    const ctx = c.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f172a';
  }, []);
  useEffect(() => { setup(); }, [setup]);
  const pos = (e) => {
    const r = ref.current.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const down = (e) => {
    if (disabled) return;
    e.preventDefault();
    ref.current.setPointerCapture?.(e.pointerId);
    drawing.current = true;
    const ctx = ref.current.getContext('2d');
    const [x, y] = pos(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.1, y + 0.1);
    ctx.stroke();
  };
  const move = (e) => {
    if (!drawing.current) return;
    e.preventDefault();
    const ctx = ref.current.getContext('2d');
    const [x, y] = pos(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    setEmpty(false);
    onChange(ref.current.toDataURL('image/png'));
  };
  const clear = () => {
    const c = ref.current;
    c.getContext('2d').clearRect(0, 0, c.width, c.height);
    setEmpty(true);
    onChange(null);
  };
  return (
    <div className="ph-pad">
      <div className="ph-pad-head"><b>{label} <i>*</i></b>{!empty && <button type="button" className="tq-link" onClick={clear} disabled={disabled}>مسح وإعادة التوقيع</button>}</div>
      <div className="ph-pad-area">
        <canvas ref={ref} aria-label={label} role="img" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up} />
        {empty && <span className="ph-pad-ph">{hint || 'وقّع هنا بإصبعك أو بالقلم أو بالفأرة'}</span>}
        <span className="ph-pad-line" aria-hidden="true" />
      </div>
    </div>
  );
};

// An uploaded photo, fetched with the session's token.
export const Thumb = ({ api, url, name }) => {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let u = null; let live = true;
    api.get(url, { responseType: 'blob' }).then(({ data }) => { if (live) { u = URL.createObjectURL(data); setSrc(u); } }).catch(() => {});
    return () => { live = false; if (u) URL.revokeObjectURL(u); };
  }, [api, url]);
  return <span className="ph-thumb" title={name}>{src ? <img src={src} alt={name} /> : null}</span>;
};

const blankItem = () => ({ id: uid(), name: '', qty: 1, condition: 'good', notes: '' });
const toForm = (h) => ({
  receiverType: h.receiverType || 'self',
  receiverName: h.receiverName || '', receiverNationalId: h.receiverNationalId || '', receiverPhone: h.receiverPhone || '', receiverRelation: h.receiverRelation || '',
  handoverDate: h.handoverDate || '', place: h.place || '',
  items: (h.items || []).length ? h.items.map(it => ({ ...it })) : [blankItem()],
  notes: h.notes || '',
  photos: h.photos || []
});

// ── The editor (officer, draft) ──
const Editor = ({ api, id, root, product, standalone, form, setForm, beneficiary, busy, onSave, onCancel }) => {
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const setItem = (i, k, v) => setForm(f => ({ ...f, items: f.items.map((it, j) => (j === i ? { ...it, [k]: v } : it)) }));
  const delegate = form.receiverType === 'delegate';
  return (
    <div className="ph-editor">
      <div className="ph-block">
        <h5>المستلم</h5>
        <div className="tq-seg" role="radiogroup" aria-label="المستلم">
          <button type="button" role="radio" aria-checked={!delegate} className={!delegate ? 'on' : ''} onClick={() => set('receiverType', 'self')}>المستفيد نفسه</button>
          <button type="button" role="radio" aria-checked={delegate} className={delegate ? 'on' : ''} onClick={() => set('receiverType', 'delegate')}>مفوَّض عنه</button>
        </div>
        {!delegate ? (
          standalone
            ? <p className="ph-muted">يستلم <b>{beneficiary.name || '—'}</b>{beneficiary.entity ? ` — ${beneficiary.entity}` : ''} — تُطبع بياناته من «بيانات المشروع والمستفيد» أعلاه.</p>
            : product
            ? <p className="ph-muted">يستلم <b>{beneficiary.name || '—'}</b>{beneficiary.entity ? ` — ${beneficiary.entity}` : ''} — تُطبع بياناته من بطاقة «المستفيد المستلم» أعلى صفحة التنفيذ.</p>
            : <p className="ph-muted">يستلم <b>{beneficiary.name}</b> صاحب الطلب — تُطبع بياناته الشخصية (الهوية والجوال والبريد والمدينة) من طلب الدعم.</p>
        ) : (
          <div className="ph-grid">
            <label className="pf-f">اسم المستلم <i>*</i><input className="tq-in" value={form.receiverName} onChange={(e) => set('receiverName', e.target.value)} /></label>
            <label className="pf-f">رقم الهوية / الإقامة <i>*</i><input className="tq-in" dir="ltr" inputMode="numeric" value={form.receiverNationalId} onChange={(e) => set('receiverNationalId', e.target.value)} /></label>
            <label className="pf-f">رقم الجوال<input className="tq-in" dir="ltr" inputMode="tel" value={form.receiverPhone} onChange={(e) => set('receiverPhone', e.target.value)} /></label>
            <label className="pf-f">صلته بالمستفيد <i>*</i><input className="tq-in" value={form.receiverRelation} onChange={(e) => set('receiverRelation', e.target.value)} placeholder="مثال: والده، أخوه، معلّمه" /></label>
          </div>
        )}
      </div>

      <div className="ph-block">
        <h5>الاستلام</h5>
        <div className="ph-grid">
          <label className="pf-f">تاريخ الاستلام <i>*</i><input type="date" className="tq-in" value={form.handoverDate} onChange={(e) => set('handoverDate', e.target.value)} /></label>
          <label className="pf-f">مكان الاستلام<input className="tq-in" value={form.place} onChange={(e) => set('place', e.target.value)} /></label>
        </div>
      </div>

      <div className="ph-block">
        <h5>كشف الاستلام <small>ما يُسلَّم للمستفيد وحالته — يُطبع في الصفحة الثانية</small></h5>
        <div className="ph-items">
          {form.items.map((it, i) => (
            <div key={it.id} className="ph-item">
              <span className="ph-n">{i + 1}</span>
              <label className="pf-f ph-w">البند / المكوّن<input className="tq-in" value={it.name} onChange={(e) => setItem(i, 'name', e.target.value)} placeholder="مثال: النموذج الأولي، لوحة التحكم، الشاحن، دليل الاستخدام" /></label>
              <label className="pf-f">الكمية<input className="tq-in" type="number" min="1" inputMode="decimal" value={it.qty} onChange={(e) => setItem(i, 'qty', e.target.value)} /></label>
              <label className="pf-f">الحالة
                <select className="tq-in" value={it.condition} onChange={(e) => setItem(i, 'condition', e.target.value)}>
                  {Object.entries(COND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label className="pf-f ph-w">ملاحظات<input className="tq-in" value={it.notes} onChange={(e) => setItem(i, 'notes', e.target.value)} /></label>
              <button type="button" className="tq-link pf-del" aria-label={`حذف البند ${i + 1}`} disabled={form.items.length === 1} onClick={() => setForm(f => ({ ...f, items: f.items.filter((_, j) => j !== i) }))}>حذف</button>
            </div>
          ))}
        </div>
        <button type="button" className="tq-btn sm ghost" onClick={() => setForm(f => ({ ...f, items: [...f.items, blankItem()] }))}>+ بند</button>
      </div>

      <div className="ph-block">
        <h5>ملاحظات وصور الاستلام <small>اختيارية — تظهر في الصفحة الثانية</small></h5>
        <textarea className="tq-in" rows={2} value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="مثال: سُلّم مع حقيبة حمل وكابل إضافي، وطُلب من المستفيد شحنه قبل أول تشغيل" />
        <Uploader api={api} url={`${root}/mine/${id}/files`} files={form.photos} setFiles={(fn) => setForm(f => ({ ...f, photos: typeof fn === 'function' ? fn(f.photos) : fn }))} accept="image/*" label="📷 صور الاستلام" disabled={busy} />
      </div>

      <div className="tq-actions">
        <button type="button" className="tq-btn sm primary" disabled={busy} onClick={onSave}>{busy ? 'جارٍ الحفظ…' : 'حفظ النموذج'}</button>
        {onCancel && <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={onCancel}>إلغاء</button>}
      </div>
    </div>
  );
};

const ProjectHandover = ({ api, mode, id, st, onChanged, base: root = BASE }) => {
  const [d, setD] = useState(null);
  const [form, setForm] = useState(null);
  const [signing, setSigning] = useState(null);
  const [paper, setPaper] = useState(null);
  const [reopen, setReopen] = useState(null);
  const [mgrSig, setMgrSig] = useState(undefined); // undefined = closed · null/dataURL = the pad
  const [busy, setBusy] = useState(false);
  const base = mode === 'manager' ? `${root}/admin/${id}` : `${root}/mine/${id}`;
  const fileBase = mode === 'manager' ? `${root}/admin/files` : `${root}/mine/files`;

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`${base}/handover`);
      setD(data);
    } catch (err) { toast.error(errText(err, 'تعذّر تحميل نموذج الاستلام')); }
  }, [api, base]);
  useEffect(() => { load(); }, [load, st]);

  const run = async (fn, okText) => {
    setBusy(true);
    try {
      const { data } = await fn();
      setD(data);
      toast.success(data?.messageAr || okText);
      if (data?.handover?.status !== d?.handover?.status) onChanged?.();
      setBusy(false);
      return data;
    } catch (err) {
      const m = err?.response?.data;
      toast.error(m?.missing ? `أكمل: ${m.missing.join('، ')}` : errText(err, 'تعذّر الحفظ'));
      setBusy(false);
      return null;
    }
  };
  if (!d) return <section className="pp-box ph"><div className="tq-empty">جارٍ تحميل نموذج الاستلام…</div></section>;

  const h = d.handover;
  const signed = h?.status === 'signed';
  const product = d.project?.kind === 'product';
  const standalone = d.project?.kind === 'standalone';
  const T = wording(product || !!d.project?.asProduct);
  const officer = product ? 'مسؤول القسم' : standalone ? 'الموظف المسلِّم' : 'مسؤول التنفيذ';
  const waitManager = signed && product && !h.managerSignature;
  const canEdit = mode === 'employee' && d.canEdit;
  const docUrl = `${base}/handover/document`;
  const receiver = h ? (h.receiverType === 'delegate' ? h.receiverName || '—' : d.beneficiary.name) : '';
  const lastReopen = h && !signed ? [...(h.history || [])].reverse().find(x => x.action === 'reopened') : null;

  const create = async () => {
    const data = await run(() => api.put(`${base}/handover`, {}), 'أُنشئ النموذج');
    if (data?.handover) setForm(toForm(data.handover));
  };
  const save = async () => {
    const body = { ...form, items: form.items.map(it => ({ ...it, qty: Number(it.qty) || 1 })), photoIds: form.photos.map(p => p.fileId) };
    delete body.photos;
    const data = await run(() => api.put(`${base}/handover`, body), 'حُفظ النموذج');
    if (data) setForm(null);
  };
  const sign = async () => {
    const data = await run(() => api.post(`${base}/handover/sign`, { acks: signing.acks, mediaConsent: signing.media, beneficiarySignature: signing.ben, delivererSignature: signing.del }), 'وُقّع النموذج');
    if (data) setSigning(null);
  };
  const submitPaper = async () => {
    const data = await run(() => api.post(`${base}/handover/signed`, { fileId: paper.files[0]?.fileId, ...(typeof paper.media === 'boolean' ? { mediaConsent: paper.media } : {}) }), 'رُفعت النسخة الموقّعة');
    if (data) setPaper(null);
  };
  const doReopen = async () => {
    if (!window.confirm('إعادة فتح نموذج الاستلام؟ تُمسح التوقيعات ويوقّع المستلم من جديد بعد التعديل.')) return;
    const data = await run(() => api.post(`${base}/handover/reopen`, { reason: reopen }), 'أُعيد فتح النموذج');
    if (data) setReopen(null);
  };
  const signOk = signing && signing.acks.received && signing.acks.responsibility && typeof signing.media === 'boolean' && signing.ben && signing.del;
  const managerSign = async () => {
    const data = await run(() => api.post(`${base}/handover/manager-sign`, { signature: mgrSig }), 'وُقّع النموذج');
    if (data) { setMgrSig(undefined); onChanged?.(); }
  };

  return (
    <section className="pp-box ph" aria-labelledby="ph-h">
      <div className="pf-head">
        <h4 id="ph-h">✍ {T('نموذج استلام المشروع')} {h && <span className="pf-no">{h.number}</span>}</h4>
        <div className="pf-head-tools">
          {h && <span className={`tq-pill ${signed && !waitManager ? 'green' : 'amber'}`}>{waitManager ? '✓ وقّع المستلم — بانتظار توقيع المدير' : signed ? `✓ موقّع ${h.signedVia === 'digital' ? 'إلكترونيًا' : 'ورقيًا'}${h.managerSignature ? ' · وقّعه المدير' : ''}` : 'بانتظار توقيع المستلم'}</span>}
          {h && <button type="button" className="tq-btn sm" onClick={() => printHtml(api, docUrl, 'جارٍ تجهيز نموذج الاستلام…')}>🖨 طباعة</button>}
          {h && <button type="button" className="tq-btn sm ghost" onClick={() => download(api, `${docUrl}?format=pdf`, `نموذج استلام ${h.number}.pdf`)}>⬇ PDF</button>}
        </div>
      </div>

      {!h && (
        <div className="ph-empty">
          {product
            ? <p>عند تسليم المنتج للمستفيد يوقّع على <b>نموذج الاستلام</b>: بياناته وإقرار الاستلام في الصفحة الأولى، وكشف البنود والصور في الثانية — على الشاشة مباشرة أو على النسخة المطبوعة. ثم يوقّعه المدير لاعتماد التسليم، ويُضاف إلى الملف النهائي للمنتج.</p>
            : <p>عند تسليم المشروع لصاحبه يوقّع على <b>نموذج الاستلام</b>: بياناته الشخصية وإقرار الاستلام والتوقيع في الصفحة الأولى، وكشف البنود والصور في الثانية. يوقّع على الشاشة مباشرة، أو على النسخة المطبوعة وتُرفع صورتها.</p>}
          {canEdit ? <button type="button" className="tq-btn sm primary" disabled={busy} onClick={create}>{busy ? '…' : '+ إنشاء نموذج الاستلام'}</button>
            : <small className="ph-muted">{mode === 'manager' ? `لم يُنشئ ${product ? 'مسؤول القسم' : 'مسؤول التنفيذ'} نموذج الاستلام بعد.` : d.open ? '' : 'يُنشأ بعد اعتماد خطة التنفيذ.'}</small>}
        </div>
      )}

      {h && lastReopen && mode === 'employee' && (
        <div className="tq-note amber"><b>أعاد {lastReopen.by} فتح النموذج · {fmt(lastReopen.at)}: </b>{lastReopen.reason} — عدّله ثم يوقّع المستلم من جديد.</div>
      )}

      {h && form && canEdit && <Editor api={api} id={id} root={root} product={product} standalone={standalone} form={form} setForm={setForm} beneficiary={d.beneficiary} busy={busy} onSave={save} onCancel={() => setForm(null)} />}

      {h && !form && (
        <>
          <dl className="ph-facts">
            <div><dt>المستلم</dt><dd>{receiver}{h.receiverType === 'delegate' && <small> — مفوَّض عن {d.beneficiary.name}{h.receiverRelation ? ` (${h.receiverRelation})` : ''}</small>}</dd></div>
            <div><dt>تاريخ الاستلام</dt><dd>{fmt(h.handoverDate)}{h.place ? <small> — {h.place}</small> : null}</dd></div>
            <div><dt>كشف الاستلام</dt><dd>{h.items.length ? `${h.items.length} ${h.items.length === 1 ? 'بند' : h.items.length === 2 ? 'بندان' : 'بنود'}` : '—'}</dd></div>
            <div><dt>الصور</dt><dd>{h.photos.length || 'لا توجد'}</dd></div>
          </dl>
          {h.items.length > 0 && (
            <ul className="ph-list">
              {h.items.map((it, i) => <li key={it.id || i}><b>{it.name}</b> <small>× {it.qty} · {COND[it.condition] || COND.good}{it.notes ? ` · ${it.notes}` : ''}</small></li>)}
            </ul>
          )}
          {h.notes && <p className="ph-muted">📝 {h.notes}</p>}
          {h.photos.length > 0 && <div className="ph-thumbs">{h.photos.map(p => <Thumb key={p.fileId} api={api} url={`${fileBase}/${p.fileId}`} name={p.name} />)}</div>}

          {signed && (
            <div className="ph-signed">
              <div className="tq-note green"><b>✓ استلم {receiver} {T('المشروع')} ووقّع النموذج {h.signedVia === 'digital' ? 'على الشاشة' : 'ورقيًا'} · {fmt(h.signedAt)}</b>
                {h.signedVia === 'digital' && <> — أقرّ بـ: {ACKS.filter(([k]) => h.acks?.[k]).map(a => a[3]).join('، ')}. {h.mediaConsent === true ? T('يوافق على استخدام صور المشروع في الإعلام.') : h.mediaConsent === false ? T('لا يوافق على استخدام صور المشروع في الإعلام.') : ''}</>}
              </div>
              {(h.signedVia === 'digital' || h.managerSignature) && (
                <div className="ph-sigs">
                  {h.signedVia === 'digital' && <figure><img src={h.beneficiarySignature} alt={`توقيع ${receiver}`} /><figcaption>المستلم — {receiver}</figcaption></figure>}
                  {h.signedVia === 'digital' && <figure><img src={h.delivererSignature} alt={`توقيع ${h.employeeName}`} /><figcaption>المسلِّم — {h.employeeName}</figcaption></figure>}
                  {h.managerSignature && <figure><img src={h.managerSignature} alt={`توقيع ${h.managerSignedBy}`} /><figcaption>المدير — {h.managerSignedBy} · {fmt(h.managerSignedAt)}</figcaption></figure>}
                </div>
              )}
              {waitManager && mode === 'employee' && <div className="tq-note amber">بانتظار توقيع المدير على النموذج لاعتماد التسليم — وصله إشعار بذلك.</div>}
              {mode === 'manager' && !h.managerSignature && (mgrSig === undefined ? (
                <div className={`tq-note ${product ? 'amber' : ''}`}>
                  {product ? <b>مطلوب توقيعك على نموذج الاستلام لاعتماد تسليم المنتج — ثم يكتمل الملف النهائي. </b> : <span>يمكنك توقيع النموذج بصفتك المدير (اختياري). </span>}
                  <button type="button" className={`tq-btn sm ${product ? 'ok' : ''}`} onClick={() => setMgrSig(null)}>✍ توقيع المدير</button>
                </div>
              ) : (
                <div className="ph-sign" role="group" aria-label="توقيع المدير">
                  <p className="ph-decl">أعتمد تسليم {T('المشروع')} <b>«{d.project.title}»</b> إلى <b>{receiver}</b> وفق نموذج الاستلام {h.number}.</p>
                  <div className="ph-pads"><SignaturePad label="توقيع المدير" onChange={(v) => setMgrSig(v)} disabled={busy} /></div>
                  <div className="tq-actions">
                    <button type="button" className="tq-btn sm ok" disabled={busy || !mgrSig} onClick={managerSign}>{busy ? 'جارٍ الحفظ…' : '✓ اعتماد التوقيع'}</button>
                    <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={() => setMgrSig(undefined)}>إلغاء</button>
                  </div>
                </div>
              ))}
              {h.signedFile && (
                <div className="fu-files-pick">
                  <button type="button" className="fu-chip ph-file" onClick={() => download(api, `${fileBase}/${h.signedFile.fileId}`, h.signedFile.name)}>📄 النسخة الموقّعة — {h.signedFile.name}</button>
                </div>
              )}
              {mode === 'manager' && (reopen === null ? (
                <button type="button" className="tq-btn sm ghost" onClick={() => setReopen('')}>↺ إعادة فتح النموذج للتعديل</button>
              ) : (
                <div className="ph-reopen">
                  <label className="pf-f" htmlFor="ph-reopen">سبب إعادة الفتح <i>*</i> <small>— يصل {product ? 'لمسؤول القسم' : standalone ? 'للموظف منشئ النموذج' : 'لمسؤول التنفيذ'}، وتُمسح التوقيعات</small></label>
                  <textarea id="ph-reopen" className="tq-in" rows={2} value={reopen} onChange={(e) => setReopen(e.target.value)} />
                  <div className="tq-actions">
                    <button type="button" className="tq-btn sm danger" disabled={busy || reopen.trim().length < 5} onClick={doReopen}>إعادة الفتح</button>
                    <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={() => setReopen(null)}>إلغاء</button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {!signed && h.missing.length > 0 && (
            <div className="tq-note amber">قبل التوقيع أكمل: <b>{h.missing.join('، ')}</b>{canEdit ? '' : ` — ${standalone ? 'يكمله الموظف منشئ النموذج' : 'يكمله مسؤول التنفيذ'}.`}</div>
          )}

          {!signed && canEdit && !signing && !paper && (
            <div className="tq-actions">
              <button type="button" className="tq-btn sm" onClick={() => setForm(toForm(h))}>✎ تعديل البيانات</button>
            </div>
          )}

          {!signed && h.missing.length === 0 && !signing && !paper && (canEdit || mode === 'manager') && (
            <div className="ph-ways">
              {canEdit && (
                <button type="button" className="ph-way" onClick={() => setSigning({ acks: { received: false, tested: false, trained: false, responsibility: false }, media: null, ben: null, del: null })}>
                  <b>✍ التوقيع على الشاشة</b><span>سلّم الجهاز للمستلم: يقرأ الإقرار ويوقّع بإصبعه، ثم توقّع أنت.</span>
                </button>
              )}
              <button type="button" className="ph-way" onClick={() => setPaper({ files: [], media: null })}>
                <b>🖨 توقيع ورقي</b><span>اطبع النموذج، يوقّع عليه المستلم، ثم ارفع صورته أو PDF.</span>
              </button>
            </div>
          )}

          {signing && (
            <div className="ph-sign" role="group" aria-label="التوقيع على نموذج الاستلام">
              <p className="ph-decl">أقرّ أنا <b>{receiver}</b>{h.receiverType === 'delegate' ? <> — بالنيابة عن المستفيد <b>{d.beneficiary.name}</b></> : product || standalone ? ' — المستفيد' : ' — صاحب المشروع'} باستلام {T('المشروع')} <b>«{d.project.title}»</b> ({h.items.length} {h.items.length === 1 ? 'بند' : 'بنود'}) بتاريخ {fmt(h.handoverDate)}، وبما يلي:</p>
              <div className="ph-acks">
                {ACKS.map(([k, t, req]) => (
                  <label key={k} className="ph-ack">
                    <input type="checkbox" checked={signing.acks[k]} onChange={(e) => setSigning(s => ({ ...s, acks: { ...s.acks, [k]: e.target.checked } }))} />
                    <span>{T(t)}{req && <i> *</i>}</span>
                  </label>
                ))}
              </div>
              <div className="ph-media">
                <span>{T('استخدام صور المشروع في إعلام فاب لاب الأحساء')} <i>*</i></span>
                <div className="tq-seg" role="radiogroup" aria-label="استخدام صور المشروع في الإعلام">
                  <button type="button" role="radio" aria-checked={signing.media === true} className={signing.media === true ? 'on' : ''} onClick={() => setSigning(s => ({ ...s, media: true }))}>أوافق</button>
                  <button type="button" role="radio" aria-checked={signing.media === false} className={signing.media === false ? 'on' : ''} onClick={() => setSigning(s => ({ ...s, media: false }))}>لا أوافق</button>
                </div>
              </div>
              <div className="ph-pads">
                <SignaturePad label={`توقيع المستلم — ${receiver}`} onChange={(v) => setSigning(s => ({ ...s, ben: v }))} disabled={busy} />
                <SignaturePad label={`توقيع المسلِّم — ${h.employeeName || officer}`} hint={`يوقّع ${officer} هنا`} onChange={(v) => setSigning(s => ({ ...s, del: v }))} disabled={busy} />
              </div>
              <div className="tq-actions">
                <button type="button" className="tq-btn sm ok" disabled={busy || !signOk} onClick={sign}>{busy ? 'جارٍ الحفظ…' : '✓ اعتماد التوقيع والاستلام'}</button>
                <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={() => setSigning(null)}>إلغاء</button>
              </div>
            </div>
          )}

          {paper && (
            <div className="ph-sign">
              <ol className="ph-steps">
                <li><button type="button" className="tq-btn sm" onClick={() => printHtml(api, docUrl, 'جارٍ تجهيز نموذج الاستلام…')}>🖨 اطبع النموذج</button> — يوقّع المستلم في الصفحة الأولى ويؤشّر على الإقرارات.</li>
                <li>صوّر النموذج الموقّع أو امسحه ضوئيًا وارفعه:
                  <Uploader api={api} url={mode === 'manager' ? `${base}/files` : `${root}/mine/${id}/files`} files={paper.files} setFiles={(fn) => setPaper(p => ({ ...p, files: typeof fn === 'function' ? fn(p.files) : fn }))} multiple={false} accept="image/*,application/pdf" label="📎 رفع النسخة الموقّعة" disabled={busy} />
                </li>
                <li>
                  <span>{T('هل وافق على استخدام صور المشروع في الإعلام؟')} <small>(كما أشّر في النموذج)</small></span>
                  <div className="tq-seg" role="radiogroup" aria-label="موافقة الإعلام">
                    <button type="button" role="radio" aria-checked={paper.media === true} className={paper.media === true ? 'on' : ''} onClick={() => setPaper(p => ({ ...p, media: true }))}>وافق</button>
                    <button type="button" role="radio" aria-checked={paper.media === false} className={paper.media === false ? 'on' : ''} onClick={() => setPaper(p => ({ ...p, media: false }))}>لم يوافق</button>
                  </div>
                </li>
              </ol>
              <div className="tq-actions">
                <button type="button" className="tq-btn sm ok" disabled={busy || !paper.files.length} onClick={submitPaper}>{busy ? '…' : '✓ اعتماد النسخة الموقّعة'}</button>
                <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={() => setPaper(null)}>إلغاء</button>
              </div>
            </div>
          )}

          {(h.history || []).length > 1 && (
            <details className="ph-hist">
              <summary>سجل النموذج ({h.history.length})</summary>
              <ul>{h.history.map((x, i) => <li key={i}><b>{ACTION[x.action] || x.action}</b>{x.via ? ` (${x.via === 'digital' ? 'على الشاشة' : 'ورقيًا'})` : ''} — {x.by} · {fmt(x.at)}{x.reason ? <small> — {x.reason}</small> : null}</li>)}</ul>
            </details>
          )}
        </>
      )}
    </section>
  );
};

export default ProjectHandover;

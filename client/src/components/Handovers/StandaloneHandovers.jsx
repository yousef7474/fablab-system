import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import ProjectHandover from '../ProjectSupport/ProjectHandover';
import { download, printHtml } from '../ProjectSupport/ProjectFinance';
import '../Tasks/Tasks.css';
import '../ProjectSupport/SupportReviewBoard.css';
import '../ProjectSupport/FollowUpBoard.css';
import './StandaloneHandovers.css';

/**
 * «نماذج الاستلام المستقلة» — a handover form with no project or product
 * request behind it (a project from outside the platform).
 *   mode="employee": create one (what is handed over and to whom), fill
 *     the items and photos, have it signed on the screen or on paper.
 *   mode="manager": every form; sign it (optional), reopen it, print it.
 * Both: print the blank form, to fill in by hand.
 * The form itself is ProjectHandover (base /handovers).
 */
const BASE = '/handovers';
const BLANK = { title: '', itemType: 'project', description: '', refNo: '', name: '', nationalId: '', nationality: '', phone: '', email: '', city: '', entity: '' };
const errText = (err, fallback) => err?.response?.data?.messageAr || err?.response?.data?.message || fallback;
const fmt = (d) => (d ? new Date(String(d).length <= 10 ? `${d}T12:00:00` : d).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { year: 'numeric', month: 'short', day: 'numeric' }) : '—');
const what = (t) => (t === 'product' ? 'المنتج' : 'المشروع');

const pillOf = (r) => (r.status === 'signed'
  ? { cls: 'green', text: `✓ موقّع ${r.signedVia === 'digital' ? 'إلكترونيًا' : 'ورقيًا'}${r.managerSigned ? ' · وقّعه المدير' : ''}` }
  : { cls: 'amber', text: 'بانتظار توقيع المستلم' });

// ── What is handed over and to whom ──
const SubjectForm = ({ value, onChange, busy, onSave, onCancel, saveLabel }) => {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  const ok = value.title.trim().length >= 2 && value.name.trim().length >= 2;
  return (
    <div className="sh-form">
      <fieldset>
        <legend>{what(value.itemType)}</legend>
        <div className="tq-seg sh-span" role="radiogroup" aria-label="ما الذي يُسلَّم؟">
          <button type="button" role="radio" aria-checked={value.itemType === 'project'} className={value.itemType === 'project' ? 'on' : ''} onClick={() => onChange({ ...value, itemType: 'project' })}>مشروع</button>
          <button type="button" role="radio" aria-checked={value.itemType === 'product'} className={value.itemType === 'product' ? 'on' : ''} onClick={() => onChange({ ...value, itemType: 'product' })}>منتج</button>
        </div>
        <label className="pf-f sh-wide">اسم {what(value.itemType)} <i>*</i><input className="tq-in" value={value.title} maxLength={250} onChange={set('title')} /></label>
        <label className="pf-f">الرقم المرجعي <small>(اختياري)</small><input className="tq-in" dir="ltr" value={value.refNo} maxLength={40} onChange={set('refNo')} placeholder="رقم عقد أو طلب خارجي" /></label>
        <label className="pf-f sh-span">وصف مختصر <small>(اختياري — يُطبع في النموذج)</small><input className="tq-in" value={value.description} maxLength={600} onChange={set('description')} /></label>
      </fieldset>
      <fieldset>
        <legend>المستفيد (المستلم)</legend>
        <label className="pf-f">الاسم <i>*</i><input className="tq-in" value={value.name} maxLength={200} onChange={set('name')} /></label>
        <label className="pf-f">الجهة <small>(إن وُجدت)</small><input className="tq-in" value={value.entity} maxLength={200} onChange={set('entity')} /></label>
        <label className="pf-f">رقم الهوية / الإقامة<input className="tq-in" dir="ltr" inputMode="numeric" maxLength={10} value={value.nationalId} onChange={set('nationalId')} /></label>
        <label className="pf-f">الجنسية<input className="tq-in" value={value.nationality} maxLength={60} onChange={set('nationality')} /></label>
        <label className="pf-f">رقم الجوال<input className="tq-in" dir="ltr" inputMode="tel" maxLength={20} value={value.phone} onChange={set('phone')} /></label>
        <label className="pf-f">البريد الإلكتروني<input className="tq-in" dir="ltr" type="email" maxLength={200} value={value.email} onChange={set('email')} /></label>
        <label className="pf-f">المدينة<input className="tq-in" maxLength={100} value={value.city} onChange={set('city')} /></label>
      </fieldset>
      <div className="tq-actions">
        <button type="button" className="tq-btn sm primary" disabled={busy || !ok} onClick={onSave}>{busy ? 'جارٍ الحفظ…' : saveLabel}</button>
        <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={onCancel}>إلغاء</button>
        {!ok && <small className="fu-hint">اسم {what(value.itemType)} واسم المستفيد مطلوبان.</small>}
      </div>
    </div>
  );
};

// ── One form: its subject, then the handover form itself ──
const Detail = ({ api, mode, id, onBack, onChanged }) => {
  const side = mode === 'manager' ? 'admin' : 'mine';
  const [d, setD] = useState(null);
  const [edit, setEdit] = useState(null);
  const [askDel, setAskDel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stamp, setStamp] = useState(0);
  const load = useCallback(async () => {
    try { const { data } = await api.get(`${BASE}/${side}/${id}/subject`); setD(data); } catch (err) { toast.error(errText(err, 'تعذّر تحميل النموذج')); }
  }, [api, side, id]);
  useEffect(() => { load(); }, [load]);
  if (!d) return <div className="tq-empty">جارٍ التحميل…</div>;
  const s = d.subject || {};
  const draft = d.status === 'draft';
  const canEdit = mode === 'employee' && draft;

  const save = async () => {
    setBusy(true);
    try {
      const { data } = await api.put(`${BASE}/mine/${id}/subject`, edit);
      toast.success(data.messageAr || 'حُفظ');
      setD(data); setEdit(null); setStamp(x => x + 1); onChanged?.();
    } catch (err) { toast.error(errText(err, 'تعذّر الحفظ')); }
    setBusy(false);
  };
  const remove = async () => {
    setBusy(true);
    try {
      const { data } = await api.delete(`${BASE}/mine/${id}`);
      toast.success(data.messageAr || 'حُذف');
      onBack();
    } catch (err) { toast.error(errText(err, 'تعذّر الحذف')); setBusy(false); }
  };

  return (
    <div className="sh-detail">
      <button type="button" className="tq-btn sm ghost" onClick={onBack}>→ رجوع للقائمة</button>
      <h3 className="fu-title">{s.title || 'نموذج استلام'} <span className="psb-no" dir="ltr">{d.number}</span></h3>

      <section className="pp-box" aria-labelledby="sh-subj-h">
        <div className="pf-head">
          <h4 id="sh-subj-h">📋 بيانات {what(s.itemType)} والمستفيد</h4>
          {canEdit && !edit && <button type="button" className="tq-btn sm" onClick={() => setEdit({ ...BLANK, ...Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v ?? ''])) })}>✎ تعديل</button>}
        </div>
        {edit ? (
          <SubjectForm value={edit} onChange={setEdit} busy={busy} onSave={save} onCancel={() => setEdit(null)} saveLabel="حفظ" />
        ) : (
          <dl className="ph-facts">
            <div><dt>{what(s.itemType)}</dt><dd>{s.title || '—'}{s.refNo ? <small dir="ltr"> · {s.refNo}</small> : null}{s.description ? <small> — {s.description}</small> : null}</dd></div>
            <div><dt>المستفيد</dt><dd>{s.name || '—'}{s.entity ? <small> — {s.entity}</small> : null}</dd></div>
            <div><dt>الجوال / الهوية</dt><dd dir="ltr">{[s.phone, s.nationalId].filter(Boolean).join(' · ') || '—'}</dd></div>
            <div><dt>البريد / المدينة</dt><dd>{[s.email, s.city, s.nationality].filter(Boolean).join(' · ') || '—'}</dd></div>
            {mode === 'manager' && <div><dt>أنشأه</dt><dd>{d.employeeName || '—'} <small>· {fmt(d.createdAt)}</small></dd></div>}
          </dl>
        )}
        {mode === 'employee' && !draft && <p className="ph-muted">النموذج موقّع ومقفل — لتعديل البيانات يعيد المدير فتحه.</p>}
        {canEdit && !edit && (
          askDel ? (
            <div className="tq-actions">
              <span className="sh-ask">حذف مسودة النموذج {d.number} وصورها؟ لا يمكن التراجع.</span>
              <button type="button" className="tq-btn sm danger" disabled={busy} onClick={remove}>{busy ? '…' : 'نعم، احذف'}</button>
              <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={() => setAskDel(false)}>إلغاء</button>
            </div>
          ) : <button type="button" className="tq-link sh-del" onClick={() => setAskDel(true)}>🗑 حذف المسودة</button>
        )}
      </section>

      <ProjectHandover api={api} mode={mode === 'manager' ? 'manager' : 'employee'} id={id} base={BASE} st={stamp}
        onChanged={() => { load(); onChanged?.(); }} />
    </div>
  );
};

const StandaloneHandovers = ({ api, mode = 'employee', theme, onCount }) => {
  const side = mode === 'manager' ? 'admin' : 'mine';
  const [rows, setRows] = useState(null);
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState(null);
  const [creating, setCreating] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`${BASE}/${side}`);
      setRows(data.items || []);
      if (mode === 'manager') onCount?.(data.counts?.unseen || 0);
    } catch (err) { setRows([]); toast.error(errText(err, 'تعذّر تحميل نماذج الاستلام')); }
  }, [api, side, mode, onCount]);
  useEffect(() => { load(); }, [load]);

  const counts = useMemo(() => {
    const r = rows || [];
    return { all: r.length, draft: r.filter(x => x.status === 'draft').length, signed: r.filter(x => x.status === 'signed').length, unseen: r.filter(x => x.unseen).length };
  }, [rows]);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (rows || [])
      .filter(r => filter === 'all' || (filter === 'unseen' ? r.unseen : r.status === filter))
      .filter(r => !s || [r.title, r.number, r.beneficiary, r.receiver, r.entity, r.refNo, r.employeeName].some(v => String(v || '').toLowerCase().includes(s)));
  }, [rows, filter, q]);

  const create = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`${BASE}/mine`, creating);
      toast.success(data.messageAr || 'أُنشئ النموذج');
      setCreating(null);
      await load();
      setOpenId(data.id);
    } catch (err) { toast.error(errText(err, 'تعذّر إنشاء النموذج')); }
    setBusy(false);
  };
  const blankUrl = `${BASE}/${side}/blank`;
  const filters = [
    { key: 'all', label: 'الكل' },
    { key: 'draft', label: 'بانتظار التوقيع', dot: 'amber' },
    { key: 'signed', label: 'موقّعة', dot: 'green' },
    ...(mode === 'manager' ? [{ key: 'unseen', label: 'جديدة لم تفتحها', dot: 'red' }] : [])
  ];

  return (
    <div className="tq psb fu sh" data-theme={theme} dir="rtl">
      <div className="tq-head">
        <div>
          <h2>✍ نماذج الاستلام المستقلة</h2>
          <p>{mode === 'manager'
            ? 'نماذج استلام لمشاريع ومنتجات من خارج طلبات المنصة: ينشئها الموظفون ويوقّعها المستلم على الشاشة أو ورقيًا. افتح النموذج للاطلاع عليه وطباعته، ويمكنك توقيعه بصفتك المدير أو إعادة فتحه للتعديل.'
            : 'لتسليم مشروع أو منتج ليس له طلب في المنصة: أنشئ النموذج واكتب بيانات المستفيد، ثم أكمل كشف الاستلام والصور، ويوقّع المستلم على الشاشة أو على النسخة المطبوعة. ولطباعة نموذج فارغ يُعبّأ بالقلم استخدم «نموذج فارغ».'}</p>
        </div>
        <div className="tq-actions">
          {mode === 'employee' && !openId && !creating && <button type="button" className="tq-btn sm primary" onClick={() => setCreating({ ...BLANK })}>＋ نموذج استلام جديد</button>}
          <button type="button" className="tq-btn sm" onClick={() => printHtml(api, blankUrl, 'جارٍ تجهيز النموذج الفارغ…')}>🖨 نموذج فارغ</button>
          <button type="button" className="tq-btn sm ghost" onClick={() => download(api, `${blankUrl}?format=pdf`, 'نموذج استلام مشروع (فارغ).pdf')}>⬇ PDF فارغ</button>
        </div>
      </div>

      {openId ? (
        <Detail api={api} mode={mode} id={openId} onBack={() => { setOpenId(null); load(); }} onChanged={load} />
      ) : creating ? (
        <section className="pp-box" aria-labelledby="sh-new-h">
          <div className="pf-head"><h4 id="sh-new-h">＋ نموذج استلام جديد</h4></div>
          <p className="ph-muted">اكتب ما يُسلَّم ولمن — بعد الإنشاء تكمل كشف الاستلام والصور ثم التوقيع.</p>
          <SubjectForm value={creating} onChange={setCreating} busy={busy} onSave={create} onCancel={() => setCreating(null)} saveLabel="إنشاء النموذج" />
        </section>
      ) : !rows ? (
        <div className="tq-empty">جارٍ التحميل…</div>
      ) : (
        <>
          <div className="tq-sum" role="tablist" aria-label="حالة النموذج">
            {filters.map(f => (
              <button type="button" key={f.key} role="tab" aria-selected={filter === f.key} className={filter === f.key ? 'on' : ''} onClick={() => setFilter(f.key)}>
                {f.dot && <i className={`tq-dot-${f.dot}`} />}{f.label} <b>{counts[f.key] || 0}</b>
              </button>
            ))}
            <input className="tq-in" style={{ marginInlineStart: 'auto', minWidth: 200 }} placeholder="بحث بالمشروع أو المستفيد أو الرقم…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث في نماذج الاستلام" />
          </div>
          {shown.length ? (
            <div className="tq-list">
              {shown.map(r => {
                const pill = pillOf(r);
                return (
                  <article key={r.id} className={`tq-card psb-card fu-card sh-card is-${r.status}`}>
                    <div className="tq-card-top">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <h4>{r.title || 'نموذج استلام'}</h4>
                        <div className="tq-meta">
                          <span className="psb-no" dir="ltr">{r.number}</span>
                          <span>{r.itemType === 'product' ? '🧩 منتج' : '📦 مشروع'}</span>
                          <span>👤 {r.beneficiary || '—'}{r.entity ? ` — ${r.entity}` : ''}</span>
                          {mode === 'manager' && <span>🧭 {r.employeeName || '—'}</span>}
                          <span>📅 {fmt(r.status === 'signed' ? r.signedAt : r.handoverDate)}</span>
                          <span>{r.items} {r.items === 1 ? 'بند' : 'بنود'}</span>
                        </div>
                      </div>
                      <div className="fu-pills">
                        {r.unseen && mode === 'manager' && <span className="tq-pill red">جديد</span>}
                        <span className={`tq-pill ${pill.cls}`}>{pill.text}</span>
                      </div>
                    </div>
                    <div className="tq-actions">
                      <button type="button" className="tq-btn sm" onClick={() => setOpenId(r.id)}>{mode === 'employee' && r.status === 'draft' ? 'متابعة النموذج' : 'فتح النموذج'}</button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="tq-empty">{(rows || []).length ? 'لا توجد نماذج بهذا التصنيف' : mode === 'manager' ? 'لم يُنشئ الموظفون نماذج استلام مستقلة بعد' : 'لا توجد نماذج بعد — أنشئ أول نموذج استلام.'}</div>
          )}
        </>
      )}
    </div>
  );
};

export default StandaloneHandovers;

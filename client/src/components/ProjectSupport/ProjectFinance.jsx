import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import './ProjectFinance.css';

/**
 * «المالية والفواتير» of a supported project under execution — inside the
 * follow-up detail, for the officer (mode="employee") and the manager.
 *
 *   • «نموذج طلب مالي» (PFR-####): what the project needs to buy, line by
 *     line (electronic parts, filament, external materials, tools,
 *     services…). The officer sends it to the manager, who approves it (and
 *     prints / signs it), returns it for changes or rejects it. The parts are
 *     ordered only after approval; the signed copy can be uploaded back.
 *   • «الفواتير»: every invoice paid, with its file, linked to the approved
 *     request it was spent from — over-spending is flagged.
 *   • The budget strip (planned / approved / spent / remaining) and the
 *     project's full file (printable report / PDF).
 *
 * API: /project-followups/{mine|admin}/:id/finance…, …/invoices, …/report.
 */

const BASE = '/project-followups';
const errText = (err, fallback) => err?.response?.data?.messageAr || err?.response?.data?.message || fallback;
const fmt = (d) => (d ? new Date(String(d).length <= 10 ? `${d}T12:00:00` : d).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { year: 'numeric', month: 'short', day: 'numeric' }) : '');
const sar = (n) => `${Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })} ر.س`;
const bytes = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`);
const today = () => new Date().toISOString().slice(0, 10);
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const uid = () => Math.random().toString(36).slice(2, 9);

export const CATS = {
  electronics: '🔌 قطع إلكترونية',
  filament: '🧵 فيلمنت وخامات الطباعة',
  materials: '🪵 مواد وخامات خارجية',
  tools: '🛠 أدوات ومعدات',
  services: '🏭 خدمات خارجية',
  shipping: '🚚 شحن وتوصيل',
  other: '📦 أخرى'
};
const PURCHASE = {
  direct: 'شراء مباشر من محل',
  online: 'شراء إلكتروني (متجر / موقع)',
  supplier: 'عرض سعر من مورد',
  petty_cash: 'عهدة / سلفة نقدية',
  other: 'أخرى'
};
const VAT = {
  included: 'الأسعار شاملة الضريبة',
  excluded: 'تُضاف ضريبة 15%',
  none: 'بدون ضريبة'
};
const STATUS = {
  draft: { tone: 'gray', text: 'مسودة' },
  submitted: { tone: 'amber', text: 'بانتظار اعتماد المدير' },
  approved: { tone: 'green', text: '✓ معتمد' },
  returned: { tone: 'blue', text: 'مُعاد للتعديل' },
  rejected: { tone: 'red', text: 'غير معتمد' }
};
const ACTION = { created: 'أُنشئت المسودة', submitted: 'أُرسل للمدير', resubmitted: 'أُعيد إرساله بعد التعديل', approved: 'اعتُمد', returned: 'أُعيد للتعديل', rejected: 'رُفض', ordered: 'طُلبت القطع', signed: 'رُفعت النسخة الموقّعة' };

const totalsOf = (items, vatMode) => {
  const subtotal = r2(items.reduce((a, it) => a + (Number(it.qty) || 0) * (Number(it.unitPrice) || 0), 0));
  if (vatMode === 'excluded') { const vat = r2(subtotal * 0.15); return { subtotal, vat, total: r2(subtotal + vat) }; }
  if (vatMode === 'included') return { subtotal, vat: r2(subtotal - subtotal / 1.15), total: subtotal };
  return { subtotal, vat: 0, total: subtotal };
};
const blankItem = () => ({ id: uid(), category: 'electronics', name: '', spec: '', qty: 1, unit: 'قطعة', unitPrice: '', supplier: '', link: '' });

export const download = async (api, url, name) => {
  try {
    const { data } = await api.get(url, { responseType: 'blob' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(data);
    a.download = name || 'file';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch (err) { toast.error(errText(err, 'تعذّر تنزيل الملف')); }
};
// The printable document opens in a new tab and starts printing (the tab is
// opened inside the click so popup blockers allow it).
export const printHtml = async (api, url, waitText) => {
  const w = window.open('', '_blank');
  if (w) w.document.write(`<p dir="rtl" style="font-family:sans-serif;padding:24px">${waitText}</p>`);
  try {
    const { data } = await api.get(url, { responseType: 'text' });
    if (!w) return;
    w.document.open(); w.document.write(data); w.document.close();
    setTimeout(() => { try { w.focus(); w.print(); } catch { /* print from the tab */ } }, 900);
  } catch (err) {
    if (w) w.close();
    toast.error(errText(err, 'تعذّر تجهيز المستند'));
  }
};

// Upload at once (raw body); attached when the form is saved.
export const Uploader = ({ api, url, files, setFiles, disabled, label = '📎 إرفاق ملف', accept, multiple = true }) => {
  const [busy, setBusy] = useState(0);
  const pick = async (e) => {
    const list = Array.from(e.target.files || []);
    e.target.value = '';
    for (const file of list) {
      if (file.size > 25 * 1048576) { toast.error(`«${file.name}» أكبر من 25 MB`); continue; }
      setBusy(n => n + 1);
      try {
        const { data } = await api.post(url, file, { headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name), 'X-File-Type': file.type || 'application/octet-stream' } });
        setFiles(fs => (multiple ? [...fs, data] : [data]));
      } catch (err) { toast.error(errText(err, `تعذّر رفع «${file.name}»`)); }
      setBusy(n => n - 1);
    }
  };
  return (
    <div className="fu-files-pick">
      <label className={`tq-btn sm ${disabled ? 'is-off' : ''}`}>
        {label}
        <input type="file" hidden multiple={multiple} accept={accept} disabled={disabled} onChange={pick} />
      </label>
      {busy > 0 && <small>جارٍ الرفع…</small>}
      {files.map(f => (
        <span key={f.fileId} className="fu-chip">{f.name} <small dir="ltr">{bytes(f.size)}</small>
          <button type="button" aria-label={`إزالة ${f.name}`} onClick={() => setFiles(fs => fs.filter(x => x.fileId !== f.fileId))}>✕</button>
        </span>
      ))}
    </div>
  );
};

// ── The budget strip ──
const Budget = ({ s }) => {
  const base = s.approved || s.planned || 0;
  const pct = base > 0 ? Math.min(100, Math.round((s.spent / base) * 100)) : 0;
  const over = base > 0 && s.spent > base + 0.009;
  return (
    <div className="pf-budget">
      <div className="pf-kpis">
        <div><small>المخطط في الخطة</small><b>{s.planned ? sar(s.planned) : '—'}</b></div>
        <div className="is-approved"><small>المعتمد ({s.counts.approved} {s.counts.approved === 1 ? 'طلب' : 'طلبات'})</small><b>{sar(s.approved)}</b></div>
        <div className={over ? 'is-over' : 'is-spent'}><small>المصروف ({s.counts.invoices} {s.counts.invoices === 1 ? 'فاتورة' : 'فواتير'})</small><b>{sar(s.spent)}</b></div>
        <div className={s.remaining < 0 ? 'is-over' : ''}><small>{s.remaining < 0 ? 'تجاوز المعتمد' : 'المتبقي من المعتمد'}</small><b>{sar(Math.abs(s.remaining))}</b></div>
        {s.pending > 0 && <div className="is-pending"><small>بانتظار الاعتماد ({s.counts.pending})</small><b>{sar(s.pending)}</b></div>}
      </div>
      {base > 0 && (
        <div className="pf-meter" role="img" aria-label={`صُرف ${pct}% من ${s.approved ? 'المعتمد' : 'المخطط'}`}>
          <i className={over ? 'over' : ''} style={{ width: `${pct}%` }} />
        </div>
      )}
      {s.overApproved && <div className="tq-note amber">⚠ تجاوز المصروف الفعلي المبلغ المعتمد بمقدار {sar(s.spent - s.approved)}.</div>}
      {!s.overApproved && s.overPlan && <div className="tq-note amber">⚠ تجاوز المصروف الميزانية المخططة في الخطة ({sar(s.planned)}).</div>}
    </div>
  );
};

// ── «نموذج طلب مالي» — the editor ──
const RequestEditor = ({ draft, setDraft, busy, onSave, onCancel, summary }) => {
  const t = totalsOf(draft.items, draft.vatMode);
  const setItem = (id, patch) => setDraft(d => ({ ...d, items: d.items.map(it => (it.id === id ? { ...it, ...patch } : it)) }));
  const after = r2((summary?.approved || 0) + t.total);
  return (
    <section className="pf-editor psb-decide" aria-labelledby="pf-ed-h">
      <h4 id="pf-ed-h">🧾 {draft.financeId ? `تعديل الطلب المالي ${draft.number}` : 'نموذج طلب مالي جديد'}</h4>
      {draft.decisionNote && draft.status === 'returned' && <div className="tq-note blue"><b>المطلوب تعديله: </b>{draft.decisionNote}</div>}
      <label className="fu-field"><span>عنوان الطلب <small>(اختياري) — مثال: محركات وفيلمنت المرحلة الثانية</small></span>
        <input className="tq-in" value={draft.title} maxLength={300} onChange={(e) => setDraft(d => ({ ...d, title: e.target.value }))} />
      </label>

      <div className="pf-items">
        <div className="pf-items-h"><b>البنود المطلوبة</b><small>{draft.items.length} {draft.items.length === 1 ? 'بند' : 'بنود'}</small></div>
        {draft.items.map((it, i) => (
          <div key={it.id} className="pf-item">
            <span className="pp-n" aria-hidden="true">{i + 1}</span>
            <div className="pf-item-grid">
              <label className="pf-f cat"><span>الفئة</span>
                <select className="tq-in" value={it.category} onChange={(e) => setItem(it.id, { category: e.target.value })}>
                  {Object.entries(CATS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label className="pf-f name"><span>البند <i>*</i></span>
                <input className="tq-in" value={it.name} maxLength={300} placeholder="مثال: محرك سيرفو MG996R" onChange={(e) => setItem(it.id, { name: e.target.value })} />
              </label>
              <label className="pf-f spec"><span>المواصفات</span>
                <input className="tq-in" value={it.spec} maxLength={500} placeholder="المقاس، اللون، الموديل…" onChange={(e) => setItem(it.id, { spec: e.target.value })} />
              </label>
              <label className="pf-f qty"><span>الكمية <i>*</i></span>
                <input className="tq-in" type="number" min={0} step="any" dir="ltr" value={it.qty} onChange={(e) => setItem(it.id, { qty: e.target.value })} />
              </label>
              <label className="pf-f unit"><span>الوحدة</span>
                <input className="tq-in" value={it.unit} maxLength={30} list="pf-units" onChange={(e) => setItem(it.id, { unit: e.target.value })} />
              </label>
              <label className="pf-f price"><span>سعر الوحدة <i>*</i></span>
                <input className="tq-in" type="number" min={0} step="any" dir="ltr" value={it.unitPrice} onChange={(e) => setItem(it.id, { unitPrice: e.target.value })} />
              </label>
              <label className="pf-f sup"><span>المورد / المحل</span>
                <input className="tq-in" value={it.supplier} maxLength={200} onChange={(e) => setItem(it.id, { supplier: e.target.value })} />
              </label>
              <label className="pf-f link"><span>رابط المنتج</span>
                <input className="tq-in" dir="ltr" value={it.link} maxLength={500} placeholder="https://" onChange={(e) => setItem(it.id, { link: e.target.value })} />
              </label>
            </div>
            <div className="pf-item-end">
              <b dir="ltr">{sar((Number(it.qty) || 0) * (Number(it.unitPrice) || 0))}</b>
              {draft.items.length > 1 && <button type="button" className="tq-link" aria-label={`حذف البند ${i + 1}`} onClick={() => setDraft(d => ({ ...d, items: d.items.filter(x => x.id !== it.id) }))}>حذف</button>}
            </div>
          </div>
        ))}
        <datalist id="pf-units">{['قطعة', 'بكرة', 'كغ', 'متر', 'لوح', 'علبة', 'طقم', 'خدمة', 'ساعة'].map(u => <option key={u} value={u} />)}</datalist>
        <button type="button" className="tq-btn sm" onClick={() => setDraft(d => ({ ...d, items: [...d.items, blankItem()] }))}>＋ إضافة بند</button>
      </div>

      <div className="pf-row">
        <div className="pf-seg" role="radiogroup" aria-label="الضريبة">
          {Object.entries(VAT).map(([k, v]) => (
            <button key={k} type="button" role="radio" aria-checked={draft.vatMode === k} className={draft.vatMode === k ? 'is-on' : ''} onClick={() => setDraft(d => ({ ...d, vatMode: k }))}>{v}</button>
          ))}
        </div>
        <div className="pf-totals">
          <span>المجموع <b dir="ltr">{sar(t.subtotal)}</b></span>
          {draft.vatMode !== 'none' && <span>{draft.vatMode === 'included' ? 'منها الضريبة' : 'الضريبة'} <b dir="ltr">{sar(t.vat)}</b></span>}
          <span className="grand">الإجمالي <b dir="ltr">{sar(t.total)}</b></span>
        </div>
      </div>
      {summary && (summary.planned > 0 || summary.approved > 0) && (
        <small className="fu-hint">بعد هذا الطلب يصبح المعتمد للمشروع {sar(after)}{summary.planned ? ` من الميزانية المخططة ${sar(summary.planned)}` : ''}{summary.planned && after > summary.planned ? ' — يتجاوز الخطة' : ''}.</small>
      )}

      <label className="fu-field"><span>الغرض من الطلب وحاجة المشروع إليه <i>*</i></span>
        <textarea className="tq-in" rows={3} value={draft.purpose} onChange={(e) => setDraft(d => ({ ...d, purpose: e.target.value }))} placeholder="لأي خطوة من الخطة، ولماذا هذه الكميات، وهل توجد بدائل…" />
      </label>
      <div className="fu-two">
        <label className="fu-field"><span>تاريخ الحاجة</span><input type="date" className="tq-in" value={draft.neededBy || ''} min={today()} onChange={(e) => setDraft(d => ({ ...d, neededBy: e.target.value }))} /></label>
        <label className="fu-field"><span>طريقة الشراء</span>
          <select className="tq-in" value={draft.purchaseMethod || ''} onChange={(e) => setDraft(d => ({ ...d, purchaseMethod: e.target.value }))}>
            <option value="">—</option>
            {Object.entries(PURCHASE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
      </div>
      <div className="tq-actions">
        <button type="button" className="tq-btn sm ok" disabled={busy} onClick={() => onSave(true)}>{busy ? 'جارٍ الإرسال…' : '📤 إرسال للمدير للاعتماد'}</button>
        <button type="button" className="tq-btn sm" disabled={busy} onClick={() => onSave(false)}>حفظ مسودة</button>
        <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={onCancel}>إلغاء</button>
      </div>
    </section>
  );
};

// ── «الفواتير» — the form ──
const InvoiceForm = ({ api, id, root = BASE, fileName = 'ملف المشروع', inv, setInv, busy, approved, perRequest, onSave, onCancel }) => (
  <section className="psb-decide pf-editor" aria-labelledby="pf-inv-h">
    <h4 id="pf-inv-h">🧾 إضافة فاتورة</h4>
    <div className="pf-inv-grid">
      <label className="fu-field"><span>المورد / المحل <i>*</i></span><input className="tq-in" value={inv.vendor} maxLength={200} onChange={(e) => setInv(v => ({ ...v, vendor: e.target.value }))} /></label>
      <label className="fu-field"><span>رقم الفاتورة</span><input className="tq-in" dir="ltr" value={inv.invoiceNumber} maxLength={100} onChange={(e) => setInv(v => ({ ...v, invoiceNumber: e.target.value }))} /></label>
      <label className="fu-field"><span>تاريخ الفاتورة <i>*</i></span><input type="date" className="tq-in" value={inv.invoiceDate} max={today()} onChange={(e) => setInv(v => ({ ...v, invoiceDate: e.target.value }))} /></label>
      <label className="fu-field"><span>المبلغ المدفوع شامل الضريبة <i>*</i></span><input type="number" min={0} step="any" dir="ltr" className="tq-in" value={inv.amount} onChange={(e) => setInv(v => ({ ...v, amount: e.target.value }))} /></label>
      <label className="fu-field"><span>منها الضريبة</span><input type="number" min={0} step="any" dir="ltr" className="tq-in" value={inv.vatAmount} onChange={(e) => setInv(v => ({ ...v, vatAmount: e.target.value }))} /></label>
      <label className="fu-field"><span>الفئة</span>
        <select className="tq-in" value={inv.category} onChange={(e) => setInv(v => ({ ...v, category: e.target.value }))}>
          {Object.entries(CATS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
    </div>
    <label className="fu-field"><span>من أي طلب مالي معتمد؟</span>
      <select className="tq-in" value={inv.financeId} onChange={(e) => setInv(v => ({ ...v, financeId: e.target.value }))}>
        <option value="">— غير مرتبطة بطلب —</option>
        {approved.map(f => {
          const p = perRequest.find(x => x.financeId === f.financeId);
          return <option key={f.financeId} value={f.financeId}>{f.number}{f.title ? ` — ${f.title}` : ''} · المعتمد {sar(f.total)} · المتبقي {sar((p?.approved || f.total) - (p?.spent || 0))}</option>;
        })}
      </select>
    </label>
    <label className="fu-field"><span>الوصف</span><input className="tq-in" value={inv.description} maxLength={2000} placeholder="ما الذي اشتُري بهذه الفاتورة" onChange={(e) => setInv(v => ({ ...v, description: e.target.value }))} /></label>
    <small className="fu-hint">أرفق <b>صورة الفاتورة أو ملفها PDF</b> (مطلوب) — تظهر في {fileName} النهائي.</small>
    <Uploader api={api} url={`${root}/mine/${id}/files`} files={inv.files} setFiles={(fn) => setInv(v => ({ ...v, files: typeof fn === 'function' ? fn(v.files) : fn }))} disabled={busy} label="📎 إرفاق الفاتورة" accept="image/*,application/pdf" />
    <div className="tq-actions">
      <button type="button" className="tq-btn sm ok" disabled={busy || !inv.vendor.trim() || !(Number(inv.amount) > 0) || !inv.invoiceDate || !inv.files.length} onClick={onSave}>{busy ? 'جارٍ الحفظ…' : 'حفظ الفاتورة'}</button>
      <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={onCancel}>إلغاء</button>
    </div>
  </section>
);

// ── One financial request ──
const RequestCard = ({ api, mode, base, fileBase, f, per, canEdit, busy, open, onToggle, onEdit, onDelete, onOrdered, onDecide, onSigned }) => {
  const st = STATUS[f.status] || STATUS.draft;
  const [decide, setDecide] = useState(null); // { decision, note }
  const [signed, setSigned] = useState([]);
  const docUrl = `${base}/finance/${f.financeId}/document`;
  return (
    <article className={`pf-req st-${f.status} ${open ? 'is-open' : ''}`}>
      <button type="button" className="pf-req-head" aria-expanded={open} onClick={onToggle}>
        <span className="pf-no" dir="ltr">{f.number}</span>
        <span className="pf-req-title"><b>{f.title || f.items.map(i => i.name).filter(Boolean).slice(0, 3).join('، ') || 'طلب مالي'}</b>
          <small>{f.items.length} {f.items.length === 1 ? 'بند' : 'بنود'} · {fmt(f.submittedAt || f.createdAt)}{f.employeeName && mode === 'manager' ? ` · ${f.employeeName}` : ''}</small></span>
        <span className={`tq-pill ${st.tone}`}>{st.text}</span>
        {f.orderedAt && <span className="tq-pill outline">🛒 طُلبت</span>}
        {f.signedFileId && <span className="tq-pill outline">✍ موقّع</span>}
        <b className="pf-amt" dir="ltr">{sar(f.total)}</b>
      </button>
      {open && (
        <div className="pf-req-body">
          <div className="pf-table-wrap">
            <table className="pf-table">
              <thead><tr><th>#</th><th>البند</th><th>الفئة</th><th>الكمية</th><th>سعر الوحدة</th><th>الإجمالي</th></tr></thead>
              <tbody>{f.items.map((it, i) => (
                <tr key={it.id || i}><td>{i + 1}</td>
                  <td><b>{it.name}</b>{it.spec && <small> — {it.spec}</small>}{(it.supplier || it.link) && <div className="pf-sup">{it.supplier}{it.link && <> {it.supplier ? '· ' : ''}<a href={it.link} target="_blank" rel="noopener noreferrer">الرابط ↗</a></>}</div>}</td>
                  <td>{CATS[it.category] || CATS.other}</td><td dir="ltr">{it.qty} {it.unit}</td><td dir="ltr">{sar(it.unitPrice)}</td><td dir="ltr">{sar(it.qty * it.unitPrice)}</td></tr>
              ))}</tbody>
              <tfoot>
                {f.vatMode !== 'none' && <tr><td colSpan={5}>{f.vatMode === 'included' ? 'منها ضريبة القيمة المضافة' : 'ضريبة القيمة المضافة 15%'}</td><td dir="ltr">{sar(f.vat)}</td></tr>}
                <tr><td colSpan={5}>الإجمالي</td><td dir="ltr">{sar(f.total)}</td></tr>
              </tfoot>
            </table>
          </div>
          <div className="pf-facts">
            {f.purpose && <p><b>الغرض: </b>{f.purpose}</p>}
            {f.neededBy && <p><b>تاريخ الحاجة: </b>{fmt(f.neededBy)}</p>}
            {f.purchaseMethod && <p><b>طريقة الشراء: </b>{PURCHASE[f.purchaseMethod]}</p>}
            {per && <p><b>المصروف منه بالفواتير: </b><span dir="ltr">{sar(per.spent)}</span> من <span dir="ltr">{sar(per.approved)}</span>{per.over && <span className="tq-pill red">تجاوز</span>}</p>}
          </div>
          {f.decisionNote && <div className={`tq-note ${f.status === 'approved' ? 'green' : f.status === 'rejected' ? 'red' : 'blue'}`}><b>{f.status === 'approved' ? 'ملاحظة المدير' : f.status === 'rejected' ? 'سبب الرفض' : 'المطلوب تعديله'}{f.decidedBy ? ` (${f.decidedBy})` : ''}: </b>{f.decisionNote}</div>}
          {f.status === 'approved' && !f.orderedAt && mode === 'employee' && <div className="tq-note green">✓ اعتمده {f.decidedBy} — يمكنك الآن طلب القطع، ثم أضف فواتيرها في «الفواتير».</div>}

          <div className="fu-actions">
            <button type="button" className="tq-btn sm" onClick={() => printHtml(api, docUrl, 'جارٍ تجهيز نموذج الطلب المالي للطباعة…')}>🖨 طباعة النموذج للتوقيع</button>
            <button type="button" className="tq-btn sm ghost" onClick={() => download(api, `${docUrl}?format=pdf`, `${f.number}.pdf`)}>⬇ PDF</button>
            {f.signedFileId && <button type="button" className="tq-btn sm ghost" onClick={() => download(api, `${fileBase}/${f.signedFileId}`, `${f.number}-موقع`)}>✍ النسخة الموقّعة</button>}
            {mode === 'employee' && canEdit && ['draft', 'returned'].includes(f.status) && <button type="button" className="tq-btn sm primary" onClick={onEdit}>✎ {f.status === 'returned' ? 'تعديل وإعادة الإرسال' : 'تعديل وإرسال'}</button>}
            {mode === 'employee' && canEdit && f.status === 'draft' && <button type="button" className="tq-btn sm danger" disabled={busy} onClick={onDelete}>حذف المسودة</button>}
            {mode === 'employee' && f.status === 'approved' && !f.orderedAt && <button type="button" className="tq-btn sm ok" disabled={busy} onClick={onOrdered}>🛒 تم طلب القطع</button>}
            {mode === 'manager' && f.status === 'submitted' && !decide && <>
              <button type="button" className="tq-btn sm ok" onClick={() => setDecide({ decision: 'approve', note: '' })}>✓ اعتماد</button>
              <button type="button" className="tq-btn sm blue" onClick={() => setDecide({ decision: 'return', note: '' })}>↩ إعادة للتعديل</button>
              <button type="button" className="tq-btn sm danger" onClick={() => setDecide({ decision: 'reject', note: '' })}>رفض</button>
            </>}
          </div>
          {decide && (
            <div className={`psb-decide ${decide.decision === 'approve' ? 'approved' : decide.decision === 'reject' ? 'rejected' : ''}`}>
              <label htmlFor={`pf-d-${f.financeId}`}>{decide.decision === 'approve' ? 'ملاحظة مع الاعتماد (اختياري)' : decide.decision === 'return' ? 'ما المطلوب تعديله' : 'سبب الرفض'} {decide.decision !== 'approve' && <i>*</i>}</label>
              <textarea id={`pf-d-${f.financeId}`} className="tq-in" rows={2} autoFocus value={decide.note} onChange={(e) => setDecide(d => ({ ...d, note: e.target.value }))} placeholder={decide.decision === 'approve' ? 'مثال: اشترِ من المحل المحلي، احتفظ بالفاتورة الضريبية…' : ''} />
              <div className="tq-actions">
                <button type="button" className={`tq-btn sm ${decide.decision === 'approve' ? 'ok' : decide.decision === 'reject' ? 'danger' : 'blue'}`} disabled={busy || (decide.decision !== 'approve' && !decide.note.trim())}
                  onClick={async () => { if (await onDecide(decide)) setDecide(null); }}>
                  {busy ? 'جارٍ الحفظ…' : decide.decision === 'approve' ? `✓ اعتماد ${sar(f.total)}` : decide.decision === 'return' ? 'إعادة للمسؤول' : 'رفض الطلب'}
                </button>
                <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={() => setDecide(null)}>إلغاء</button>
              </div>
            </div>
          )}
          {f.status === 'approved' && (mode === 'manager' || canEdit) && (
            <div className="pf-signed">
              <small>{f.signedFileId ? 'استبدال النسخة الموقّعة:' : 'بعد التوقيع على النسخة المطبوعة ارفع صورتها هنا لتُحفظ مع الطلب:'}</small>
              <Uploader api={api} url={`${base}/files`} files={signed} setFiles={setSigned} multiple={false} accept="image/*,application/pdf" label="✍ رفع النسخة الموقّعة" disabled={busy} />
              {signed.length > 0 && <button type="button" className="tq-btn sm ok" disabled={busy} onClick={async () => { if (await onSigned(signed[0].fileId)) setSigned([]); }}>حفظ النسخة الموقّعة</button>}
            </div>
          )}
          {f.history?.length > 0 && (
            <details className="pp-hist"><summary>سجل الطلب ({f.history.length})</summary>
              <ul>{f.history.slice().reverse().map((h, i) => <li key={i}><b>{ACTION[h.action] || h.action}</b> — {h.by} · {fmt(h.at)}{h.note ? <div className="pp-hnote">{h.note}</div> : null}</li>)}</ul>
            </details>
          )}
        </div>
      )}
    </article>
  );
};

// base: the API root ('/project-followups', or '/product-executions' for an
// approved product — the same finance requests, invoices and final file).
const ProjectFinance = ({ api, mode, id, st, onChanged, base: root = BASE, product = false }) => {
  const fileName = product ? 'ملف تنفيذ المنتج' : 'ملف المشروع';
  const [d, setD] = useState(null);
  const [tab, setTab] = useState('requests');
  const [openId, setOpenId] = useState(null);
  const [draft, setDraft] = useState(null);
  const [inv, setInv] = useState(null);
  const [busy, setBusy] = useState(false);
  const base = mode === 'manager' ? `${root}/admin/${id}` : `${root}/mine/${id}`;
  const fileBase = mode === 'manager' ? `${root}/admin/files` : `${root}/mine/files`;

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`${base}/finance`);
      setD(data);
      setOpenId(o => o || (data.requests.find(f => (mode === 'manager' ? f.status === 'submitted' : ['returned', 'approved'].includes(f.status) && !f.orderedAt)) || {}).financeId || null);
    } catch (err) { toast.error(errText(err, 'تعذّر تحميل المالية')); }
  }, [api, base, mode]);
  useEffect(() => { load(); }, [load, st]);

  const run = async (fn, okText) => {
    setBusy(true);
    try {
      const { data } = await fn();
      setD(data);
      toast[/تنبيه|تجاوز/.test(data?.messageAr || '') ? 'warn' : 'success'](data?.messageAr || okText);
      onChanged?.();
      setBusy(false);
      return data;
    } catch (err) { toast.error(errText(err, 'تعذّر الحفظ')); setBusy(false); return null; }
  };
  const approved = useMemo(() => (d?.requests || []).filter(f => f.status === 'approved'), [d]);
  if (!d) return <section className="pp-box pf"><div className="tq-empty">جارٍ تحميل المالية…</div></section>;

  const s = d.summary;
  const canEdit = mode === 'employee' && d.canEdit;
  const saveDraft = async (submit) => {
    const body = { ...draft, items: draft.items.map(it => ({ ...it, qty: Number(it.qty) || 0, unitPrice: Number(it.unitPrice) || 0 })), submit };
    const data = await run(() => (draft.financeId ? api.put(`${base}/finance/${draft.financeId}`, body) : api.post(`${base}/finance`, body)), submit ? 'أُرسل الطلب للمدير' : 'حُفظت المسودة');
    if (data) { setDraft(null); setOpenId(draft.financeId || data.financeId || null); setTab('requests'); }
  };
  const saveInvoice = async () => {
    const data = await run(() => api.post(`${base}/invoices`, { ...inv, fileIds: inv.files.map(f => f.fileId) }), 'أُضيفت الفاتورة');
    if (data) { setInv(null); setTab('invoices'); }
  };
  const newInvoice = () => setInv({ vendor: '', invoiceNumber: '', invoiceDate: today(), amount: '', vatAmount: '', category: 'electronics', financeId: approved.length === 1 ? approved[0].financeId : '', description: '', files: [] });
  const shown = mode === 'manager' ? d.requests.filter(f => f.status !== 'draft') : d.requests;
  const reportUrl = `${base}/report`;

  return (
    <section className="pp-box pf" aria-labelledby="pf-h">
      <div className="pf-head">
        <h4 id="pf-h">💰 المالية والفواتير</h4>
        <div className="pf-head-tools">
          <button type="button" className="tq-btn sm" onClick={() => printHtml(api, reportUrl, `جارٍ تجهيز ${fileName}…`)}>📁 {fileName} الكامل</button>
          <button type="button" className="tq-btn sm ghost" onClick={() => download(api, `${reportUrl}?format=pdf`, `${fileName}.pdf`)}>⬇ PDF</button>
        </div>
      </div>
      <Budget s={s} />

      {canEdit && !draft && !inv && (
        <div className="fu-actions">
          <button type="button" className="tq-btn sm primary" onClick={() => setDraft({ title: '', items: [blankItem()], purpose: '', neededBy: '', purchaseMethod: '', vatMode: 'included' })}>＋ طلب مالي جديد</button>
          <button type="button" className="tq-btn sm ok" onClick={newInvoice}>＋ إضافة فاتورة</button>
        </div>
      )}
      {draft && <RequestEditor draft={draft} setDraft={setDraft} busy={busy} summary={s} onSave={saveDraft} onCancel={() => setDraft(null)} />}
      {inv && <InvoiceForm api={api} id={id} root={root} fileName={fileName} inv={inv} setInv={setInv} busy={busy} approved={approved} perRequest={s.perRequest} onSave={saveInvoice} onCancel={() => setInv(null)} />}

      <div className="pf-tabs" role="tablist" aria-label="المالية">
        <button type="button" role="tab" aria-selected={tab === 'requests'} className={tab === 'requests' ? 'is-on' : ''} onClick={() => setTab('requests')}>الطلبات المالية <span>{shown.length}</span>{s.counts.pending > 0 && <i className="pf-dot" aria-label="بانتظار الاعتماد" />}</button>
        <button type="button" role="tab" aria-selected={tab === 'invoices'} className={tab === 'invoices' ? 'is-on' : ''} onClick={() => setTab('invoices')}>الفواتير <span>{d.invoices.length}</span></button>
      </div>

      {tab === 'requests' && (shown.length ? (
        <div className="pf-list">
          {shown.slice().reverse().map(f => (
            <RequestCard key={f.financeId} api={api} mode={mode} base={base} fileBase={fileBase} f={f} per={s.perRequest.find(p => p.financeId === f.financeId)}
              canEdit={canEdit} busy={busy} open={openId === f.financeId} onToggle={() => setOpenId(o => (o === f.financeId ? null : f.financeId))}
              onEdit={() => setDraft({ ...f, items: f.items.map(it => ({ ...it, id: it.id || uid() })), neededBy: f.neededBy || '', purchaseMethod: f.purchaseMethod || '' })}
              onDelete={() => window.confirm(`حذف المسودة ${f.number}؟`) && run(() => api.delete(`${base}/finance/${f.financeId}`), 'حُذفت')}
              onOrdered={() => run(() => api.post(`${base}/finance/${f.financeId}/ordered`), 'سُجّل')}
              onDecide={(x) => run(() => api.post(`${base}/finance/${f.financeId}/decide`, x), 'تم')}
              onSigned={(fileId) => run(() => api.post(`${base}/finance/${f.financeId}/signed`, { fileId }), 'أُرفقت')} />
          ))}
        </div>
      ) : <div className="tq-empty">{mode === 'employee' ? (canEdit ? `لا توجد طلبات مالية بعد — أنشئ طلبًا عند حاجة ${product ? 'المنتج' : 'المشروع'} لأي قطع أو خامات أو خدمات.` : 'لا توجد طلبات مالية') : `لم يرسل المسؤول طلبات مالية ${product ? 'لهذا المنتج' : 'لهذا المشروع'} بعد`}</div>)}

      {tab === 'invoices' && (d.invoices.length ? (
        <div className="pf-table-wrap">
          <table className="pf-table pf-invoices">
            <thead><tr><th>التاريخ</th><th>المورد</th><th>الفئة</th><th>الطلب</th><th>المبلغ</th><th>الملف</th>{canEdit && <th aria-label="حذف" />}</tr></thead>
            <tbody>{d.invoices.map(iv => {
              const fr = d.requests.find(f => f.financeId === iv.financeId);
              return (
                <tr key={iv.invoiceId}>
                  <td>{fmt(iv.invoiceDate)}</td>
                  <td><b>{iv.vendor}</b>{iv.invoiceNumber && <small className="pf-invno" dir="ltr">#{iv.invoiceNumber}</small>}{iv.description && <div className="pf-sup">{iv.description}</div>}</td>
                  <td>{CATS[iv.category] || CATS.other}</td>
                  <td dir="ltr">{fr ? fr.number : '—'}</td>
                  <td dir="ltr"><b>{sar(iv.amount)}</b>{iv.vatAmount != null && <small><br />VAT {sar(iv.vatAmount)}</small>}</td>
                  <td>{(iv.files || []).map(f => <button key={f.fileId} type="button" className="tq-link" title={f.name} onClick={() => download(api, `${fileBase}/${f.fileId}`, f.name)}>⬇ {f.mime?.includes('pdf') ? 'PDF' : 'صورة'}</button>)}</td>
                  {canEdit && <td><button type="button" className="tq-link pf-del" disabled={busy} onClick={() => window.confirm(`حذف فاتورة «${iv.vendor}» (${sar(iv.amount)})؟`) && run(() => api.delete(`${base}/invoices/${iv.invoiceId}`), 'حُذفت')}>حذف</button></td>}
                </tr>
              );
            })}</tbody>
            <tfoot><tr><td colSpan={4}>إجمالي المصروف</td><td dir="ltr">{sar(s.spent)}</td><td colSpan={canEdit ? 2 : 1} /></tr></tfoot>
          </table>
        </div>
      ) : <div className="tq-empty">{canEdit ? 'لا توجد فواتير بعد — أضف كل فاتورة تدفعها للمشروع مع صورتها.' : 'لا توجد فواتير'}</div>)}
    </section>
  );
};

export default ProjectFinance;

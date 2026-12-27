import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import api from '../../config/api';
import { useHostTheme } from '../TrainingKits/KitParts';
import '../TrainingKits/TrainingKits.css';
import './ManagerHub.css';
import './ApiAccess.css';

/**
 * «ربط المنصات (API)» — read-only access to the platform's data for the
 * partner platform. The manager creates a key (shown once — only its hash is
 * stored), sets its scope (all data by default; internal communications only
 * when enabled), masks national IDs, limits IPs / rate / expiry, pauses,
 * rotates or revokes it, reads the access log and prints the integration
 * guide for the partner's developers.
 *
 * API: /api-access (list, datasets, docs, logs, create, :id update/rotate/revoke/logs).
 */

const errText = (err, fb) => err?.response?.data?.messageAr || err?.response?.data?.message || fb;
const int = (v) => Number(v || 0).toLocaleString('en-US');
const fmt = (d) => (d ? new Date(d).toLocaleString('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
const STATUS = { active: ['نشط', 'mint'], paused: ['موقوف مؤقتًا', 'amber'], expired: ['منتهي', 'amber'], revoked: ['ملغى نهائيًا', 'red'] };
const BLANK = { name: '', notes: '', scope: 'all', datasets: [], includePrivate: false, maskIds: false, rateLimit: 120, allowedIps: '', expiresAt: '' };

const copy = async (text, ok = 'نُسخ') => {
  try { await navigator.clipboard.writeText(text); toast.success(ok); } catch { toast.info('انسخه يدويًا'); }
};
const openDocs = async () => {
  const w = window.open('', '_blank');
  if (w) w.document.write('<p dir="rtl" style="font-family:sans-serif;padding:24px">جارٍ تجهيز الدليل…</p>');
  try {
    const { data } = await api.get('/api-access/docs', { responseType: 'text' });
    if (w) { w.document.open(); w.document.write(data); w.document.close(); }
  } catch (err) { if (w) w.close(); toast.error(errText(err, 'تعذّر تجهيز الدليل')); }
};
const docsPdf = async () => {
  const t = toast.info('جارٍ تجهيز ملف PDF…', { autoClose: false });
  try {
    const { data } = await api.get('/api-access/docs?format=pdf', { responseType: 'blob' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(data); a.download = 'دليل واجهة البيانات API.pdf';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch (err) { toast.error(errText(err, 'تعذّر تنزيل الدليل')); }
  toast.dismiss(t);
};

// Create / edit settings.
const ClientForm = ({ initial, onSave, onCancel, busy, catalog, loadCatalog }) => {
  const [f, setF] = useState(initial);
  const [q, setQ] = useState('');
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  useEffect(() => { if (f.scope === 'some' && !catalog) loadCatalog(); }, [f.scope, catalog, loadCatalog]);
  const shown = useMemo(() => (catalog || []).filter(d => (f.includePrivate || !d.private) && (!q || d.name.includes(q) || d.label.includes(q))), [catalog, q, f.includePrivate]);
  const submit = (e) => {
    e.preventDefault();
    onSave({
      name: f.name, notes: f.notes,
      datasets: f.scope === 'all' ? '*' : f.datasets,
      includePrivate: f.includePrivate, maskIds: f.maskIds,
      rateLimit: Number(f.rateLimit) || 120,
      allowedIps: f.allowedIps, expiresAt: f.expiresAt || null
    });
  };
  return (
    <form className="aa-form" onSubmit={submit}>
      <div className="aa-row">
        <label className="aa-field"><span>اسم المنصة أو الجهة *</span>
          <input className="tk-in" value={f.name} maxLength={120} onChange={(e) => set('name', e.target.value)} placeholder="مثال: منصة المؤسسة الموحدة" data-autofocus />
        </label>
        <label className="aa-field"><span>ملاحظات</span>
          <input className="tk-in" value={f.notes} onChange={(e) => set('notes', e.target.value)} placeholder="الجهة المسؤولة، الغرض، جهة التواصل الفنية…" />
        </label>
      </div>

      <fieldset className="aa-set">
        <legend>البيانات المتاحة</legend>
        <div className="tk-seg aa-seg" role="radiogroup">
          <button type="button" role="radio" aria-checked={f.scope === 'all'} className={f.scope === 'all' ? 'is-on' : ''} onClick={() => set('scope', 'all')}>كل البيانات</button>
          <button type="button" role="radio" aria-checked={f.scope === 'some'} className={f.scope === 'some' ? 'is-on' : ''} onClick={() => set('scope', 'some')}>مجموعات محددة</button>
        </div>
        {f.scope === 'some' && (
          <div className="aa-pick">
            <div className="aa-pick-top">
              <input className="tk-in" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث باسم المجموعة…" />
              <small>{f.datasets.length} مختارة</small>
              <button type="button" className="tk-btn sm ghost" onClick={() => set('datasets', [...new Set([...f.datasets, ...shown.map(d => d.name)])])}>اختيار الظاهر</button>
              <button type="button" className="tk-btn sm ghost" onClick={() => set('datasets', [])}>مسح</button>
            </div>
            {!catalog ? <div className="mh-empty">جارٍ التحميل…</div> : (
              <div className="aa-pick-list">
                {shown.map(d => (
                  <label key={d.name} className={`aa-pick-item ${f.datasets.includes(d.name) ? 'is-on' : ''}`}>
                    <input type="checkbox" checked={f.datasets.includes(d.name)} onChange={(e) => set('datasets', e.target.checked ? [...f.datasets, d.name] : f.datasets.filter(x => x !== d.name))} />
                    <span>{d.label}<small dir="ltr">{d.name}</small></span>
                    <b>{d.count == null ? '—' : int(d.count)}</b>
                  </label>
                ))}
              </div>
            )}
          </div>
        )}
        <label className="aa-check"><input type="checkbox" checked={f.includePrivate} onChange={(e) => set('includePrivate', e.target.checked)} />
          <span>تضمين المراسلات الداخلية <small>— المحادثات ومراسلة الموظفين ورسائل المدير الأعلى ومهام المدير وتقييمات الموظفين</small></span>
        </label>
        {f.includePrivate && <div className="tk-note aa-warn">ستقرأ المنصة الشريكة محادثات الموظفين ورسائلهم الخاصة — فعّل هذا فقط إن كان مطلوبًا فعلًا.</div>}
        <label className="aa-check"><input type="checkbox" checked={f.maskIds} onChange={(e) => set('maskIds', e.target.checked)} />
          <span>إخفاء أرقام الهوية الوطنية <small>— تظهر آخر 4 أرقام فقط</small></span>
        </label>
      </fieldset>

      <fieldset className="aa-set">
        <legend>الحماية</legend>
        <div className="aa-row three">
          <label className="aa-field"><span>حد الطلبات في الدقيقة</span>
            <input className="tk-in" type="number" min={10} max={1000} dir="ltr" value={f.rateLimit} onChange={(e) => set('rateLimit', e.target.value)} />
          </label>
          <label className="aa-field"><span>تاريخ الانتهاء <small>(اختياري)</small></span>
            <input className="tk-in" type="date" dir="ltr" value={f.expiresAt} onChange={(e) => set('expiresAt', e.target.value)} />
          </label>
          <label className="aa-field"><span>عناوين IP المسموحة <small>(اختياري)</small></span>
            <input className="tk-in" dir="ltr" value={f.allowedIps} onChange={(e) => set('allowedIps', e.target.value)} placeholder="203.0.113.10, 198.51.100.4" />
          </label>
        </div>
        <small className="aa-hint">عند تحديد عناوين IP لا تُقبل الطلبات إلا من خوادم المنصة الشريكة — أقوى حماية للمفتاح.</small>
      </fieldset>

      <div className="aa-actions">
        <button type="submit" className="tk-btn primary" disabled={busy || !f.name.trim() || (f.scope === 'some' && !f.datasets.length)}>{busy ? 'جارٍ الحفظ…' : (initial.clientId ? 'حفظ الإعدادات' : 'إنشاء المفتاح')}</button>
        <button type="button" className="tk-btn ghost" onClick={onCancel} disabled={busy}>إلغاء</button>
      </div>
    </form>
  );
};

const LogTable = ({ clientId, unknown }) => {
  const [page, setPage] = useState(1);
  const [errors, setErrors] = useState(false);
  const [d, setD] = useState(null);
  useEffect(() => {
    const url = clientId ? `/api-access/${clientId}/logs` : '/api-access/logs';
    api.get(url, { params: { page, errors: errors ? 1 : undefined, unknown: unknown ? 1 : undefined } }).then(({ data }) => setD(data)).catch(() => setD({ logs: [], pages: 1, total: 0 }));
  }, [clientId, unknown, page, errors]);
  return (
    <div className="aa-log">
      <div className="aa-log-top">
        <small>{d ? `${int(d.total)} طلب` : '…'}</small>
        <label className="aa-check sm"><input type="checkbox" checked={errors} onChange={(e) => { setErrors(e.target.checked); setPage(1); }} /> الأخطاء فقط</label>
      </div>
      {!d ? <div className="mh-empty">جارٍ التحميل…</div> : !d.logs.length ? <div className="mh-empty">لا توجد طلبات</div> : (
        <div className="aa-log-wrap">
          <table className="aa-table">
            <thead><tr><th>الوقت</th><th>الحالة</th><th>المسار</th><th>السجلات</th><th>المدة</th><th>العنوان</th>{unknown && <th>المفتاح</th>}</tr></thead>
            <tbody>{d.logs.map(l => (
              <tr key={l.logId} className={l.status >= 400 ? 'is-err' : ''}>
                <td>{fmt(l.createdAt)}</td>
                <td><span className={`aa-code ${l.status >= 400 ? 'bad' : 'ok'}`} title={l.error || ''}>{l.status}</span></td>
                <td dir="ltr" className="aa-path">{l.path.replace('/api/v1/external', '') || '/'}</td>
                <td>{l.rows == null ? '—' : int(l.rows)}</td>
                <td dir="ltr">{l.ms == null ? '—' : `${l.ms} ms`}</td>
                <td dir="ltr">{l.ip || '—'}</td>
                {unknown && <td dir="ltr">{l.keyPrefix ? `${l.keyPrefix}…` : '—'}</td>}
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {d && d.pages > 1 && (
        <div className="aa-pager">
          <button type="button" className="tk-btn sm ghost" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>السابق</button>
          <small>{page} / {d.pages}</small>
          <button type="button" className="tk-btn sm ghost" disabled={page >= d.pages} onClick={() => setPage(p => p + 1)}>التالي</button>
        </div>
      )}
    </div>
  );
};

const ApiAccess = () => {
  const theme = useHostTheme();
  const [d, setD] = useState(null);
  const [catalog, setCatalog] = useState(null);
  const [form, setForm] = useState(null); // BLANK or a client being edited
  const [reveal, setReveal] = useState(null); // { key, name }
  const [open, setOpen] = useState(null); // clientId whose log is open
  const [unknownOpen, setUnknownOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { const { data } = await api.get('/api-access'); setD(data); } catch (err) { toast.error(errText(err, 'تعذّر تحميل بيانات الربط')); setD(x => x || { error: true }); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const loadCatalog = useCallback(() => { api.get('/api-access/datasets').then(({ data }) => setCatalog(data.datasets)).catch(() => setCatalog([])); }, []);

  const run = async (fn, after) => {
    setBusy(true);
    try { const { data } = await fn(); if (data?.messageAr) toast.success(data.messageAr); after?.(data); await load(); } catch (err) { toast.error(errText(err, 'تعذّر الحفظ')); }
    setBusy(false);
  };

  if (!d) return <div className="tk mh aa" data-theme={theme} dir="rtl"><div className="mh-skel"><i /><i /></div></div>;
  if (d.error) return <div className="tk mh aa" data-theme={theme} dir="rtl"><div className="tk-note red">تعذّر تحميل بيانات الربط.</div></div>;

  const editOf = (c) => ({
    clientId: c.clientId, name: c.name, notes: c.notes || '',
    scope: c.datasets === '*' ? 'all' : 'some', datasets: Array.isArray(c.datasets) ? c.datasets : [],
    includePrivate: c.includePrivate, maskIds: c.maskIds, rateLimit: c.rateLimit,
    allowedIps: (c.allowedIps || []).join(', '), expiresAt: c.expiresAt ? String(c.expiresAt).slice(0, 10) : ''
  });
  const save = (body) => (form.clientId
    ? run(() => api.put(`/api-access/${form.clientId}`, body), () => setForm(null))
    : run(() => api.post('/api-access', body), (data) => { setForm(null); setReveal({ key: data.key, name: data.client.name }); }));
  const active = d.clients.filter(c => c.status !== 'revoked');
  const revoked = d.clients.filter(c => c.status === 'revoked');
  const curl = reveal ? `curl -H "X-API-Key: ${reveal.key}" "${d.baseUrl}/datasets"` : '';

  const card = (c) => {
    const [label, tone] = STATUS[c.status] || STATUS.active;
    const scope = c.datasets === '*' ? `كل البيانات${c.includePrivate ? ' + المراسلات الداخلية' : ''}` : `${c.datasets.length} مجموعة محددة`;
    return (
      <article key={c.clientId} className={`aa-card is-${c.status}`}>
        <header className="aa-card-top">
          <div>
            <h4>{c.name}</h4>
            <small dir="ltr" className="aa-prefix">{c.keyPrefix}••••••••</small>
          </div>
          <span className={`tk-pill ${tone}`}>{label}</span>
        </header>
        {c.notes && <p className="aa-notes">{c.notes}</p>}
        <div className="aa-stats">
          <div><b>{int(c.last24h.requests)}</b><small>طلب آخر 24 ساعة</small></div>
          <div className={c.last24h.errors ? 'warn' : ''}><b>{int(c.last24h.errors)}</b><small>خطأ آخر 24 ساعة</small></div>
          <div><b>{int(c.last24h.rows)}</b><small>سجل قُرئ</small></div>
          <div><b>{int(c.requestCount)}</b><small>إجمالي الطلبات</small></div>
        </div>
        <ul className="aa-facts">
          <li><span>النطاق</span><b>{scope}</b></li>
          <li><span>أرقام الهوية</span><b>{c.maskIds ? 'مخفية (آخر 4 أرقام)' : 'ظاهرة'}</b></li>
          <li><span>الحد</span><b>{int(c.rateLimit)} طلب/دقيقة</b></li>
          <li><span>عناوين IP</span><b>{c.allowedIps?.length ? <bdi dir="ltr">{c.allowedIps.join(', ')}</bdi> : 'أي عنوان'}</b></li>
          <li><span>الانتهاء</span><b>{c.expiresAt ? fmt(c.expiresAt) : 'بلا انتهاء'}</b></li>
          <li><span>آخر استخدام</span><b>{c.lastUsedAt ? <>{fmt(c.lastUsedAt)} <small><bdi dir="ltr">{c.lastIp}</bdi></small></> : 'لم يُستخدم بعد'}</b></li>
          <li><span>أُنشئ</span><b>{fmt(c.createdAt)}{c.createdBy ? ` — ${c.createdBy}` : ''}</b></li>
          {c.rotatedAt && <li><span>جُدّد المفتاح</span><b>{fmt(c.rotatedAt)}</b></li>}
          {c.revokedAt && <li><span>أُلغي</span><b>{fmt(c.revokedAt)}{c.revokedBy ? ` — ${c.revokedBy}` : ''}</b></li>}
        </ul>
        <div className="aa-actions">
          {c.status !== 'revoked' && <>
            <button type="button" className="tk-btn sm" disabled={busy} onClick={() => { setForm(editOf(c)); if (c.datasets !== '*') loadCatalog(); }}>⚙ الإعدادات</button>
            <button type="button" className="tk-btn sm ghost" disabled={busy} onClick={() => run(() => api.put(`/api-access/${c.clientId}`, { isActive: !c.isActive }))}>{c.isActive ? '⏸ إيقاف مؤقت' : '▶ تفعيل'}</button>
            <button type="button" className="tk-btn sm ghost" disabled={busy} onClick={() => window.confirm(`إصدار مفتاح جديد لـ«${c.name}»؟ يتوقف المفتاح الحالي فورًا، وعلى المنصة الشريكة استبداله.`) && run(() => api.post(`/api-access/${c.clientId}/rotate`), (data) => setReveal({ key: data.key, name: c.name }))}>↻ تجديد المفتاح</button>
            <button type="button" className="tk-btn sm ghost aa-danger" disabled={busy} onClick={() => window.confirm(`إلغاء مفتاح «${c.name}» نهائيًا؟ لا يمكن تفعيله بعد ذلك (يبقى سجل طلباته).`) && run(() => api.post(`/api-access/${c.clientId}/revoke`))}>✕ إلغاء نهائي</button>
          </>}
          <button type="button" className="tk-btn sm ghost" aria-expanded={open === c.clientId} onClick={() => setOpen(o => (o === c.clientId ? null : c.clientId))}>{open === c.clientId ? 'إخفاء السجل' : '📜 سجل الطلبات'}</button>
        </div>
        {open === c.clientId && <LogTable clientId={c.clientId} />}
      </article>
    );
  };

  return (
    <div className="tk mh aa" data-theme={theme} dir="rtl">
      <div className="mh-hero">
        <div>
          <small>ربط المنصات — للقراءة فقط</small>
          <h2>واجهة البيانات (API)</h2>
          <p>تقرأ منها المنصة الشريكة كل بيانات المنصة بمفتاح خاص — دون أي صلاحية للكتابة أو التعديل. لا تُرسل أبدًا كلمات المرور أو الرموز أو محتوى الملفات، وكل طلب يُسجَّل هنا.</p>
        </div>
        <div className="aa-hero-tools">
          <button type="button" className="tk-btn sm" onClick={openDocs}>📘 دليل الربط</button>
          <button type="button" className="tk-btn sm" onClick={docsPdf}>⬇ PDF</button>
        </div>
      </div>

      {reveal && (
        <section className="mh-panel aa-reveal" aria-live="polite">
          <h3>🔑 مفتاح «{reveal.name}» — انسخه الآن</h3>
          <p>هذه المرة الوحيدة التي يظهر فيها المفتاح؛ نحفظ بصمته فقط. أرسله للمسؤول الفني في المنصة الشريكة بطريقة آمنة، مع دليل الربط.</p>
          <div className="aa-keyrow">
            <input className="tk-in" readOnly dir="ltr" value={reveal.key} onFocus={(e) => e.target.select()} aria-label="مفتاح الواجهة" />
            <button type="button" className="tk-btn primary" onClick={() => copy(reveal.key, 'نُسخ المفتاح')}>نسخ المفتاح</button>
          </div>
          <div className="aa-keyrow">
            <code dir="ltr" className="aa-curl">{curl}</code>
            <button type="button" className="tk-btn sm ghost" onClick={() => copy(curl, 'نُسخ مثال الطلب')}>نسخ المثال</button>
          </div>
          <button type="button" className="tk-btn ghost" onClick={() => setReveal(null)}>تم — أخفِ المفتاح</button>
        </section>
      )}

      <div className="mh-kpis">
        <div className="mh-kpi plain info"><span>الرابط الأساسي</span><b className="aa-url" dir="ltr">{d.baseUrl.replace(/^https?:\/\//, '').split('/').map((part, i) => <React.Fragment key={i}>{i ? '/' : ''}{i ? <wbr /> : null}{part}</React.Fragment>)}</b><small><button type="button" className="aa-link" onClick={() => copy(d.baseUrl, 'نُسخ الرابط')}>نسخ الرابط</button></small></div>
        <div className="mh-kpi plain good"><span>مجموعات بيانات متاحة</span><b>{int(d.datasets.public)}</b><small>+ {int(d.datasets.private)} للمراسلات الداخلية (بتفعيل)</small></div>
        <div className="mh-kpi plain"><span>مفاتيح نشطة</span><b>{int(active.filter(c => c.status === 'active').length)}</b><small>{revoked.length ? `${revoked.length} ملغاة` : 'لا مفاتيح ملغاة'}</small></div>
        <div className={`mh-kpi plain ${d.unknownAttempts24h ? 'warn' : ''}`}><span>محاولات بمفتاح خاطئ (24 ساعة)</span><b>{int(d.unknownAttempts24h)}</b><small><button type="button" className="aa-link" onClick={() => setUnknownOpen(v => !v)}>{unknownOpen ? 'إخفاء' : 'عرض المحاولات'}</button></small></div>
      </div>
      {unknownOpen && <section className="mh-panel aa-panel"><header className="aa-panel-h"><h3>محاولات بمفتاح غير صحيح</h3><small>يُحجب العنوان 15 دقيقة بعد 20 محاولة خاطئة</small></header><LogTable unknown /></section>}

      <section className="mh-panel aa-panel" aria-labelledby="aa-keys-h">
        <header className="aa-panel-h">
          <h3 id="aa-keys-h">المفاتيح</h3>
          {!form && <button type="button" className="tk-btn sm primary" onClick={() => setForm({ ...BLANK })}>＋ مفتاح جديد</button>}
        </header>
        {form && (
          <div className="aa-form-wrap">
            <h4>{form.clientId ? `إعدادات «${form.name}»` : 'مفتاح جديد'}</h4>
            <ClientForm key={form.clientId || 'new'} initial={form} onSave={save} onCancel={() => setForm(null)} busy={busy} catalog={catalog} loadCatalog={loadCatalog} />
          </div>
        )}
        {active.length ? <div className="aa-cards">{active.map(card)}</div> : !form && (
          <div className="aa-empty">
            <p>لا توجد مفاتيح بعد. أنشئ مفتاحًا للمنصة الشريكة، ثم أرسل لهم المفتاح ودليل الربط.</p>
            <button type="button" className="tk-btn primary" onClick={() => setForm({ ...BLANK })}>＋ إنشاء أول مفتاح</button>
          </div>
        )}
        {revoked.length > 0 && (
          <details className="aa-revoked">
            <summary>المفاتيح الملغاة ({revoked.length})</summary>
            <div className="aa-cards">{revoked.map(card)}</div>
          </details>
        )}
      </section>
    </div>
  );
};

export default ApiAccess;

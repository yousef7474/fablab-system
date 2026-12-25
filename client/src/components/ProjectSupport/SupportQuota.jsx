import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-toastify';

// طلبات دعم المشاريع: one request per person a calendar year (by national ID
// or phone) — a new one opens automatically each new year. Only the manager
// allows a person more requests in a year (server: utils/projectSupportQuota).
//   GET /project-support/quota?identifier=&year=   the person + his year
//   PUT /project-support/quota { nationalId, year, allowed, note }
//   GET /project-support/quotas?year=              the people allowed more

const errText = (err, fb) => err?.response?.data?.messageAr || err?.response?.data?.message || fb;
const plural = (n) => (n === 1 ? 'طلب واحد' : n === 2 ? 'طلبان' : n >= 3 && n <= 10 ? `${n} طلبات` : `${n} طلبًا`);

// The editor: how many requests the person may send this year.
const AllowEdit = ({ api, nationalId, q, onSaved, onCancel }) => {
  const [allowed, setAllowed] = useState(Math.max(q.allowed, q.used + 1));
  const [note, setNote] = useState(q.note || '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const { data } = await api.put('/project-support/quota', { nationalId, year: q.year, allowed: Number(allowed), note: note.trim() });
      toast.success(`صار المسموح له في ${q.year}: ${plural(data.quota.allowed)}`);
      onSaved(data.quota);
    } catch (err) {
      toast.error(errText(err, 'تعذّر الحفظ'));
    } finally { setBusy(false); }
  };
  return (
    <div className="psq-edit">
      <label>
        <span>عدد الطلبات المسموح بها في {q.year}</span>
        <input type="number" className="tq-in" min={0} max={10} value={allowed} onChange={(e) => setAllowed(e.target.value)} dir="ltr" />
      </label>
      <label className="grow">
        <span>السبب (اختياري)</span>
        <input className="tq-in" value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثال: مشروع ثانٍ متميز بتوصية من المهندس" maxLength={500} />
      </label>
      <div className="tq-actions">
        <button type="button" className="tq-btn sm primary" disabled={busy || allowed === '' || Number(allowed) < 0 || Number(allowed) > 10} onClick={save}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
        <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={onCancel}>إلغاء</button>
      </div>
      <small className="psq-hint">يسري على سنة {q.year} فقط — مع بداية السنة التالية يعود المسموح إلى طلب واحد تلقائيًا.</small>
    </div>
  );
};

// Inside a request: the person's requests that year and his allowance.
export const QuotaLine = ({ api, quota: q, nationalId, canEdit, onChanged }) => {
  const [editing, setEditing] = useState(false);
  if (!q) return null;
  const over = q.used > q.allowed;
  return (
    <div className={`psq ${q.left <= 0 ? 'full' : ''}`}>
      <div className="psq-row">
        <b>🎟 طلباته في {q.year}: {q.used} من {q.allowed}</b>
        <span className="psq-sub">{q.custom ? `حدّده ${q.setByName || 'المدير'}${q.note ? ` — ${q.note}` : ''}` : 'الافتراضي: طلب واحد في السنة'}{over ? ' · تجاوز المسموح (قُدّم قبل القاعدة الحالية)' : ''}</span>
        {canEdit && !editing && <button type="button" className="tq-btn sm" onClick={() => setEditing(true)}>{q.left <= 0 ? '＋ السماح بطلب إضافي' : 'تعديل المسموح'}</button>}
      </div>
      {q.requests?.length > 1 && (
        <ul className="psq-list">
          {q.requests.map(r => <li key={r.requestId} className={r.counted ? '' : 'off'}><span dir="ltr">{r.no}</span> {r.title || '—'} <i>{r.statusAr}{r.counted ? '' : ' — لا يُحتسب'}</i></li>)}
        </ul>
      )}
      {editing && <AllowEdit api={api} nationalId={nationalId} q={q} onCancel={() => setEditing(false)} onSaved={(nq) => { setEditing(false); onChanged?.(nq); }} />}
    </div>
  );
};

// The board's panel: find a person by national ID or phone, allow him more
// requests this year; the people allowed more this year.
export const QuotaPanel = ({ api }) => {
  const [open, setOpen] = useState(false);
  const [id, setId] = useState('');
  const [found, setFound] = useState(null); // { person, quota }
  const [busy, setBusy] = useState(false);
  const [list, setList] = useState(null);
  const loadList = useCallback(async () => {
    try { const { data } = await api.get('/project-support/quotas'); setList(data); } catch { setList({ quotas: [] }); }
  }, [api]);
  useEffect(() => { if (open && !list) loadList(); }, [open, list, loadList]);
  const find = async () => {
    setBusy(true);
    setFound(null);
    try {
      const { data } = await api.get('/project-support/quota', { params: { identifier: id.replace(/\D/g, '') } });
      setFound(data);
    } catch (err) {
      toast.error(errText(err, 'تعذّر البحث'));
    } finally { setBusy(false); }
  };
  return (
    <section className={`psq-panel ${open ? 'open' : ''}`}>
      <button type="button" className="psq-toggle" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <span>🎟 عدد الطلبات المسموح بها لكل شخص</span>
        <small>طلب واحد في السنة لكل شخص (برقم الهوية أو الجوال) ويتجدد تلقائيًا مع كل سنة — ويمكنك السماح لشخص بطلب ثانٍ أو أكثر</small>
        <i aria-hidden="true">{open ? '▴' : '▾'}</i>
      </button>
      {open && (
        <div className="psq-body">
          <div className="psq-find">
            <input className="tq-in" dir="ltr" inputMode="numeric" placeholder="رقم الهوية أو الجوال" value={id}
              onChange={(e) => setId(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && id.replace(/\D/g, '').length >= 6) find(); }} aria-label="رقم الهوية أو الجوال" />
            <button type="button" className="tq-btn sm primary" disabled={busy || id.replace(/\D/g, '').length < 6} onClick={find}>{busy ? 'جارٍ البحث…' : 'بحث'}</button>
          </div>
          {found && (
            <div className="psq-found">
              <div className="psq-person"><b>{found.person.name || '—'}</b><span dir="ltr">{found.person.nationalId}</span><span dir="ltr">{found.person.phoneNumber}</span></div>
              <QuotaLine api={api} quota={found.quota} nationalId={found.person.nationalId} canEdit
                onChanged={(q) => { setFound(f => ({ ...f, quota: q })); loadList(); }} />
            </div>
          )}
          <div className="tq-lbl">المسموح لهم بأكثر من طلب في {list?.year || new Date().getFullYear()}</div>
          {!list ? <div className="tq-empty">جارٍ التحميل…</div> : !list.quotas.length
            ? <div className="tq-empty">لا يوجد — الجميع على الافتراضي (طلب واحد في السنة)</div>
            : (
              <ul className="psq-people">
                {list.quotas.map(x => (
                  <li key={x.nationalId}>
                    <b>{x.name || '—'}</b><span dir="ltr">{x.nationalId}</span>
                    <span>استخدم {x.used} من {x.allowed}</span>
                    {x.note && <small>{x.note}</small>}
                  </li>
                ))}
              </ul>
            )}
        </div>
      )}
    </section>
  );
};

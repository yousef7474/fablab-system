import React, { useCallback, useEffect, useRef, useState } from 'react';
import { KitFilters } from '../TrainingKits/KitList';
import { SECTION_AR } from '../Chat/chatApi';
import { TOPIC_AR, MODES, STATUS as CON_STATUS, errMsg } from '../Consultation/consultShared';
import '../TrainingKits/TrainingKits.css';
import './RequestDecisionLog.css';

// «طلبات المستفيدين والاستشارات» — read-only log for the manager and the
// project manager: each registration / patent consultation with its
// decision, who took it, when, and the rejection reason the employee wrote.
//   api  — the page's axios instance; base — '/decision-log/admin' | '/decision-log/pm'
const KINDS = [
  { key: 'registrations', label: '📝 طلبات المستفيدين' },
  { key: 'consultations', label: '💡 استشارات براءات الاختراع' }
];
const REG_STATUS = {
  pending: { label: 'بانتظار القرار', tone: 'amber' },
  approved: { label: 'مقبول', tone: 'mint' },
  rejected: { label: 'مرفوض', tone: 'red' },
  'on-hold': { label: 'معلّق', tone: 'muted' }
};
const SERVICE_AR = {
  'In-person consultation': 'استشارة حضورية',
  'Online consultation': 'استشارة عن بعد',
  'Machine/Device reservation': 'حجز جهاز / آلة',
  'Personal workspace': 'مساحة عمل شخصية',
  'Support in project implementation': 'دعم في تنفيذ المشروع',
  'FABLAB Visit': 'زيارة فاب لاب',
  Volunteering: 'تطوع',
  Other: 'أخرى'
};
const APPLICANT_AR = { Beneficiary: 'مستفيد', Visitor: 'زائر', Volunteer: 'متطوع', Talented: 'موهوب', Entity: 'جهة', 'FABLAB Visit': 'زيارة فاب لاب' };
const L = 'ar-SA-u-ca-gregory-nu-latn';
const dayText = (d) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00+03:00`).toLocaleDateString(L, { timeZone: 'Asia/Riyadh', day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const atText = (d) => (d ? new Date(d).toLocaleString(L, { timeZone: 'Asia/Riyadh', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
const timeText = (t) => {
  if (!t) return '';
  const [h, m] = String(t).split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`;
};

const RequestDecisionLog = ({ api, base, theme }) => {
  const [kind, setKind] = useState('registrations');
  const [status, setStatus] = useState('rejected');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [data, setData] = useState(null);
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const seq = useRef(0);

  useEffect(() => { const t = setTimeout(() => setQuery(q.trim()), 350); return () => clearTimeout(t); }, [q]);
  useEffect(() => { setPage(0); }, [kind, status, query]);

  const load = useCallback(async () => {
    const my = ++seq.current;
    setBusy(true); setError('');
    try {
      const { data: d } = await api.get(base, { params: { kind, status: status === 'all' ? '' : status, q: query || undefined, page } });
      if (my !== seq.current) return;
      setData(prev => (page > 0 && prev && prev.kind === d.kind ? { ...d, rows: [...prev.rows, ...d.rows] } : d));
    } catch (err) {
      if (my === seq.current) setError(errMsg(err, 'تعذّر تحميل السجل'));
    } finally {
      if (my === seq.current) setBusy(false);
    }
  }, [api, base, kind, status, query, page]);
  useEffect(() => { load(); }, [load]);

  const statuses = kind === 'consultations' ? CON_STATUS : REG_STATUS;
  const c = data?.kind === kind ? data.counts : null;
  const options = [
    { key: 'rejected', label: 'المرفوضة', count: c?.rejected ?? '…' },
    { key: kind === 'consultations' ? 'accepted' : 'approved', label: 'المقبولة', count: c?.[kind === 'consultations' ? 'accepted' : 'approved'] ?? '…' },
    { key: 'pending', label: 'بانتظار القرار', count: c?.pending ?? '…' },
    ...(kind === 'consultations' ? [{ key: 'cancelled', label: 'الملغاة', count: c?.cancelled ?? '…' }] : [{ key: 'on-hold', label: 'المعلّقة', count: c?.['on-hold'] ?? '…' }]),
    { key: 'all', label: 'الكل', count: c?.all ?? '…' }
  ];
  const switchKind = (k) => {
    if (k === kind) return;
    setKind(k); setData(null);
    if (status === 'approved' && k === 'consultations') setStatus('accepted');
    else if (status === 'accepted' && k === 'registrations') setStatus('approved');
    else if (status === 'cancelled' || status === 'on-hold') setStatus('all');
  };
  const rows = data?.kind === kind ? data.rows : [];

  return (
    <div className="tk rdl" data-theme={theme} dir="rtl">
      <div className="rdl-head">
        <div>
          <h3>سجل طلبات المستفيدين والاستشارات</h3>
          <p>للاطلاع فقط: كل طلب وقراره — من قرّره ومتى، وسبب الرفض الذي كتبه الموظف.</p>
        </div>
        <div className="rdl-kinds" role="tablist" aria-label="نوع الطلب">
          {KINDS.map(k => (
            <button key={k.key} type="button" role="tab" aria-selected={kind === k.key} className={kind === k.key ? 'on' : ''} onClick={() => switchKind(k.key)}>{k.label}</button>
          ))}
        </div>
      </div>
      <div className="rdl-bar">
        <KitFilters options={options} value={status} onChange={setStatus} />
        <input className="tk-in rdl-q" type="search" value={q} onChange={(e) => setQ(e.target.value)}
          placeholder={kind === 'consultations' ? 'بحث بالاسم أو الفكرة أو المهندس أو الرقم' : 'بحث بالاسم أو رقم الطلب أو رقم المستفيد'} aria-label="بحث" />
      </div>

      {error && <div className="rdl-error" role="alert">{error} <button type="button" className="tk-btn" onClick={load}>إعادة المحاولة</button></div>}
      {!error && !rows.length && (busy ? <div className="rdl-empty">جارٍ التحميل…</div> : <div className="rdl-empty">لا توجد طلبات بهذا التصنيف</div>)}

      <ul className="rdl-list">
        {rows.map(r => {
          const st = statuses[r.status] || { label: r.status, tone: 'muted' };
          const isReg = kind === 'registrations';
          return (
            <li key={r.id} className={`rdl-item ${r.status}`}>
              <div className="rdl-top">
                <span className="mono rdl-no" dir="ltr">{r.no}</span>
                <span className={`tk-pill ${st.tone}`}>{st.label}</span>
                {isReg
                  ? <span className="tk-pill">{SECTION_AR[r.section] || r.section || '—'}</span>
                  : <span className="tk-pill">{MODES[r.mode]?.icon} {MODES[r.mode]?.label || r.mode}</span>}
                {isReg && r.meeting && <span className="tk-pill cyan" title="جُدول اجتماعها الأونلاين تلقائيًا">💻 اجتماع أونلاين</span>}
                {!isReg && r.attended && <span className="tk-pill mint">✓ حضر</span>}
                <span className="rdl-date">📅 {dayText(r.date)}{r.time ? ` · ${timeText(r.time)}` : ''}</span>
              </div>
              <b className="rdl-name">{r.name}{r.userId ? <small dir="ltr"> · {r.userId}</small> : null}</b>
              <div className="rdl-sub">
                {isReg
                  ? <>{APPLICANT_AR[r.applicationType] || r.applicationType || ''}{r.services.length ? `${r.applicationType ? ' · ' : ''}${r.services.map(s => SERVICE_AR[s] || s).join('، ')}` : ''}</>
                  : <>{TOPIC_AR[r.topic] || r.topic} · {r.idea} · المهندس: {r.consultant}</>}
              </div>
              {r.reason && ['rejected', 'cancelled'].includes(r.status) && (
                <div className="rdl-reason"><b>{r.status === 'cancelled' ? 'سبب الإلغاء' : 'سبب الرفض'}</b><p>{r.reason}</p></div>
              )}
              {r.status === 'rejected' && !r.reason && <div className="rdl-reason none">لم يُكتب سبب للرفض</div>}
              {r.note && <div className="rdl-note"><b>{isReg ? 'رسالة للمستفيد' : 'ملاحظة المهندس'}</b> {r.note}</div>}
              {(r.decidedBy || r.decidedAt) && (
                <div className="rdl-by">
                  {r.status === 'rejected' ? '✕ رفضه' : r.status === 'cancelled' ? '⊘ ألغاه' : '✓ قبله'} {r.decidedBy || '—'}{r.decidedByAdmin ? ' (الأدمن)' : ''}{r.decidedAt ? ` — ${atText(r.decidedAt)}` : ''}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {data?.more && data.kind === kind && (
        <div className="rdl-more"><button type="button" className="tk-btn" disabled={busy} onClick={() => setPage(p => p + 1)}>{busy ? 'جارٍ التحميل…' : 'عرض المزيد'}</button></div>
      )}
    </div>
  );
};

export default RequestDecisionLog;

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'react-toastify';
import './Feedback.css';

// Admin dashboard → «الشكاوى والاقتراحات»: the messages beneficiaries sent
// from the registration page (FeedbackForm). Follow-up, an internal note,
// a reply emailed to the beneficiary, and closing.
// Server: /api/feedback/admin (controllers/feedbackController.js).

const TYPE = {
  complaint: { ar: 'شكوى', icon: '⚠️' },
  inquiry: { ar: 'استفسار', icon: '❓' },
  suggestion: { ar: 'اقتراح للتطوير', icon: '💡' }
};
const STATUS = { new: 'جديد', in_progress: 'قيد المتابعة', closed: 'مغلق' };
const PREF = { email: '✉️ البريد', whatsapp: '🟢 واتساب', phone: '📞 اتصال' };
const when = (d) => (d ? new Date(d).toLocaleString('ar-SA-u-ca-gregory-nu-latn', { timeZone: 'Asia/Riyadh', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
const waLink = (phone) => {
  const d = String(phone || '').replace(/\D/g, '');
  return d ? `https://wa.me/966${d.replace(/^0/, '').replace(/^966/, '')}` : null;
};
const errOf = (e, fb) => e?.response?.data?.messageAr || e?.response?.data?.message || fb;

const AdminFeedback = ({ api, theme = 'light', onCount }) => {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('open');
  const [type, setType] = useState('all');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/feedback/admin');
      setRows(data.items || []);
    } catch (e) {
      toast.error(errOf(e, 'تعذّر تحميل الرسائل'));
    } finally { setLoading(false); }
  }, [api]);
  useEffect(() => { load(); }, [load]);

  const openCount = rows.filter(r => r.status !== 'closed').length;
  useEffect(() => { if (onCount) onCount(openCount); }, [openCount, onCount]);

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return rows.filter(r => (status === 'all' ? true : status === 'open' ? r.status !== 'closed' : r.status === status)
      && (type === 'all' || r.type === type)
      && (!term || [r.no, r.subject, r.message, r.name, r.phone, r.email, r.reference].some(v => String(v || '').toLowerCase().includes(term))));
  }, [rows, status, type, q]);

  // Numbers only beside what is still open (new / in progress).
  const n = (k) => rows.filter(r => r.status === k).length;
  const STATUS_PILLS = [
    ['open', 'المفتوحة', openCount], ['new', 'جديد', n('new')], ['in_progress', 'قيد المتابعة', n('in_progress')],
    ['closed', 'مغلق', null], ['all', 'الكل', null]
  ];
  const typeCount = (k) => rows.filter(r => r.status !== 'closed' && (k === 'all' || r.type === k)).length;

  const patch = (row) => setRows(list => list.map(r => (r.id === row.id ? { ...r, ...row } : r)));
  const current = rows.find(r => r.id === openId) || null;

  return (
    <div className="fbk-admin" data-theme={theme} dir="rtl">
      <div className="fbk-admin-head">
        <div>
          <h2>الشكاوى والاستفسارات والاقتراحات</h2>
          <p>ما يرسله المستفيدون من صفحة التسجيل — تابِعها وردّ عليها (يصل الرد إلى بريد المستفيد) ثم أغلقها.</p>
        </div>
        <button type="button" className="fbk-btn ghost sm" onClick={() => { setLoading(true); load(); }}>↻ تحديث</button>
      </div>

      <div className="fbk-admin-bar">
        <div className="fbk-pills" role="tablist" aria-label="الحالة">
          {STATUS_PILLS.map(([k, l, c]) => (
            <button key={k} type="button" role="tab" aria-selected={status === k} className={status === k ? 'is-on' : ''} onClick={() => setStatus(k)}>
              {l}{c ? <b>{c}</b> : null}
            </button>
          ))}
        </div>
        <div className="fbk-pills" role="tablist" aria-label="النوع">
          {[['all', 'كل الأنواع'], ...Object.entries(TYPE).map(([k, t]) => [k, `${t.icon} ${t.ar}`])].map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={type === k} className={type === k ? 'is-on' : ''} onClick={() => setType(k)}>
              {l}{typeCount(k) ? <b>{typeCount(k)}</b> : null}
            </button>
          ))}
        </div>
        <input className="fbk-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث بالرقم أو الاسم أو الجوال أو النص…" />
      </div>

      {loading ? <div className="fbk-empty">جارٍ التحميل…</div>
        : !shown.length ? <div className="fbk-empty">{rows.length ? 'لا توجد رسائل بهذا التصفية.' : 'لم تصل رسائل بعد.'}</div>
          : (
            <div className="fbk-list">
              {shown.map(r => (
                <button key={r.id} type="button" className={`fbk-item fbk-type--${r.type} st-${r.status}`} onClick={() => setOpenId(r.id)}>
                  <span className="fbk-item-ic" aria-hidden="true">{TYPE[r.type]?.icon}</span>
                  <span className="fbk-item-main">
                    <span className="fbk-item-top">
                      <b dir="ltr">{r.no}</b>
                      <span className="fbk-tag">{TYPE[r.type]?.ar}</span>
                      {r.category && r.category !== 'other' && <span className="fbk-cat">{r.categoryAr}</span>}
                    </span>
                    <span className="fbk-item-subj">{r.subject}</span>
                    <span className="fbk-item-meta">{r.name} · {when(r.createdAt)}{r.reply ? ' · ↩︎ تم الرد' : ''}</span>
                  </span>
                  <span className={`fbk-st st-${r.status}`}>{STATUS[r.status]}</span>
                </button>
              ))}
            </div>
          )}

      {current && <Detail api={api} row={current} onClose={() => setOpenId(null)} onSaved={patch} onDeleted={(id) => { setRows(l => l.filter(r => r.id !== id)); setOpenId(null); }} theme={theme} />}
    </div>
  );
};

const Detail = ({ api, row, onClose, onSaved, onDeleted, theme }) => {
  const [reply, setReply] = useState('');
  const [note, setNote] = useState(row.internalNote || '');
  const [busy, setBusy] = useState('');
  useEffect(() => { setReply(''); setNote(row.internalNote || ''); }, [row.id, row.internalNote]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = async (body, what, okMsg) => {
    setBusy(what);
    try {
      const { data } = await api.put(`/feedback/admin/${row.id}`, body);
      onSaved(data);
      if (body.reply !== undefined) {
        setReply('');
        toast[data.mailed ? 'success' : 'info'](data.mailed ? 'أُرسل الرد إلى بريد المستفيد' : (row.email ? 'حُفظ الرد — تعذّر إرسال البريد، تواصل معه بالجوال' : 'حُفظ الرد — لا يوجد بريد، تواصل معه بالجوال أو واتساب'));
      } else if (okMsg) toast.success(okMsg);
    } catch (e) {
      toast.error(errOf(e, 'تعذّر الحفظ'));
    } finally { setBusy(''); }
  };
  const remove = async () => {
    if (!window.confirm(`حذف الرسالة ${row.no} نهائيًا؟`)) return;
    setBusy('del');
    try { await api.delete(`/feedback/admin/${row.id}`); toast.success('تم الحذف'); onDeleted(row.id); }
    catch (e) { toast.error(errOf(e, 'تعذّر الحذف')); setBusy(''); }
  };
  const wa = waLink(row.phone);

  return createPortal(
    <div className="fbk-overlay fbk-adm" data-theme={theme} dir="rtl" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="fbk-box" role="dialog" aria-modal="true" aria-label={`${row.no} — ${row.subject}`}>
        <header className="fbk-head">
          <div>
            <h2><span dir="ltr">{row.no}</span> · {row.subject}</h2>
            <p><span className={`fbk-tag fbk-type--${row.type}`}>{TYPE[row.type]?.icon} {TYPE[row.type]?.ar}</span> · {row.categoryAr} · {when(row.createdAt)}</p>
          </div>
          <button type="button" className="fbk-x" onClick={onClose} aria-label="إغلاق">✕</button>
        </header>
        <div className="fbk-body fbk-form">
          <div className="fbk-msg">{row.message}</div>
          <dl className="fbk-dl">
            <div><dt>الاسم</dt><dd>{row.name}</dd></div>
            {row.phone && <div><dt>الجوال</dt><dd><a href={`tel:${row.phone}`} dir="ltr">{row.phone}</a>{wa && <> · <a href={wa} target="_blank" rel="noopener noreferrer">واتساب</a></>}</dd></div>}
            {row.email && <div><dt>البريد</dt><dd><a href={`mailto:${row.email}`} dir="ltr">{row.email}</a></dd></div>}
            <div><dt>يفضّل الرد</dt><dd>{PREF[row.contactPref] || row.contactPref}</dd></div>
            {row.reference && <div><dt>طلب مرتبط</dt><dd dir="ltr">{row.reference}</dd></div>}
            <div><dt>الحالة</dt><dd><span className={`fbk-st st-${row.status}`}>{STATUS[row.status]}</span>{row.closedAt ? ` · ${when(row.closedAt)}` : ''}</dd></div>
          </dl>

          {row.reply && (
            <div className="fbk-reply-was">
              <b>الرد المرسل — {row.repliedBy || 'الإدارة'} · {when(row.repliedAt)} {row.replyEmailed ? '· ✉️ وصل بالبريد' : '· لم يُرسل بالبريد'}</b>
              <p>{row.reply}</p>
            </div>
          )}

          {row.status !== 'closed' && (
            <label className="fbk-field">
              <span className="fbk-label">{row.reply ? 'رد إضافي' : 'الرد على المستفيد'} <small>{row.email ? '(يُرسل إلى بريده)' : '(لا يوجد بريد — يُحفظ هنا وتواصل معه بالجوال)'}</small></span>
              <textarea rows={4} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="اكتب الرد…" />
              <span><button type="button" className="fbk-btn primary sm" disabled={reply.trim().length < 2 || !!busy} onClick={() => save({ reply }, 'reply')}>{busy === 'reply' ? 'جارٍ الإرسال…' : 'إرسال الرد'}</button></span>
            </label>
          )}

          <label className="fbk-field">
            <span className="fbk-label">ملاحظة داخلية <small>(لا تُرسل للمستفيد)</small></span>
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            {note !== (row.internalNote || '') && <span><button type="button" className="fbk-btn ghost sm" disabled={!!busy} onClick={() => save({ internalNote: note }, 'note', 'حُفظت الملاحظة')}>حفظ الملاحظة</button></span>}
          </label>
        </div>
        <footer className="fbk-foot">
          <button type="button" className="fbk-btn ghost sm fbk-del" onClick={remove} disabled={!!busy}>حذف</button>
          <span className="fbk-foot-r">
            {row.status === 'new' && <button type="button" className="fbk-btn ghost" disabled={!!busy} onClick={() => save({ status: 'in_progress' }, 'st', 'نُقلت إلى قيد المتابعة')}>قيد المتابعة</button>}
            {row.status !== 'closed'
              ? <button type="button" className="fbk-btn primary" disabled={!!busy} onClick={() => save({ status: 'closed' }, 'st', 'أُغلقت الرسالة')}>إغلاق</button>
              : <button type="button" className="fbk-btn ghost" disabled={!!busy} onClick={() => save({ status: 'in_progress' }, 'st', 'أُعيد فتحها')}>إعادة فتح</button>}
          </span>
        </footer>
      </div>
    </div>,
    document.body
  );
};

export default AdminFeedback;

import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import api from '../../config/api';
import { useHostTheme } from '../TrainingKits/KitParts';
import MasterShareBar from '../shared/MasterShareBar';
import '../TrainingKits/TrainingKits.css';
import './ManagerHub.css';
import './ExecutiveInbox.css';

/**
 * «رسائل المدير الأعلى» — what the top manager sends from the shared overview
 * page («مراسلة المسؤول التنفيذي»): notes, requests and alerts with their
 * attachments. Read, reply (shown on the overview page, e-mailed when the
 * sender left an address) and mark done. The share link of the overview
 * page sits on top — the same link as in the admin page.
 */

const KIND = { note: ['ملاحظة', 'cyan'], request: ['طلب', 'violet'], alert: ['تنبيه', 'amber'] };
const PRIORITY = { normal: ['عادي', 'muted'], important: ['مهم', 'amber'], urgent: ['عاجل', 'red'] };
const FILTERS = [['open', 'المفتوحة'], ['new', 'جديدة'], ['done', 'منجزة'], ['all', 'الكل']];
const errText = (err, fb) => err?.response?.data?.messageAr || err?.response?.data?.message || fb;
const fmt = (d) => (d ? new Date(d).toLocaleString('ar-SA-u-ca-gregory-nu-latn', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`);

const download = async (f) => {
  try {
    const { data } = await api.get(`/executive-messages/files/${f.fileId}`, { responseType: 'blob' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(data);
    a.download = f.name || 'file';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch (err) { toast.error(errText(err, 'تعذّر تنزيل الملف')); }
};

const Message = ({ m, onChanged }) => {
  const [open, setOpen] = useState(m.status === 'new');
  const [reply, setReply] = useState('');
  const [done, setDone] = useState(true);
  const [busy, setBusy] = useState(false);
  const [kind, kTone] = KIND[m.kind] || KIND.note;
  const [pr, pTone] = PRIORITY[m.priority] || PRIORITY.normal;
  useEffect(() => {
    if (open && m.status === 'new') api.post(`/executive-messages/${m.messageId}/read`).then(() => onChanged(true)).catch(() => {});
  }, [open, m.status, m.messageId, onChanged]);
  const send = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`/executive-messages/${m.messageId}/reply`, { reply, done });
      toast.success(data.messageAr || 'أُرسل الرد');
      setReply('');
      onChanged();
    } catch (err) { toast.error(errText(err, 'تعذّر إرسال الرد')); }
    setBusy(false);
  };
  const setStatus = async (status) => {
    setBusy(true);
    try { await api.post(`/executive-messages/${m.messageId}/status`, { status }); onChanged(); } catch (err) { toast.error(errText(err, 'تعذّر الحفظ')); }
    setBusy(false);
  };
  return (
    <article className={`ei-msg st-${m.status} pr-${m.priority}`}>
      <button type="button" className="ei-msg-head" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        {m.status === 'new' && <i className="ei-dot" aria-label="جديدة" />}
        <span className={`tk-pill ${kTone}`}>{kind}</span>
        {m.priority !== 'normal' && <span className={`tk-pill ${pTone}`}>{pr}</span>}
        <b className="ei-subject">{m.subject}</b>
        <span className="ei-meta">{m.senderName || 'المدير الأعلى'} · {fmt(m.createdAt)}</span>
        {m.status === 'done' ? <span className="tk-pill mint">✓ منجزة</span> : m.repliedAt ? <span className="tk-pill cyan">تم الرد</span> : null}
        {m.files?.length > 0 && <span className="ei-clip" aria-label={`${m.files.length} مرفقات`}>📎 {m.files.length}</span>}
      </button>
      {open && (
        <div className="ei-msg-body">
          <p className="ei-text">{m.body}</p>
          {m.files?.length > 0 && (
            <div className="ei-files">
              {m.files.map(f => <button type="button" key={f.fileId} className="ei-file" onClick={() => download(f)}>⬇ <b>{f.name}</b> <small dir="ltr">{fmtSize(f.size)}</small></button>)}
            </div>
          )}
          <div className="ei-facts">
            {m.senderEmail && <span>بريد المرسل: <b dir="ltr">{m.senderEmail}</b></span>}
            {m.readAt && <span>قُرئت {fmt(m.readAt)}{m.readBy ? ` — ${m.readBy}` : ''}</span>}
            {m.managerEmailOk === false && <span className="ei-warn">لم يصل إشعار البريد للمدير</span>}
          </div>
          {m.reply && (
            <div className="ei-reply">
              <b>ردّك — {m.repliedBy} · {fmt(m.repliedAt)}</b>
              <p>{m.reply}</p>
              <small>{m.replyEmailOk === true ? '✓ وصل بالبريد للمرسل · ' : m.replyEmailOk === false ? '✕ لم يُرسل بالبريد · ' : ''}يظهر في صفحة النظرة الشاملة</small>
            </div>
          )}
          <div className="ei-compose">
            <label htmlFor={`ei-r-${m.messageId}`}>{m.reply ? 'تحديث الرد' : 'الرد'}</label>
            <textarea id={`ei-r-${m.messageId}`} className="tk-in" rows={3} value={reply} maxLength={8000} onChange={(e) => setReply(e.target.value)}
              placeholder={m.senderEmail ? 'يظهر الرد في صفحة النظرة الشاملة ويصل لبريد المرسل' : 'يظهر الرد في صفحة النظرة الشاملة'} />
            <div className="ei-actions">
              <label className="ei-check"><input type="checkbox" checked={done} onChange={(e) => setDone(e.target.checked)} /> تعليمها «منجزة» مع الرد</label>
              <button type="button" className="tk-btn primary sm" disabled={busy || reply.trim().length < 2} onClick={send}>{busy ? 'جارٍ الإرسال…' : 'إرسال الرد'}</button>
              {m.status !== 'done'
                ? <button type="button" className="tk-btn ghost sm" disabled={busy} onClick={() => setStatus('done')}>✓ منجزة دون رد</button>
                : <button type="button" className="tk-btn ghost sm" disabled={busy} onClick={() => setStatus('read')}>↺ إعادة فتحها</button>}
            </div>
          </div>
        </div>
      )}
    </article>
  );
};

const ExecutiveInbox = ({ onCount }) => {
  const theme = useHostTheme();
  const [filter, setFilter] = useState('open');
  const [data, setData] = useState(null);
  const load = useCallback(async (quiet) => {
    try {
      const { data: d } = await api.get('/executive-messages', { params: { status: filter } });
      setData(d);
      onCount?.(d.counts?.new || 0);
    } catch (err) { if (!quiet) toast.error(errText(err, 'تعذّر تحميل الرسائل')); setData(x => x || { messages: [], counts: {} }); }
  }, [filter, onCount]);
  useEffect(() => { load(); const id = setInterval(() => load(true), 60000); return () => clearInterval(id); }, [load]);
  const c = data?.counts || {};
  return (
    <div className="tk mh ei" data-theme={theme} dir="rtl">
      <div className="mh-hero">
        <div>
          <small>صفحة النظرة الشاملة</small>
          <h2>رسائل المدير الأعلى</h2>
          <p>ما يرسله المدير الأعلى من صفحة النظرة الشاملة عبر «مراسلة المسؤول التنفيذي»: ملاحظات وطلبات وتنبيهات. يصلك بكل رسالة إشعار وبريد، وردّك يظهر له في الصفحة نفسها.</p>
        </div>
      </div>
      <MasterShareBar
        isRTL
        tokenUrl="/admin/overview-share"
        rotateUrl="/admin/overview-share/rotate"
        tokenField="token"
        pagePath="/public/overview/"
        title="رابط النظرة الشاملة — شاركه مع المدير الأعلى"
        hint="صفحة تعرض كل تفاصيل فاب لاب مباشرة، وفيها «مراسلة المسؤول التنفيذي» التي تصل رسائلها هنا. «رابط جديد» يُبطل الرابط القديم."
        copiedMessage="تم نسخ رابط النظرة الشاملة"
      />
      <div className="tk-seg ei-filters" role="radiogroup" aria-label="تصفية الرسائل">
        {FILTERS.map(([k, label]) => (
          <button type="button" key={k} role="radio" aria-checked={filter === k} onClick={() => setFilter(k)}>
            {label} <b>{c[k] ?? 0}</b>
          </button>
        ))}
      </div>
      {!data ? <div className="mh-empty">جارٍ التحميل…</div> : data.messages.length ? (
        <div className="ei-list">{data.messages.map(m => <Message key={m.messageId} m={m} onChanged={load} />)}</div>
      ) : (
        <div className="mh-empty">{filter === 'open' ? 'لا توجد رسائل مفتوحة — شارك رابط النظرة الشاملة مع المدير الأعلى ليراسلك منه' : 'لا توجد رسائل هنا'}</div>
      )}
    </div>
  );
};

export default ExecutiveInbox;

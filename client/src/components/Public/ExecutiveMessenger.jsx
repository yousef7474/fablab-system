import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';

/**
 * «مراسلة المسؤول التنفيذي» on the shared overview page: the top manager
 * sends a note / request / alert (with attachments) to the FabLab manager —
 * it lands in the manager page («رسائل المدير الأعلى»), with an e-mail —
 * and sees here what was sent, whether it was read, and the replies.
 */

const KINDS = [['note', 'ملاحظة', 'Note'], ['request', 'طلب', 'Request'], ['alert', 'تنبيه', 'Alert']];
const PRIORITIES = [['normal', 'عادي', 'Normal'], ['important', 'مهم', 'Important'], ['urgent', 'عاجل', 'Urgent']];
const MAX_FILES = 5;
const MAX_FILE = 10 * 1024 * 1024;
const SEEN_KEY = 'execSeenReplies';
const ME_KEY = 'execSender';
const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`);
const readSeen = () => { try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); } catch { return []; } };
const toBase64 = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
  r.onerror = reject;
  r.readAsDataURL(file);
});

const Svg = ({ children, size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
const MailIcon = (p) => <Svg {...p}><path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" /><polyline points="22,6 12,13 2,6" /></Svg>;

const ExecutiveMessenger = ({ token, apiUrl, isRTL, t }) => {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState('new');
  const [list, setList] = useState(null);
  const [seen, setSeen] = useState(readSeen);
  const me = (() => { try { return JSON.parse(localStorage.getItem(ME_KEY) || '{}'); } catch { return {}; } })();
  const [f, setF] = useState({ kind: 'note', priority: 'normal', subject: '', body: '', senderName: me.name || '', senderEmail: me.email || '' });
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null); // { ok, text }
  const panel = useRef(null);
  const btn = useRef(null);
  const base = `${apiUrl}/public/overview/${token}/messages`;

  const load = useCallback(async () => {
    try {
      const { data } = await axios.get(base);
      setList(data.messages || []);
    } catch { setList((l) => l || []); }
  }, [base]);
  useEffect(() => { load(); const id = setInterval(load, 120000); return () => clearInterval(id); }, [load]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    setTimeout(() => panel.current?.querySelector('[data-autofocus]')?.focus(), 50);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const unseen = (list || []).filter(m => m.repliedAt && !seen.includes(`${m.messageId}:${m.repliedAt}`));
  useEffect(() => {
    if (!open || view !== 'sent' || !unseen.length) return;
    const next = [...new Set([...seen, ...unseen.map(m => `${m.messageId}:${m.repliedAt}`)])].slice(-300);
    localStorage.setItem(SEEN_KEY, JSON.stringify(next));
    setSeen(next);
  }, [open, view, unseen, seen]);

  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }));
  const pick = (e) => {
    const chosen = Array.from(e.target.files || []);
    e.target.value = '';
    const ok = [];
    for (const file of chosen) {
      if (file.size > MAX_FILE) { setMsg({ ok: false, text: t(`«${file.name}» أكبر من 10 MB`, `"${file.name}" is over 10 MB`) }); continue; }
      ok.push(file);
    }
    setFiles(fs => [...fs, ...ok].slice(0, MAX_FILES));
  };
  const send = async (e) => {
    e.preventDefault();
    setMsg(null);
    if (f.subject.trim().length < 2 || f.body.trim().length < 2) { setMsg({ ok: false, text: t('اكتب العنوان ونص الرسالة', 'Write a subject and a message') }); return; }
    setBusy(true);
    try {
      const payload = { ...f, files: await Promise.all(files.map(async (x) => ({ name: x.name, type: x.type, data: await toBase64(x) }))) };
      const { data } = await axios.post(base, payload);
      localStorage.setItem(ME_KEY, JSON.stringify({ name: f.senderName.trim(), email: f.senderEmail.trim() }));
      setF(x => ({ ...x, subject: '', body: '', kind: 'note', priority: 'normal' }));
      setFiles([]);
      setMsg({ ok: true, text: data.messageAr || t('وصلت رسالتك', 'Message sent') });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err?.response?.data?.messageAr || t('تعذّر الإرسال، حاول مرة أخرى', 'Could not send, try again') });
    }
    setBusy(false);
  };

  const statusOf = (m) => (m.status === 'done' ? [t('تم — منجز', 'Done'), 'green'] : m.repliedAt ? [t('تم الرد', 'Replied'), 'navy'] : m.readAt ? [t('قرأها المسؤول', 'Read'), 'navy'] : [t('وصلت', 'Delivered'), 'slate']);
  const fmt = (d) => new Date(d).toLocaleString(isRTL ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

  return (
    <>
      <button type="button" ref={btn} className="mo-exec-btn" onClick={() => { setOpen(true); setView(unseen.length ? 'sent' : 'new'); }}
        aria-haspopup="dialog" title={t('مراسلة المسؤول التنفيذي', 'Message the executive in charge')}>
        <MailIcon size={16} /><span>{t('مراسلة المسؤول التنفيذي', 'Message the executive')}</span>
        {unseen.length > 0 && <b className="mo-exec-dot" aria-label={t(`${unseen.length} رد جديد`, `${unseen.length} new replies`)}>{unseen.length}</b>}
      </button>
      {open && createPortal(
        <div className="mo-exec-layer" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <section className="mo-exec" role="dialog" aria-modal="true" aria-labelledby="mo-exec-title" ref={panel} dir={isRTL ? 'rtl' : 'ltr'}>
            <header className="mo-exec-head">
              <div>
                <h2 id="mo-exec-title"><MailIcon size={18} /> {t('مراسلة المسؤول التنفيذي', 'Message the executive in charge')}</h2>
                <p>{t('ملاحظاتك وطلباتك وتنبيهاتك تصل مباشرة إلى لوحة مدير فاب لاب مع إشعار بالبريد، وتظهر ردوده هنا.', 'Your notes, requests and alerts reach the FabLab manager\'s page with an e-mail; the replies appear here.')}</p>
              </div>
              <button type="button" className="mo-icon-btn" onClick={() => setOpen(false)} aria-label={t('إغلاق', 'Close')}><Svg><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></Svg></button>
            </header>
            <div className="mo-seg mo-exec-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={view === 'new'} className={view === 'new' ? 'is-on' : ''} onClick={() => setView('new')}>{t('رسالة جديدة', 'New message')}</button>
              <button type="button" role="tab" aria-selected={view === 'sent'} className={view === 'sent' ? 'is-on' : ''} onClick={() => setView('sent')}>
                {t('الرسائل المرسلة', 'Sent')} <small>{(list || []).length}</small>{unseen.length > 0 && <b className="mo-exec-dot">{unseen.length}</b>}
              </button>
            </div>

            {view === 'new' ? (
              <form className="mo-exec-form" onSubmit={send}>
                <fieldset>
                  <legend>{t('نوع الرسالة', 'Type')}</legend>
                  <div className="mo-exec-chips">
                    {KINDS.map(([k, ar, en]) => <button type="button" key={k} className={`mo-exec-chip k-${k} ${f.kind === k ? 'is-on' : ''}`} aria-pressed={f.kind === k} onClick={() => setF(x => ({ ...x, kind: k }))}>{t(ar, en)}</button>)}
                  </div>
                </fieldset>
                <fieldset>
                  <legend>{t('الأولوية', 'Priority')}</legend>
                  <div className="mo-exec-chips">
                    {PRIORITIES.map(([k, ar, en]) => <button type="button" key={k} className={`mo-exec-chip p-${k} ${f.priority === k ? 'is-on' : ''}`} aria-pressed={f.priority === k} onClick={() => setF(x => ({ ...x, priority: k }))}>{t(ar, en)}</button>)}
                  </div>
                </fieldset>
                <label><span>{t('العنوان', 'Subject')} <i>*</i></span><input data-autofocus value={f.subject} maxLength={200} onChange={set('subject')} placeholder={t('مثال: متابعة تجهيزات معرض الابتكار', 'e.g. Follow-up on the exhibition setup')} /></label>
                <label><span>{t('الرسالة', 'Message')} <i>*</i></span><textarea rows={6} value={f.body} maxLength={8000} onChange={set('body')} placeholder={t('اكتب ملاحظتك أو طلبك بالتفصيل…', 'Write your note or request…')} /></label>
                <div className="mo-exec-row">
                  <label><span>{t('الاسم (اختياري)', 'Your name (optional)')}</span><input value={f.senderName} maxLength={200} onChange={set('senderName')} /></label>
                  <label><span>{t('بريدك لاستلام الرد (اختياري)', 'Your e-mail for the reply (optional)')}</span><input type="email" dir="ltr" value={f.senderEmail} maxLength={200} onChange={set('senderEmail')} placeholder="name@example.com" /></label>
                </div>
                <div className="mo-exec-files">
                  <label className="mo-exec-attach">
                    <Svg><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" /></Svg>
                    {t('إرفاق ملفات', 'Attach files')}
                    <input type="file" multiple hidden onChange={pick} disabled={files.length >= MAX_FILES} />
                  </label>
                  <small>{t(`حتى ${MAX_FILES} ملفات، 10 MB للملف`, `Up to ${MAX_FILES} files, 10 MB each`)}</small>
                  {files.map((x, i) => (
                    <span key={`${x.name}-${i}`} className="mo-exec-file">{x.name} <small dir="ltr">{fmtSize(x.size)}</small>
                      <button type="button" aria-label={t(`إزالة ${x.name}`, `Remove ${x.name}`)} onClick={() => setFiles(fs => fs.filter((_, j) => j !== i))}>✕</button>
                    </span>
                  ))}
                </div>
                {msg && <p className={`mo-exec-msg ${msg.ok ? 'is-ok' : 'is-err'}`} role="status">{msg.text}</p>}
                <button type="submit" className="mo-exec-send" disabled={busy}>{busy ? t('جارٍ الإرسال…', 'Sending…') : t('إرسال إلى المسؤول التنفيذي', 'Send')}</button>
              </form>
            ) : (
              <div className="mo-exec-list">
                {list == null ? <p className="mo-exec-empty">{t('جارٍ التحميل…', 'Loading…')}</p> : !list.length ? <p className="mo-exec-empty">{t('لم تُرسل أي رسالة بعد', 'Nothing sent yet')}</p> : list.map(m => {
                  const [st, tone] = statusOf(m);
                  const kind = KINDS.find(k => k[0] === m.kind) || KINDS[0];
                  const pr = PRIORITIES.find(p => p[0] === m.priority) || PRIORITIES[0];
                  const isNew = m.repliedAt && unseen.some(u => u.messageId === m.messageId);
                  return (
                    <article key={m.messageId} className={`mo-exec-item ${isNew ? 'is-new' : ''}`}>
                      <div className="mo-exec-item-top">
                        <span className={`mo-exec-chip k-${m.kind} is-on sm`}>{t(kind[1], kind[2])}</span>
                        {m.priority !== 'normal' && <span className={`mo-exec-chip p-${m.priority} is-on sm`}>{t(pr[1], pr[2])}</span>}
                        <span className={`mo-exec-status tone-${tone}`}>{st}</span>
                        <time>{fmt(m.createdAt)}</time>
                      </div>
                      <h3>{m.subject}</h3>
                      <p className="mo-exec-body">{m.body}</p>
                      {m.files?.length > 0 && (
                        <div className="mo-exec-files">
                          {m.files.map(x => <a key={x.fileId} className="mo-exec-file" href={`${base}/files/${x.fileId}`} download={x.name}>⬇ {x.name} <small dir="ltr">{fmtSize(x.size)}</small></a>)}
                        </div>
                      )}
                      {m.reply && (
                        <div className="mo-exec-reply">
                          <b>{t('رد', 'Reply from')} {m.repliedBy || t('المسؤول التنفيذي', 'the executive')}{isNew ? <em>{t(' — جديد', ' — new')}</em> : null}</b>
                          <p>{m.reply}</p>
                          <time>{fmt(m.repliedAt)}</time>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>,
        // At the page root (keeps the theme tokens): the top bar's backdrop-filter
        // would trap a fixed layer inside it.
        btn.current?.closest('.mo-root') || document.body
      )}
    </>
  );
};

export default ExecutiveMessenger;

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import api from '../../config/api';
import './Feedback.css';

// «الشكاوى والاستفسارات والاقتراحات» — a guided form opened from the
// registration page: the type, then the details (suggested subjects,
// questions that help, a template to fill), then how to reach them.
// Sent to POST /api/feedback (server/controllers/feedbackController.js).

const TYPES = [
  { key: 'complaint', icon: '⚠️', ar: 'شكوى', en: 'Complaint', hintAr: 'واجهت مشكلة في خدمة أو موعد أو تعامل؟ أخبرنا بما حدث لنعالجه.', hintEn: 'A problem with a service, an appointment or how you were treated? Tell us so we can fix it.' },
  { key: 'inquiry', icon: '❓', ar: 'استفسار', en: 'Inquiry', hintAr: 'سؤال عن خدمة أو تسجيل أو موعد؟ نجيبك في أقرب وقت.', hintEn: 'A question about a service, a registration or an appointment? We will answer soon.' },
  { key: 'suggestion', icon: '💡', ar: 'اقتراح للتطوير', en: 'Suggestion', hintAr: 'فكرة تحسّن خدماتنا أو المنصة؟ شاركنا بها.', hintEn: 'An idea to improve our services or the platform? Share it.' }
];
const CATEGORIES = [
  ['registration', 'التسجيل والمواعيد', 'Registration & appointments'],
  ['workshops', 'الورش التدريبية', 'Workshops'],
  ['consultations', 'الاستشارات', 'Consultations'],
  ['borrowing', 'الاستعارة', 'Borrowing'],
  ['print3d', 'الطباعة والمتجر', '3D printing & store'],
  ['facility', 'المرافق والأجهزة', 'Facilities & machines'],
  ['staff', 'التعامل والخدمة', 'Staff & service'],
  ['platform', 'الموقع والمنصة', 'Website & platform'],
  ['other', 'أخرى', 'Other']
];
const SUBJECTS = {
  complaint: [['تأخر الرد على طلبي', 'My request had no answer'], ['إلغاء أو تغيير موعد', 'An appointment was cancelled or changed'], ['مشكلة في جهاز أو أداة', 'A machine or tool problem'], ['ملاحظة على التعامل', 'About how I was treated']],
  inquiry: [['طريقة التسجيل', 'How to register'], ['مواعيد العمل', 'Opening hours'], ['الرسوم والأسعار', 'Fees and prices'], ['حالة طلبي', 'The status of my request']],
  suggestion: [['خدمة جديدة', 'A new service'], ['تحسين المنصة', 'Improve the platform'], ['ورشة أو برنامج مقترح', 'A workshop or program idea'], ['تحسين المكان', 'Improve the place']]
};
const HELP = {
  complaint: [['ماذا حدث بالضبط؟', 'What exactly happened?'], ['متى وأين؟ (التاريخ، القسم، الخدمة)', 'When and where? (date, section, service)'], ['هل تواصلت مع أحد قبل ذلك؟', 'Did you contact anyone about it?'], ['ما الحل الذي تتوقعه؟', 'What would you like us to do?']],
  inquiry: [['ما سؤالك؟', 'What is your question?'], ['عن أي خدمة أو قسم؟', 'Which service or section?'], ['أي تفاصيل تساعدنا على الإجابة بدقة', 'Anything that helps us answer precisely']],
  suggestion: [['ما الاقتراح؟', 'What is the idea?'], ['ما المشكلة التي يحلها أو الفائدة منه؟', 'What does it solve or improve?'], ['كيف ترى تطبيقه؟', 'How could it work?']]
};
const TEMPLATE = {
  complaint: ['ماذا حدث:\n\n\nمتى وأين:\n\n\nما الحل الذي أتوقعه:\n', 'What happened:\n\n\nWhen and where:\n\n\nWhat I expect:\n'],
  inquiry: ['سؤالي:\n\n\nتفاصيل تساعد على الإجابة:\n', 'My question:\n\n\nDetails that help:\n'],
  suggestion: ['الاقتراح:\n\n\nالفائدة المتوقعة:\n\n\nكيف يمكن تطبيقه:\n', 'The idea:\n\n\nThe benefit:\n\n\nHow it could work:\n']
};
const PREFS = [['email', 'البريد الإلكتروني', 'Email', '✉️'], ['whatsapp', 'واتساب', 'WhatsApp', '🟢'], ['phone', 'اتصال هاتفي', 'Phone call', '📞']];
const MIN_MSG = 15;
const DRAFT_KEY = 'fbDraft';
const EMPTY = { type: '', category: '', subject: '', message: '', reference: '', name: '', phone: '', email: '', contactPref: 'email', website: '' };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const toLatin = (v) => String(v || '').replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c));
const phoneOk = (v) => /^(05\d{8}|(\+?966)5\d{8})$/.test(toLatin(v).replace(/[\s-]/g, ''));

const FeedbackForm = ({ open, onClose, isRTL = true, theme = 'light', preset = null }) => {
  const tx = (ar, en) => (isRTL ? ar : en);
  const [step, setStep] = useState(0);
  const [f, setF] = useState(EMPTY);
  const [err, setErr] = useState({});
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(null);
  const [serverErr, setServerErr] = useState('');
  const msgRef = useRef(null);
  const boxRef = useRef(null);

  // Opening: the saved draft (closed by mistake), or the lookup's name / phone.
  useEffect(() => {
    if (!open) return;
    let draft = null;
    try { draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null'); } catch { /* none */ }
    setF({ ...EMPTY, ...(preset || {}), ...(draft || {}), website: '' });
    setStep(draft?.type ? 1 : 0);
    setErr({}); setServerErr(''); setDone(null);
    setTimeout(() => boxRef.current?.focus(), 30);
  }, [open, preset]);
  useEffect(() => {
    if (!open || done) return;
    try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ ...f, website: undefined })); } catch { /* ignore */ }
  }, [f, open, done]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const set = (k, v) => { setF(p => ({ ...p, [k]: v })); setErr(e => ({ ...e, [k]: undefined })); setServerErr(''); };
  const type = TYPES.find(t => t.key === f.type);
  const msgLen = f.message.trim().length;

  const checkDetails = () => {
    const e = {};
    if (f.subject.trim().length < 3) e.subject = tx('اكتب عنوانًا مختصرًا أو اختر واحدًا من المقترحات', 'Write a short subject or pick a suggestion');
    if (msgLen < MIN_MSG) e.message = tx(`اكتب تفاصيل أكثر (${MIN_MSG} حرفًا على الأقل)`, `Add more detail (${MIN_MSG} characters at least)`);
    setErr(e);
    return !Object.keys(e).length;
  };
  const checkContact = () => {
    const e = {};
    if (f.name.trim().length < 2) e.name = tx('اكتب اسمك', 'Your name');
    if (f.email.trim() && !EMAIL_RE.test(f.email.trim())) e.email = tx('البريد الإلكتروني غير صحيح', 'Invalid email');
    if (f.phone.trim() && !phoneOk(f.phone)) e.phone = tx('اكتب الجوال بصيغة 05xxxxxxxx', 'Use the format 05xxxxxxxx');
    if (!e.email && f.contactPref === 'email' && !f.email.trim()) e.email = tx('أضف بريدك أو اختر وسيلة تواصل أخرى', 'Add your email or choose another way');
    if (!e.phone && f.contactPref !== 'email' && !f.phone.trim()) e.phone = tx('أضف رقم جوالك أو اختر البريد', 'Add your mobile or choose email');
    setErr(e);
    return !Object.keys(e).length;
  };

  const insertTemplate = () => {
    const t = TEMPLATE[f.type]?.[isRTL ? 0 : 1];
    if (!t) return;
    set('message', f.message.trim() ? `${f.message.trim()}\n\n${t}` : t);
    setTimeout(() => { const el = msgRef.current; if (el) { el.focus(); const i = el.value.indexOf('\n') + 1; el.setSelectionRange(i, i); } }, 20);
  };

  const submit = async () => {
    if (!checkContact()) return;
    setSending(true); setServerErr('');
    try {
      const { data } = await api.post('/feedback', {
        ...f, phone: toLatin(f.phone).replace(/[\s-]/g, ''), email: f.email.trim(), subject: f.subject.trim(), message: f.message.trim()
      });
      try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
      setDone(data);
    } catch (e) {
      const d = e.response?.data || {};
      const msg = (isRTL ? d.messageAr : d.message) || tx('تعذّر الإرسال — تحقق من الاتصال وحاول مرة أخرى', 'Could not send — check your connection and try again');
      if (d.field) {
        setErr({ [d.field]: msg });
        if (['subject', 'message'].includes(d.field)) setStep(1);
      } else setServerErr(msg);
    } finally {
      setSending(false);
    }
  };

  const reset = () => { setF(EMPTY); setStep(0); setDone(null); };
  const host = useMemo(() => (typeof document !== 'undefined' ? (document.querySelector('.rgx') || document.body) : null), []);
  if (!open || !host) return null;

  const stepsBar = (
    <ol className="fbk-steps" aria-label={tx('خطوات الإرسال', 'Steps')}>
      {[tx('النوع', 'Type'), tx('التفاصيل', 'Details'), tx('التواصل', 'Contact')].map((l, i) => (
        <li key={l} className={i === step ? 'is-now' : i < step ? 'is-done' : ''}><span>{i < step ? '✓' : i + 1}</span>{l}</li>
      ))}
    </ol>
  );

  return createPortal(
    <div className="fbk-overlay" data-theme={theme} dir={isRTL ? 'rtl' : 'ltr'} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="fbk-box" role="dialog" aria-modal="true" aria-labelledby="fbk-title" tabIndex={-1} ref={boxRef}>
        <header className="fbk-head">
          <div>
            <h2 id="fbk-title">{tx('الشكاوى والاستفسارات والاقتراحات', 'Complaints, questions & suggestions')}</h2>
            <p>{tx('رأيك يهمنا — نقرأ كل رسالة ونرد عليك.', 'Your voice matters — we read every message and get back to you.')}</p>
          </div>
          <button type="button" className="fbk-x" onClick={onClose} aria-label={tx('إغلاق', 'Close')}>✕</button>
        </header>

        {done ? (
          <div className="fbk-done">
            <div className="fbk-done-ic" aria-hidden="true">✓</div>
            <h3>{tx('وصلت رسالتك، شكرًا لك', 'Message received — thank you')}</h3>
            <p>{tx('رقم المرجع لمتابعة رسالتك:', 'Your reference number:')}</p>
            <div className="fbk-ref">
              <b dir="ltr">{done.no}</b>
              <button type="button" onClick={() => { try { navigator.clipboard.writeText(done.no); } catch { /* ignore */ } }}>{tx('نسخ', 'Copy')}</button>
            </div>
            <p className="fbk-muted">
              {done.ackEmailed
                ? tx('أرسلنا تأكيدًا إلى بريدك الإلكتروني، وسنرد عليك بالوسيلة التي اخترتها.', 'We emailed you a confirmation and will reply the way you chose.')
                : tx('سنتواصل معك بالوسيلة التي اخترتها في أقرب وقت.', 'We will get back to you the way you chose, soon.')}
            </p>
            <div className="fbk-actions">
              <button type="button" className="fbk-btn ghost" onClick={reset}>{tx('إرسال رسالة أخرى', 'Send another')}</button>
              <button type="button" className="fbk-btn primary" onClick={onClose}>{tx('إغلاق', 'Close')}</button>
            </div>
          </div>
        ) : (
          <>
            {stepsBar}
            <div className="fbk-body">
              {step === 0 && (
                <div className="fbk-types" role="radiogroup" aria-label={tx('نوع الرسالة', 'Message type')}>
                  {TYPES.map(t => (
                    <button key={t.key} type="button" role="radio" aria-checked={f.type === t.key}
                      className={`fbk-type fbk-type--${t.key}${f.type === t.key ? ' is-on' : ''}`}
                      onClick={() => { set('type', t.key); setStep(1); }}>
                      <span className="fbk-type-ic" aria-hidden="true">{t.icon}</span>
                      <span className="fbk-type-t">{tx(t.ar, t.en)}</span>
                      <span className="fbk-type-d">{tx(t.hintAr, t.hintEn)}</span>
                    </button>
                  ))}
                </div>
              )}

              {step === 1 && type && (
                <div className="fbk-form">
                  <div className="fbk-field">
                    <span className="fbk-label">{tx('المجال', 'About')} <small>{tx('(اختياري)', '(optional)')}</small></span>
                    <div className="fbk-chips">
                      {CATEGORIES.map(([k, ar, en]) => (
                        <button key={k} type="button" className={`fbk-chip${f.category === k ? ' is-on' : ''}`} aria-pressed={f.category === k}
                          onClick={() => set('category', f.category === k ? '' : k)}>{tx(ar, en)}</button>
                      ))}
                    </div>
                  </div>
                  <label className="fbk-field">
                    <span className="fbk-label">{tx('العنوان', 'Subject')} <i>*</i></span>
                    <input type="text" value={f.subject} maxLength={200} onChange={(e) => set('subject', e.target.value)}
                      placeholder={tx(`عنوان مختصر لـ${type.ar}`, 'A short subject')} aria-invalid={!!err.subject} />
                    <span className="fbk-sugg">
                      {SUBJECTS[f.type].map(([ar, en]) => (
                        <button key={ar} type="button" onClick={() => set('subject', tx(ar, en))}>{tx(ar, en)}</button>
                      ))}
                    </span>
                    {err.subject && <span className="fbk-err">{err.subject}</span>}
                  </label>
                  <div className="fbk-field">
                    <span className="fbk-label">{tx('التفاصيل', 'Details')} <i>*</i></span>
                    <div className="fbk-help">
                      <div>
                        <b>{tx('ما يساعدنا على خدمتك أسرع:', 'What helps us help you faster:')}</b>
                        <ul>{HELP[f.type].map(([ar, en]) => <li key={ar}>{tx(ar, en)}</li>)}</ul>
                      </div>
                      <button type="button" className="fbk-btn ghost sm" onClick={insertTemplate}>📝 {tx('املأ بقالب جاهز', 'Use a template')}</button>
                    </div>
                    <textarea ref={msgRef} rows={7} value={f.message} maxLength={5000} onChange={(e) => set('message', e.target.value)}
                      placeholder={tx('اكتب رسالتك هنا…', 'Write your message…')} aria-invalid={!!err.message} />
                    <span className={`fbk-count${msgLen >= 60 ? ' good' : msgLen >= MIN_MSG ? ' ok' : ''}`}>
                      {msgLen >= 60 ? tx('✓ تفاصيل واضحة', '✓ Clear details') : msgLen >= MIN_MSG ? tx('أضف ما تستطيع من تفاصيل', 'Add any detail you can') : tx(`${MIN_MSG} حرفًا على الأقل`, `${MIN_MSG} characters at least`)}
                      <em dir="ltr">{msgLen}/5000</em>
                    </span>
                    {err.message && <span className="fbk-err">{err.message}</span>}
                  </div>
                  <label className="fbk-field">
                    <span className="fbk-label">{tx('رقم الطلب أو التسجيل المرتبط', 'Related request number')} <small>{tx('(إن وجد)', '(if any)')}</small></span>
                    <input type="text" dir="ltr" value={f.reference} maxLength={60} onChange={(e) => set('reference', e.target.value)} placeholder="R#123456" />
                  </label>
                </div>
              )}

              {step === 2 && type && (
                <div className="fbk-form">
                  <div className="fbk-summary">
                    <span className={`fbk-tag fbk-type--${f.type}`}>{type.icon} {tx(type.ar, type.en)}</span>
                    <b>{f.subject}</b>
                    <p>{f.message.trim().slice(0, 160)}{f.message.trim().length > 160 ? '…' : ''}</p>
                    <button type="button" className="fbk-link" onClick={() => setStep(1)}>{tx('تعديل', 'Edit')}</button>
                  </div>
                  <label className="fbk-field">
                    <span className="fbk-label">{tx('الاسم', 'Name')} <i>*</i></span>
                    <input type="text" value={f.name} maxLength={150} autoComplete="name" onChange={(e) => set('name', e.target.value)} aria-invalid={!!err.name} />
                    {err.name && <span className="fbk-err">{err.name}</span>}
                  </label>
                  <div className="fbk-row">
                    <label className="fbk-field">
                      <span className="fbk-label">{tx('رقم الجوال', 'Mobile')}</span>
                      <input type="tel" dir="ltr" value={f.phone} maxLength={20} autoComplete="tel" placeholder="05xxxxxxxx" onChange={(e) => set('phone', e.target.value)} aria-invalid={!!err.phone} />
                      {err.phone && <span className="fbk-err">{err.phone}</span>}
                    </label>
                    <label className="fbk-field">
                      <span className="fbk-label">{tx('البريد الإلكتروني', 'Email')}</span>
                      <input type="email" dir="ltr" value={f.email} maxLength={150} autoComplete="email" placeholder="name@example.com" onChange={(e) => set('email', e.target.value)} aria-invalid={!!err.email} />
                      {err.email && <span className="fbk-err">{err.email}</span>}
                    </label>
                  </div>
                  <div className="fbk-field">
                    <span className="fbk-label">{tx('كيف تفضّل أن نرد عليك؟', 'How should we reply?')}</span>
                    <div className="fbk-chips" role="radiogroup">
                      {PREFS.map(([k, ar, en, ic]) => (
                        <button key={k} type="button" role="radio" aria-checked={f.contactPref === k} className={`fbk-chip${f.contactPref === k ? ' is-on' : ''}`}
                          onClick={() => set('contactPref', k)}>{ic} {tx(ar, en)}</button>
                      ))}
                    </div>
                  </div>
                  {/* not for people: bots fill it */}
                  <input className="fbk-hp" type="text" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website} onChange={(e) => set('website', e.target.value)} />
                  <p className="fbk-muted">{tx('نستخدم بياناتك للرد على رسالتك فقط.', 'We use your details only to reply to you.')}</p>
                  {serverErr && <div className="fbk-alert" role="alert">{serverErr}</div>}
                </div>
              )}
            </div>

            <footer className="fbk-foot">
              {step > 0
                ? <button type="button" className="fbk-btn ghost" onClick={() => setStep(step - 1)}>{tx('رجوع', 'Back')}</button>
                : <span />}
              {step === 1 && <button type="button" className="fbk-btn primary" onClick={() => { if (checkDetails()) setStep(2); }}>{tx('التالي', 'Next')}</button>}
              {step === 2 && (
                <button type="button" className="fbk-btn primary" onClick={submit} disabled={sending}>
                  {sending ? tx('جارٍ الإرسال…', 'Sending…') : tx('إرسال الرسالة', 'Send message')}
                </button>
              )}
            </footer>
          </>
        )}
      </div>
    </div>,
    host
  );
};

export default FeedbackForm;

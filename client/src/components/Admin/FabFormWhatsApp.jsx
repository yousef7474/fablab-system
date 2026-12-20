import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { toast } from 'react-toastify';
import api from '../../config/api';
import { formatPhoneForWhatsApp } from '../../utils/whatsappHelper';

// «واتساب» for one person in a FabLab form's responses: a ready message —
// confirm the registration, remind of the event and ask to confirm or
// decline (the same attendance link as the reminder email), or a free
// message — opened in the admin's own WhatsApp (wa.me), then logged.
// «التالي» moves to the next person in the list, for going through a list
// one by one.

const I = ({ d, children }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d ? <path d={d} /> : children}</svg>
);
export const WA_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 0 0 4.74 1.21h.01c5.46 0 9.9-4.45 9.9-9.91A9.85 9.85 0 0 0 12.04 2zm0 18.15h-.01a8.2 8.2 0 0 1-4.19-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.23 8.23 0 0 1-1.26-4.38c0-4.54 3.7-8.24 8.25-8.24a8.2 8.2 0 0 1 8.24 8.25c0 4.54-3.7 8.23-8.24 8.23zm4.52-6.16c-.25-.12-1.47-.72-1.69-.81-.23-.08-.39-.12-.56.13-.16.25-.64.81-.79.97-.14.17-.29.19-.54.06-.25-.12-1.05-.39-1.99-1.23-.74-.66-1.23-1.47-1.38-1.72-.14-.25-.01-.38.11-.51.11-.11.25-.29.37-.43.13-.15.17-.25.25-.42.08-.17.04-.31-.02-.43-.06-.13-.56-1.34-.76-1.84-.2-.48-.41-.42-.56-.43h-.48c-.17 0-.43.06-.66.31-.22.25-.86.85-.86 2.07 0 1.22.89 2.4 1.01 2.56.12.17 1.75 2.67 4.23 3.74.59.26 1.05.41 1.41.52.59.19 1.13.16 1.56.1.48-.07 1.47-.6 1.67-1.18.21-.58.21-1.07.14-1.18-.06-.1-.22-.16-.47-.28z" /></svg>
);

const KINDS = [
  ['confirm', 'تأكيد التسجيل'],
  ['remind', 'تذكير وتأكيد الحضور'],
  ['custom', 'رسالة أخرى']
];
const KIND_LABEL = Object.fromEntries(KINDS);
const PHONE_LABEL = /جوال|هاتف|موبايل|واتس|رقم التواصل|phone|mobile|whats/i;
const NAME_LABEL = /الاسم|اسم|name/i;

const riyadhDay = (d) => new Date(new Date(d).getTime() + 3 * 3600e3).toISOString().slice(0, 10);
const whenText = (d) => (d ? new Date(d).toLocaleString('ar-SA-u-ca-gregory-nu-latn', {
  timeZone: 'Asia/Riyadh', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit'
}) : '');
const whenRel = (d) => {
  if (!d) return '';
  const days = Math.round((new Date(`${riyadhDay(d)}T00:00:00Z`) - new Date(`${riyadhDay(Date.now())}T00:00:00Z`)) / 864e5);
  if (days < 0) return '';
  return days === 0 ? 'اليوم' : days === 1 ? 'غدًا' : days === 2 ? 'بعد يومين' : days <= 10 ? `بعد ${days} أيام` : `بعد ${days} يومًا`;
};
const fmtAt = (d) => new Date(d).toLocaleString('ar-SA-u-ca-gregory-nu-latn', { timeZone: 'Asia/Riyadh', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

// The person's phone: a «رقم جوال» question first, else one labelled so.
export const phoneOf = (r, columns) => {
  const val = (c) => String(r.answers?.[c.id] ?? '').trim();
  const byType = columns.find(c => c.type === 'phone' && val(c));
  const byLabel = byType || columns.find(c => ['short', 'number'].includes(c.type) && PHONE_LABEL.test(c.label || '') && val(c));
  return byLabel ? val(byLabel) : '';
};
// WhatsApp-ready digits (Saudi numbers get 966), or '' when it can't be one.
export const waDigits = (phone) => {
  const d = formatPhoneForWhatsApp(String(phone || '').replace(/[٠-٩]/g, ch => '٠١٢٣٤٥٦٧٨٩'.indexOf(ch)));
  return d && d.length >= 10 && d.length <= 15 ? d : '';
};
const nameOf = (r, columns) => {
  if (r.respondentName) return String(r.respondentName).trim();
  const c = columns.find(x => x.type === 'short' && NAME_LABEL.test(x.label || '') && r.answers?.[x.id]);
  return c ? String(r.answers[c.id]).trim() : '';
};

const buildMessage = (kind, { form, r, name, link }) => {
  const hello = `مرحبًا${name ? ` ${name.split(/\s+/)[0]}` : ''} 👋`;
  const when = form.eventStartsAt ? whenText(form.eventStartsAt) : '';
  const ask = form.askAttendance !== false && link;
  if (kind === 'confirm') {
    return [
      hello,
      `نؤكد تسجيلك في «${form.title}» لدى فاب لاب الأحساء.`,
      `رقم التسجيل: ${r.reference}`,
      when ? `📅 الموعد: ${when}` : '',
      ask ? `\nلتأكيد حضورك أو الاعتذار، اضغط الرابط:\n${link}` : '',
      '\nنسعد بلقائك.'
    ].filter(Boolean).join('\n');
  }
  if (kind === 'remind') {
    const rel = whenRel(form.eventStartsAt);
    return [
      hello,
      `نذكّرك بموعد «${form.title}»${rel ? ` ${rel}` : ''}.`,
      when ? `📅 ${when}` : '',
      form.reminderMessage ? `\n${form.reminderMessage}` : '',
      r.attendance === 'yes' ? '\n✅ حضورك مؤكد — شكرًا لك.' : (ask ? `\nهل ستحضر؟ أكّد حضورك أو اعتذر من هنا:\n${link}` : ''),
      `\nرقم التسجيل: ${r.reference}`
    ].filter(Boolean).join('\n');
  }
  return [hello, '', `بخصوص تسجيلك في «${form.title}» (رقم ${r.reference}):`, ''].join('\n');
};

const FabFormWhatsApp = ({ form, response, list, columns, onClose, onLogged, onMove }) => {
  const [info, setInfo] = useState(null); // { attendUrl, contacts }
  const [kind, setKind] = useState(() => (form.eventStartsAt && new Date(form.eventStartsAt) > new Date() ? 'remind' : 'confirm'));
  const [text, setText] = useState('');
  const [phone, setPhone] = useState('');
  const r = response;
  const name = nameOf(r, columns);
  const withPhone = useMemo(() => list.filter(x => waDigits(phoneOf(x, columns))), [list, columns]);
  const pos = withPhone.findIndex(x => x.responseId === r.responseId);

  useEffect(() => {
    let live = true;
    setInfo(null);
    setPhone(phoneOf(r, columns));
    api.get(`/fablab-forms/responses/${r.responseId}/contact`)
      .then(({ data }) => { if (live) setInfo(data); })
      .catch(() => { if (live) setInfo({ attendUrl: '', contacts: r.contacts || [], failed: true }); });
    return () => { live = false; };
  }, [r, columns]);
  useEffect(() => {
    if (info) setText(buildMessage(kind, { form, r, name, link: info.attendUrl }));
  }, [kind, info, form, r, name]);

  const digits = waDigits(phone);
  const send = async () => {
    if (!digits) { toast.error('رقم الجوال غير صالح لواتساب'); return; }
    if (!text.trim()) { toast.error('اكتب نص الرسالة'); return; }
    window.open(`https://wa.me/${digits}?text=${encodeURIComponent(text.trim())}`, '_blank', 'noopener');
    try {
      const { data } = await api.post(`/fablab-forms/responses/${r.responseId}/contacts`, { kind });
      setInfo(i => ({ ...i, contacts: data.contacts }));
      onLogged(r.responseId, data.contacts);
    } catch { /* the message still went out; only the log failed */ }
  };
  const go = (step) => {
    const next = withPhone[pos + step];
    if (next) onMove(next);
  };
  const contacts = (info?.contacts || []).slice().reverse();

  return createPortal(
    <motion.div className="ffa-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <motion.div className="ffa-modal ffa-wa" dir="rtl" role="dialog" aria-modal="true" aria-label={`واتساب — ${name || r.reference}`} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
        <div className="ffa-modal-head">
          <div className="ffa-modal-title">
            <span className="ffa-kicker"><span className="ffa-wa-ico">{WA_ICON}</span>رسالة واتساب{pos >= 0 && withPhone.length > 1 ? ` · ${pos + 1} من ${withPhone.length}` : ''}</span>
            <h3>{name || '—'} <small dir="ltr">{r.reference}</small></h3>
          </div>
          <button type="button" className="ffa-x" onClick={onClose} aria-label="إغلاق"><I d="M18 6 6 18M6 6l12 12" /></button>
        </div>
        <div className="ffa-modal-body">
          <div className="ffa-wa-kinds ffa-filter" role="radiogroup" aria-label="نوع الرسالة">
            {KINDS.map(([k, label]) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{label}</button>
            ))}
          </div>
          <label className="ffa-field">
            <span>رقم الجوال</span>
            <input dir="ltr" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="05xxxxxxxx" aria-invalid={!digits} />
            <small className={digits ? '' : 'ffa-wa-bad'}>{digits ? <>يُرسل إلى <b dir="ltr">+{digits}</b></> : 'لا يوجد رقم جوال صالح في إجابات هذا الشخص — اكتبه هنا.'}</small>
          </label>
          <label className="ffa-field">
            <span>نص الرسالة <small>(يمكنك تعديله قبل الإرسال)</small></span>
            <textarea rows={9} value={text} onChange={(e) => setText(e.target.value)} disabled={!info} />
          </label>
          {info?.failed && <p className="ffa-note warn">تعذّر تجهيز رابط تأكيد الحضور — الرسالة تُرسل بدونه.</p>}
          {r.attendance && <p className="ffa-note">ردّه على الحضور: <b>{r.attendance === 'yes' ? 'سيحضر' : 'اعتذر'}</b></p>}
          {contacts.length > 0 && (
            <div className="ffa-wa-log">
              <b>سجل التواصل</b>
              <ul>
                {contacts.slice(0, 5).map((c, i) => <li key={i}><span className="ffa-wa-ico sm">{WA_ICON}</span>{KIND_LABEL[c.kind] || 'رسالة'} · {fmtAt(c.at)}{c.by ? ` · ${c.by}` : ''}</li>)}
              </ul>
            </div>
          )}
        </div>
        <div className="ffa-modal-foot">
          {withPhone.length > 1 && pos >= 0 && (
            <>
              <button type="button" className="ffa-btn ghost" onClick={() => go(-1)} disabled={pos <= 0}>→ السابق</button>
              <button type="button" className="ffa-btn ghost" onClick={() => go(1)} disabled={pos >= withPhone.length - 1}>التالي ←</button>
            </>
          )}
          <span className="ffa-grow" />
          <button type="button" className="ffa-btn ffa-wa-send" onClick={send} disabled={!info || !digits}>{WA_ICON}فتح في واتساب</button>
        </div>
      </motion.div>
    </motion.div>,
    document.querySelector('.admin-layout.fx') || document.body
  );
};

export default FabFormWhatsApp;

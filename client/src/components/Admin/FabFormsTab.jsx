import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'react-toastify';
import * as XLSX from 'xlsx';
import QRCode from 'react-qr-code';
import api from '../../config/api';
import { FormQuestions, visibleFields, tr, PayStep, FORM_TEXT, NO_ANSWER, fmtMoney } from '../FabForm/FabFormPage';
import '../FabForm/FabFormPage.css';
import './FabFormsTab.css';
import FabFormAttendance from './FabFormAttendance';
import FabFormCertificates from './FabFormCertificates';
import FabFormWhatsApp, { WA_ICON, phoneOf, waDigits } from './FabFormWhatsApp';

// Admin "نماذج فاب لاب": our own forms instead of Google Forms. Build a
// form (questions + settings), share /forms/:slug, switch it on / off or
// give it an open and close time, read the answers and export them to
// Excel. Managers build and switch; any admin can read and export.

const fmtDateTime = (d, isRTL) => (d ? new Date(d).toLocaleString(isRTL ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', {
  timeZone: 'Asia/Riyadh', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit'
}) : '—');
// <input type="datetime-local"> works in local time; the server stores UTC.
const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);
const isManager = () => {
  try { return ['manager', 'admin'].includes(JSON.parse(localStorage.getItem('adminData') || '{}').role); } catch { return false; }
};
const errMsg = (err, isRTL, fallback) => {
  const d = err?.response?.data;
  return (isRTL ? d?.messageAr : d?.message) || d?.messageAr || fallback;
};
const copyText = (text, isRTL) => {
  const ok = () => toast.success(isRTL ? 'تم نسخ الرابط' : 'Link copied');
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(ok, () => toast.error(isRTL ? 'تعذّر النسخ' : 'Copy failed'));
};
const newId = () => `f_${Math.random().toString(16).slice(2, 10)}`;
const CHOICE = ['radio', 'dropdown', 'checkbox'];
const TICKED = ['consent', 'terms'];
// A 1..n satisfaction scale (surveys): options are the step labels, lowest first.
const RATING_AR = ['غير راضٍ إطلاقاً', 'غير راضٍ', 'محايد', 'راضٍ', 'راضٍ جداً'];
const RATING_EN = ['Very dissatisfied', 'Dissatisfied', 'Neutral', 'Satisfied', 'Very satisfied'];
const TEXT_BLOCK = ['note', 'terms'];
const TERMS_TITLE = 'الشروط والأحكام';
const TERMS_TICK = 'قرأت الشروط والأحكام وأوافق عليها';
const PAY_STATE = {
  null: { ar: 'مفتوحة', en: 'Open', cls: 'live' },
  closed: { ar: 'مغلقة', en: 'Closed', cls: 'off' },
  expired: { ar: 'انتهى موعدها', en: 'Expired', cls: 'ended' },
  full: { ar: 'مكتملة', en: 'Full', cls: 'full' }
};

const I = ({ d, children }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d ? <path d={d} /> : children}</svg>
);

const TYPES = {
  short: { ar: 'إجابة قصيرة', en: 'Short answer', icon: <I d="M4 7V5h16v2M9 19h6M12 5v14" /> },
  paragraph: { ar: 'فقرة', en: 'Paragraph', icon: <I d="M4 6h16M4 10h16M4 14h16M4 18h10" /> },
  email: { ar: 'بريد إلكتروني', en: 'Email', icon: <I><circle cx="12" cy="12" r="4" /><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8" /></I> },
  phone: { ar: 'رقم جوال', en: 'Phone', icon: <I><rect x="6" y="2" width="12" height="20" rx="2.5" /><path d="M11 18h2" /></I> },
  number: { ar: 'رقم', en: 'Number', icon: <I d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18" /> },
  date: { ar: 'تاريخ', en: 'Date', icon: <I><rect x="3" y="4" width="18" height="18" rx="2.5" /><path d="M16 2v4M8 2v4M3 10h18" /></I> },
  time: { ar: 'وقت', en: 'Time', icon: <I><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></I> },
  radio: { ar: 'اختيار واحد', en: 'Multiple choice', icon: <I><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="3.5" fill="currentColor" /></I> },
  dropdown: { ar: 'قائمة منسدلة', en: 'Dropdown', icon: <I><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="m9 11 3 3 3-3" /></I> },
  checkbox: { ar: 'اختيار متعدد', en: 'Checkboxes', icon: <I><rect x="3" y="3" width="18" height="18" rx="4" /><path d="m8 12 3 3 5-6" /></I> },
  consent: { ar: 'إقرار / موافقة', en: 'Consent', icon: <I><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="m9 12 2 2 4-4" /></I> },
  section: { ar: 'عنوان قسم', en: 'Section heading', icon: <I d="M4 6h16M4 12h10M4 18h7" /> },
  note: { ar: 'ملاحظة', en: 'Note', icon: <I><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></I> },
  terms: { ar: 'الشروط والأحكام', en: 'Terms & conditions', icon: <I><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h4" /></I> },
  rating: { ar: 'تقييم (1 إلى 5)', en: 'Rating scale', icon: <I d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" /> }
};
// Reminder choices: days before the event.
const REMINDER_DAYS = [
  [14, 'قبل أسبوعين', '2 weeks before'], [7, 'قبل أسبوع', '1 week before'], [3, 'قبل 3 أيام', '3 days before'],
  [2, 'قبل يومين', '2 days before'], [1, 'قبل يوم', '1 day before']
];
const ATTEND = { yes: ['سيحضر', 'Attending', 'yes'], no: ['اعتذر', 'Not attending', 'no'] };
const attendText = (a, isRTL) => (ATTEND[a] ? ATTEND[a][isRTL ? 0 : 1] : (isRTL ? 'لم يرد' : 'No answer'));
// A form that takes payment needs required, always-shown name / phone / email questions.
const payerMissing = (fields) => ['short', 'phone', 'email'].filter(type => !fields.some(f => f.type === type && f.required && !f.showIf));
const CARD_ICON = <I><rect x="2.5" y="5" width="19" height="14" rx="2.5" /><path d="M2.5 10h19M6.5 15h4" /></I>;
const TYPE_ORDER = ['short', 'paragraph', 'radio', 'checkbox', 'dropdown', 'rating', 'email', 'phone', 'number', 'date', 'time', 'consent', 'section'];
// Every type for the type picker on a card (the add menu lists questions only).
const ALL_TYPES = [...TYPE_ORDER, 'note', 'terms'];

const STATUS = {
  live: { ar: 'مفعّل الآن', en: 'Live', cls: 'live' },
  inactive: { ar: 'متوقف', en: 'Off', cls: 'off' },
  not_yet: { ar: 'مجدول', en: 'Scheduled', cls: 'soon' },
  ended: { ar: 'انتهت المدة', en: 'Ended', cls: 'ended' },
  full: { ar: 'اكتمل العدد', en: 'Full', cls: 'full' },
  payment: { ar: 'الدفع متوقف', en: 'Payment paused', cls: 'ended' }
};

const blankField = (type) => {
  const f = { id: newId(), type, label: '', help: '', required: false, showIf: null };
  if (CHOICE.includes(type)) f.options = ['الخيار 1', 'الخيار 2'];
  if (type === 'consent') { f.options = ['أوافق']; f.required = true; }
  if (type === 'note') f.content = '';
  if (type === 'terms') { f.label = TERMS_TITLE; f.content = ''; f.options = [TERMS_TICK]; f.required = true; }
  if (['short', 'paragraph', 'email', 'phone', 'number'].includes(type)) f.placeholder = '';
  if (type === 'number') { f.min = null; f.max = null; }
  if (type === 'short' || type === 'paragraph') f.maxWords = null;
  if (type === 'rating') { f.options = [...RATING_AR]; f.optionsEn = [...RATING_EN]; f.required = true; }
  return f;
};
const NEW_FORM = () => ({
  kind: 'form', parentFormId: null,
  title: '', description: '', slug: '', isActive: false, opensAt: '', closesAt: '', maxResponses: '',
  successMessage: '', closedMessage: '', sendConfirmation: true, paymentPageId: null,
  eventStartsAt: '', reminderDays: [7, 2], askAttendance: true, reminderMessage: '',
  titleEn: '', descriptionEn: '', successMessageEn: '', closedMessageEn: '',
  fields: [
    { ...blankField('short'), label: 'الاسم الكامل', required: true },
    { ...blankField('phone'), label: 'رقم الجوال', required: true, placeholder: '05xxxxxxxx' },
    { ...blankField('email'), label: 'البريد الإلكتروني', required: true, placeholder: 'name@example.com' }
  ]
});
// A feedback survey: no name or email needed, no payment or reminders.
const NEW_SURVEY = (parentFormId = null) => ({
  ...NEW_FORM(),
  kind: 'survey', parentFormId, sendConfirmation: false, reminderDays: [], askAttendance: false,
  successMessage: 'شكرًا لك! وصلنا تقييمك.',
  fields: [
    { ...blankField('rating'), label: 'رضاك العام عن الفعالية' },
    { ...blankField('rating'), label: 'جودة المحتوى والتنظيم' },
    { ...blankField('paragraph'), label: 'ملاحظاتك ومقترحاتك' }
  ]
});
const toDraft = (form) => ({
  kind: form.kind || 'form', parentFormId: form.parentFormId || null,
  title: form.title || '', description: form.description || '', slug: form.slug || '', isActive: !!form.isActive,
  opensAt: toLocalInput(form.opensAt), closesAt: toLocalInput(form.closesAt),
  maxResponses: form.maxResponses ?? '', successMessage: form.successMessage || '', closedMessage: form.closedMessage || '',
  sendConfirmation: form.sendConfirmation !== false,
  paymentPageId: form.paymentPageId || null,
  eventStartsAt: toLocalInput(form.eventStartsAt), reminderDays: Array.isArray(form.reminderDays) ? form.reminderDays : [7, 2],
  askAttendance: form.askAttendance !== false, reminderMessage: form.reminderMessage || '',
  titleEn: form.titleEn || '', descriptionEn: form.descriptionEn || '',
  successMessageEn: form.successMessageEn || '', closedMessageEn: form.closedMessageEn || '',
  fields: (form.fields || []).map(f => ({ help: '', showIf: null, ...f }))
});

// An answer as text (table, detail, Excel).
const answerText = (field, value) => {
  if (value == null || value === '') return '';
  if (Array.isArray(value)) return value.join('، ');
  if (TICKED.includes(field?.type)) return value ? (field.options?.[0] || 'نعم') : '';
  if (field?.type === 'rating') {
    const label = field.options?.[Number(value) - 1];
    return label ? `${value} - ${label}` : String(value);
  }
  return String(value);
};
// What a card shows in place of a question number.
const badgeOf = (field, index) => ({ section: '§', note: 'i', terms: '✓' }[field.type] || index + 1);
// A field the admin has not finished (no text / an empty option).
const isIncomplete = (f) => (f.type === 'note' ? !(f.label.trim() || (f.content || '').trim())
  : f.type === 'terms' ? !(f.content || '').trim()
    : !f.label.trim() || (CHOICE.includes(f.type) && f.options.some(o => !o.trim())));
const payStatusText = (p, isRTL) => {
  const m = { pending: ['قيد المراجعة', 'Pending'], verified: ['مدفوع', 'Paid'], rejected: ['مرفوض', 'Rejected'], free: ['مجاني', 'Free'] }[p?.status];
  return p ? (m ? m[isRTL ? 0 : 1] : p.status) : (isRTL ? 'لم يدفع' : 'Not paid');
};

// Options' English, padded to the options' length (index-aligned).
const enList = (field) => {
  const en = [...(field.optionsEn || [])];
  while (en.length < (field.options || []).length) en.push('');
  return en.slice(0, (field.options || []).length);
};
const hasEnglish = (field) => !!(field.labelEn || field.helpEn || field.contentEn || field.placeholderEn || (field.optionsEn || []).some(Boolean));

const Portal = ({ children }) => createPortal(children, document.querySelector('.admin-layout.fx') || document.body);

// ─────────────────────────── Question card (editor) ───────────────────────────
const QuestionCard = ({ field, index, fields, isRTL, open, onOpen, onChange, onMove, onDuplicate, onDelete, error }) => {
  const meta = TYPES[field.type];
  const controllers = fields.slice(0, index).filter(f => CHOICE.includes(f.type) && (f.options || []).length);
  const ctl = field.showIf ? fields.find(f => f.id === field.showIf.field) : null;
  const ctlLater = field.showIf && !controllers.some(c => c.id === field.showIf.field);
  const set = (patch) => onChange({ ...field, ...patch });

  const [enOpen, setEnOpen] = useState(() => hasEnglish(field));
  const setOption = (i, v) => {
    const opts = [...field.options];
    const en = enList(field);
    const lines = v.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (lines.length > 1) { // pasted several lines → several options
      opts.splice(i, 1, ...lines);
      en.splice(i, 1, en[i] || '', ...lines.slice(1).map(() => ''));
    } else opts[i] = v;
    set({ options: opts, optionsEn: en });
  };
  const setOptionEn = (i, v) => {
    const en = enList(field);
    en[i] = v;
    set({ optionsEn: en });
  };
  const moveOption = (i, dir) => {
    const j = i + dir;
    if (j < 0 || j >= field.options.length) return;
    const opts = [...field.options];
    const en = enList(field);
    [opts[i], opts[j]] = [opts[j], opts[i]];
    [en[i], en[j]] = [en[j], en[i]];
    set({ options: opts, optionsEn: en });
  };
  const removeOption = (i) => set({ options: field.options.filter((_, j) => j !== i), optionsEn: enList(field).filter((_, j) => j !== i) });
  const changeType = (type) => {
    const next = blankField(type);
    const keep = {
      id: field.id, label: field.label, help: field.help, labelEn: field.labelEn, helpEn: field.helpEn,
      required: type === 'terms' ? true : NO_ANSWER.includes(type) ? false : field.required, showIf: field.showIf
    };
    if (TEXT_BLOCK.includes(type)) {
      keep.content = field.content || field.help || '';
      keep.contentEn = field.contentEn || field.helpEn || '';
      keep.help = '';
      keep.helpEn = '';
      if (type === 'terms' && !field.label.trim()) keep.label = TERMS_TITLE;
    }
    if (TEXT_BLOCK.includes(field.type) && !TEXT_BLOCK.includes(type)) {
      keep.help = field.content || '';
      keep.helpEn = field.contentEn || '';
    }
    if ((CHOICE.includes(type) || TICKED.includes(type)) && field.options?.length && !TICKED.includes(field.type) && field.type !== 'rating') {
      next.options = TICKED.includes(type) ? [field.options[0]] : field.options;
      next.optionsEn = TICKED.includes(type) ? [enList(field)[0] || ''] : enList(field);
    }
    onChange({ ...next, ...keep });
  };

  if (!open) {
    return (
      <motion.div layout className={`ffa-q is-closed${error ? ' has-error' : ''}`} onClick={onOpen} role="button" tabIndex={0}
        onKeyDown={(e) => { if (e.key === 'Enter') onOpen(); }}>
        <span className={`ffa-q-num t-${field.type}`}>{badgeOf(field, index)}</span>
        <span className="ffa-q-icon">{meta.icon}</span>
        <span className="ffa-q-sum">
          <b>{field.label || (field.type === 'note' && field.content ? field.content.slice(0, 80) : <em>{isRTL ? 'سؤال بلا عنوان' : 'Untitled question'}</em>)}</b>
          <small>
            {isRTL ? meta.ar : meta.en}
            {field.required && <i className="ffa-tag red">{isRTL ? 'إلزامي' : 'Required'}</i>}
            {field.showIf && <i className="ffa-tag blue">{isRTL ? 'مشروط' : 'Conditional'}</i>}
            {hasEnglish(field) && <i className="ffa-tag en">EN</i>}
            {CHOICE.includes(field.type) && <i className="ffa-tag">{field.options.length} {isRTL ? 'خيارات' : 'options'}</i>}
            {field.type === 'rating' && <i className="ffa-tag" dir="ltr">1 – {field.options.length}</i>}
          </small>
        </span>
        <span className="ffa-q-chev"><I d="m6 9 6 6 6-6" /></span>
      </motion.div>
    );
  }

  return (
    <motion.div layout className={`ffa-q is-open${error ? ' has-error' : ''}`} initial={{ opacity: 0.6 }} animate={{ opacity: 1 }}>
      <div className="ffa-q-head">
        <span className={`ffa-q-num t-${field.type}`}>{badgeOf(field, index)}</span>
        <label className="ffa-type">
          <span className="ffa-q-icon">{meta.icon}</span>
          <select value={field.type} onChange={(e) => changeType(e.target.value)} aria-label={isRTL ? 'نوع السؤال' : 'Question type'}>
            {ALL_TYPES.map(t => <option key={t} value={t}>{isRTL ? TYPES[t].ar : TYPES[t].en}</option>)}
          </select>
        </label>
        <div className="ffa-q-tools">
          <button type="button" onClick={() => onMove(-1)} title={isRTL ? 'لأعلى' : 'Move up'}><I d="m18 15-6-6-6 6" /></button>
          <button type="button" onClick={() => onMove(1)} title={isRTL ? 'لأسفل' : 'Move down'}><I d="m6 9 6 6 6-6" /></button>
          <button type="button" onClick={onDuplicate} title={isRTL ? 'تكرار' : 'Duplicate'}><I><rect x="9" y="9" width="12" height="12" rx="2.5" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></I></button>
          <button type="button" className="danger" onClick={onDelete} title={isRTL ? 'حذف' : 'Delete'}><I d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" /></button>
        </div>
      </div>

      <label className="ffa-field">
        <span>
          {field.type === 'section' ? (isRTL ? 'عنوان القسم' : 'Section title')
            : field.type === 'consent' ? (isRTL ? 'نص الإقرار' : 'Statement')
              : field.type === 'note' ? (isRTL ? 'عنوان الملاحظة (اختياري)' : 'Note title (optional)')
                : field.type === 'terms' ? (isRTL ? 'عنوان الشروط' : 'Terms title')
                  : (isRTL ? 'السؤال' : 'Question')}
          {field.type !== 'note' && ' *'}
        </span>
        <textarea rows={field.label.length > 70 ? 3 : 1} value={field.label} onChange={(e) => set({ label: e.target.value })}
          placeholder={field.type === 'note' ? (isRTL ? 'مثال: ملاحظة مهمة' : 'e.g. Important') : (isRTL ? 'اكتب نص السؤال' : 'Type the question')}
          className={error && !field.label.trim() && !TEXT_BLOCK.includes(field.type) ? 'bad' : ''} />
      </label>
      {TEXT_BLOCK.includes(field.type) ? (
        <label className="ffa-field">
          <span>{field.type === 'terms' ? (isRTL ? 'نص الشروط والأحكام' : 'Terms text') : (isRTL ? 'نص الملاحظة' : 'Note text')} *</span>
          <textarea rows={field.type === 'terms' ? 8 : 3} value={field.content || ''} onChange={(e) => set({ content: e.target.value })}
            placeholder={field.type === 'terms'
              ? (isRTL ? 'اكتب كل بند في سطر…' : 'One clause per line…')
              : (isRTL ? 'معلومة تظهر للزائر داخل النموذج، مثل موعد الحضور أو ما يجب إحضاره' : 'Information shown inside the form, e.g. what to bring')}
            className={error && !(field.content || '').trim() ? 'bad' : ''} />
        </label>
      ) : (
        <label className="ffa-field">
          <span>{field.type === 'section' ? (isRTL ? 'نص توضيحي' : 'Text') : (isRTL ? 'وصف / ملاحظة (اختياري)' : 'Help text (optional)')}</span>
          <textarea rows={1} value={field.help || ''} onChange={(e) => set({ help: e.target.value })}
            placeholder={isRTL ? 'يظهر تحت السؤال بخط أصغر' : 'Shown under the question'} />
        </label>
      )}

      {['short', 'paragraph', 'email', 'phone', 'number'].includes(field.type) && (
        <label className="ffa-field">
          <span>{isRTL ? 'نص إرشادي داخل الحقل' : 'Placeholder'}</span>
          <input value={field.placeholder || ''} onChange={(e) => set({ placeholder: e.target.value })} />
        </label>
      )}

      {CHOICE.includes(field.type) && (
        <div className="ffa-options">
          <span className="ffa-mini-label">{isRTL ? 'الخيارات' : 'Options'} <small>{isRTL ? '(الصق عدة أسطر لإضافة عدة خيارات)' : '(paste several lines to add several)'}</small></span>
          {field.options.map((o, i) => (
            <div className="ffa-opt" key={i}>
              <i className={`ffa-opt-mark ${field.type}`} aria-hidden="true" />
              <input value={o} onChange={(e) => setOption(i, e.target.value)}
                onPaste={(e) => { const txt = e.clipboardData.getData('text'); if (/\n/.test(txt)) { e.preventDefault(); setOption(i, txt); } }}
                className={error && !o.trim() ? 'bad' : ''} />
              <button type="button" onClick={() => moveOption(i, -1)} title={isRTL ? 'لأعلى' : 'Up'}><I d="m18 15-6-6-6 6" /></button>
              <button type="button" onClick={() => moveOption(i, 1)} title={isRTL ? 'لأسفل' : 'Down'}><I d="m6 9 6 6 6-6" /></button>
              <button type="button" className="danger" disabled={field.options.length <= 1} onClick={() => removeOption(i)} title={isRTL ? 'حذف' : 'Remove'}><I d="M18 6 6 18M6 6l12 12" /></button>
            </div>
          ))}
          <button type="button" className="ffa-add-opt" onClick={() => set({ options: [...field.options, `${isRTL ? 'الخيار' : 'Option'} ${field.options.length + 1}`], optionsEn: [...enList(field), ''] })}>
            ＋ {isRTL ? 'إضافة خيار' : 'Add option'}
          </button>
        </div>
      )}

      {TICKED.includes(field.type) && (
        <label className="ffa-field">
          <span>{isRTL ? 'نص مربع الموافقة' : 'Tick-box text'}</span>
          <input value={field.options?.[0] || ''} onChange={(e) => set({ options: [e.target.value] })}
            placeholder={field.type === 'terms' ? TERMS_TICK : (isRTL ? 'أتعهد وأوافق' : 'I agree')} />
        </label>
      )}

      {field.type === 'rating' && (
        <div className="ffa-options">
          <span className="ffa-mini-label">{isRTL ? 'درجات المقياس' : 'Scale steps'} <small>{isRTL ? '(من الأقل إلى الأعلى — النص تحت الرقم اختياري)' : '(lowest first — the text under each number is optional)'}</small></span>
          {field.options.map((o, i) => (
            <div className="ffa-opt" key={i}>
              <b className="ffa-rate-n">{i + 1}</b>
              <input value={o} onChange={(e) => { const opts = [...field.options]; opts[i] = e.target.value; set({ options: opts }); }}
                placeholder={isRTL ? 'بدون نص' : 'No text'} />
            </div>
          ))}
          <div className="ffa-rate-tools">
            <button type="button" className="ffa-add-opt" disabled={field.options.length >= 10}
              onClick={() => set({ options: [...field.options, ''], optionsEn: [...enList(field), ''] })}>＋ {isRTL ? 'درجة' : 'Step'}</button>
            <button type="button" className="ffa-add-opt" disabled={field.options.length <= 2}
              onClick={() => set({ options: field.options.slice(0, -1), optionsEn: enList(field).slice(0, -1) })}>－ {isRTL ? 'درجة' : 'Step'}</button>
            <button type="button" className="ffa-add-opt" onClick={() => set({ options: [...RATING_AR], optionsEn: [...RATING_EN] })}>
              {isRTL ? 'مقياس الرضا (1 – 5)' : 'Satisfaction scale (1 – 5)'}</button>
          </div>
        </div>
      )}

      {(field.type === 'number' || field.type === 'short' || field.type === 'paragraph') && (
        <div className="ffa-row">
          {field.type === 'number' ? (
            <>
              <label className="ffa-field"><span>{isRTL ? 'أقل قيمة' : 'Minimum'}</span>
                <input type="number" value={field.min ?? ''} onChange={(e) => set({ min: e.target.value === '' ? null : Number(e.target.value) })} /></label>
              <label className="ffa-field"><span>{isRTL ? 'أعلى قيمة' : 'Maximum'}</span>
                <input type="number" value={field.max ?? ''} onChange={(e) => set({ max: e.target.value === '' ? null : Number(e.target.value) })} /></label>
            </>
          ) : (
            <label className="ffa-field"><span>{isRTL ? 'أقصى عدد كلمات (اختياري)' : 'Max words (optional)'}</span>
              <input type="number" min="1" value={field.maxWords ?? ''} onChange={(e) => set({ maxWords: e.target.value === '' ? null : Number(e.target.value) })} /></label>
          )}
        </div>
      )}

      <div className={`ffa-en${enOpen ? ' open' : ''}`}>
        <button type="button" className="ffa-en-toggle" onClick={() => setEnOpen(o => !o)} aria-expanded={enOpen}>
          <span className="ffa-en-badge">EN</span>
          {isRTL ? 'الترجمة الإنجليزية (اختياري)' : 'English translation (optional)'}
          {hasEnglish(field) && !enOpen && <i className="ffa-tag en">✓</i>}
          <span className="ffa-en-chev"><I d="m6 9 6 6 6-6" /></span>
        </button>
        {enOpen && (
          <div className="ffa-en-body">
            <p className="ffa-note">{isRTL
              ? 'تظهر للزائر عند اختيار English. اتركها فارغة ليظهر النص العربي.'
              : 'Shown when the visitor picks English. Leave empty to show the Arabic.'}</p>
            <label className="ffa-field">
              <span>{field.type === 'section' ? (isRTL ? 'عنوان القسم بالإنجليزية' : 'Section title (English)') : field.type === 'consent' ? (isRTL ? 'نص الإقرار بالإنجليزية' : 'Statement (English)') : TEXT_BLOCK.includes(field.type) ? (isRTL ? 'العنوان بالإنجليزية' : 'Title (English)') : (isRTL ? 'السؤال بالإنجليزية' : 'Question (English)')}</span>
              <textarea dir="ltr" rows={(field.labelEn || '').length > 70 ? 3 : 1} value={field.labelEn || ''} onChange={(e) => set({ labelEn: e.target.value })}
                placeholder={field.type === 'terms' ? 'Terms & conditions' : 'e.g. Full name'} />
            </label>
            {TEXT_BLOCK.includes(field.type) ? (
              <label className="ffa-field">
                <span>{field.type === 'terms' ? (isRTL ? 'نص الشروط بالإنجليزية' : 'Terms text (English)') : (isRTL ? 'نص الملاحظة بالإنجليزية' : 'Note text (English)')}</span>
                <textarea dir="ltr" rows={field.type === 'terms' ? 6 : 2} value={field.contentEn || ''} onChange={(e) => set({ contentEn: e.target.value })} />
              </label>
            ) : (
              <label className="ffa-field">
                <span>{isRTL ? 'الوصف بالإنجليزية' : 'Help text (English)'}</span>
                <textarea dir="ltr" rows={1} value={field.helpEn || ''} onChange={(e) => set({ helpEn: e.target.value })} />
              </label>
            )}
            {['short', 'paragraph', 'email', 'phone', 'number'].includes(field.type) && (
              <label className="ffa-field">
                <span>{isRTL ? 'النص الإرشادي بالإنجليزية' : 'Placeholder (English)'}</span>
                <input dir="ltr" value={field.placeholderEn || ''} onChange={(e) => set({ placeholderEn: e.target.value })} />
              </label>
            )}
            {(CHOICE.includes(field.type) || TICKED.includes(field.type) || field.type === 'rating') && (
              <div className="ffa-en-opts">
                <span className="ffa-mini-label">{TICKED.includes(field.type) ? (isRTL ? 'نص مربع الموافقة بالإنجليزية' : 'Tick-box text (English)') : (isRTL ? 'الخيارات بالإنجليزية' : 'Options (English)')}</span>
                {(TICKED.includes(field.type) ? field.options.slice(0, 1) : field.options).map((o, i) => (
                  <div className="ffa-en-opt" key={i}>
                    <span className="ffa-en-ar" title={o}>{field.type === 'rating' ? `${i + 1}. ${o || '—'}` : (o || '—')}</span>
                    <I d={isRTL ? 'M19 12H5M11 18l-6-6 6-6' : 'M5 12h14M13 6l6 6-6 6'} />
                    <input dir="ltr" value={enList(field)[i] || ''} onChange={(e) => setOptionEn(i, e.target.value)} placeholder={`Option ${i + 1}`} />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="ffa-q-foot">
        <div className="ffa-cond">
          <span className="ffa-mini-label">{isRTL ? 'متى يظهر؟' : 'Show'}</span>
          <select value={field.showIf?.field || ''} onChange={(e) => {
            const c = controllers.find(x => x.id === e.target.value);
            set({ showIf: c ? { field: c.id, value: c.options[0] } : null });
          }}>
            <option value="">{isRTL ? 'دائمًا' : 'Always'}</option>
            {controllers.map(c => <option key={c.id} value={c.id}>{isRTL ? 'عند إجابة: ' : 'When: '}{(c.label || '…').slice(0, 48)}</option>)}
            {ctlLater && ctl && <option value={ctl.id}>{(ctl.label || '…').slice(0, 48)}</option>}
          </select>
          {field.showIf && ctl && (
            <>
              <span className="ffa-eq">=</span>
              <select value={field.showIf.value} onChange={(e) => set({ showIf: { ...field.showIf, value: e.target.value } })}>
                {(ctl.options || []).map(o => <option key={o} value={o}>{o}</option>)}
              </select>
            </>
          )}
          {ctlLater && <small className="ffa-warn">{isRTL ? 'الشرط يعتمد على سؤال لاحق وسيُلغى عند الحفظ' : 'Depends on a later question — will be dropped on save'}</small>}
        </div>
        {field.type === 'terms' ? (
          <span className="ffa-tag red">{isRTL ? 'الموافقة إلزامية دائمًا' : 'Agreement always required'}</span>
        ) : !NO_ANSWER.includes(field.type) && (
          <button type="button" className={`ffa-switch${field.required ? ' on' : ''}`} onClick={() => set({ required: !field.required })} aria-pressed={field.required}>
            <i />{isRTL ? 'إلزامي' : 'Required'}
          </button>
        )}
      </div>
    </motion.div>
  );
};

// ─────────────────────────── Form editor (modal) ───────────────────────────
const FormEditor = ({ isRTL, form, preset, forms = [], onClose, onSaved }) => {
  const [start] = useState(() => (form ? toDraft(form) : (preset || NEW_FORM())));
  const [draft, setDraft] = useState(start);
  const [initial] = useState(() => JSON.stringify(start));
  const isSurvey = draft.kind === 'survey';
  // Registration forms a survey can belong to.
  const parents = forms.filter(f => f.kind !== 'survey');
  const [view, setView] = useState('questions'); // questions | settings | preview
  const [openId, setOpenId] = useState(() => draft.fields[0]?.id || null);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problems, setProblems] = useState({});
  const [preview, setPreview] = useState({});
  const [previewLang, setPreviewLang] = useState('ar');
  const [payPages, setPayPages] = useState(null); // the "صفحات الدفع" pages
  const [payPicking, setPayPicking] = useState(false);
  const dirty = JSON.stringify(draft) !== initial;
  const loadPayPages = useCallback(async () => {
    try { const { data } = await api.get('/payment-pages'); setPayPages(Array.isArray(data) ? data : []); }
    catch (err) { setPayPages(p => p || []); toast.error(errMsg(err, isRTL, isRTL ? 'تعذّر تحميل صفحات الدفع' : 'Could not load payment pages')); }
  }, [isRTL]);
  useEffect(() => { if (draft.paymentPageId || payPicking) { if (!payPages) loadPayPages(); } }, [draft.paymentPageId, payPicking, payPages, loadPayPages]);
  const payPage = draft.paymentPageId ? (payPages || []).find(p => p.pageId === draft.paymentPageId) || null : null;
  const openPayPicker = () => { setPayPicking(true); setAdding(false); setTimeout(() => document.getElementById('ffa-pay')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80); };
  const set = (patch) => setDraft(d => ({ ...d, ...patch }));
  const hasEmail = draft.fields.some(f => f.type === 'email');

  const close = () => {
    if (dirty && !window.confirm(isRTL ? 'لديك تغييرات غير محفوظة. إغلاق دون حفظ؟' : 'Discard unsaved changes?')) return;
    onClose();
  };
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const updateField = (i, f) => setDraft(d => ({ ...d, fields: d.fields.map((x, j) => (j === i ? f : x)) }));
  const moveField = (i, dir) => setDraft(d => {
    const j = i + dir;
    if (j < 0 || j >= d.fields.length) return d;
    const fields = [...d.fields];
    [fields[i], fields[j]] = [fields[j], fields[i]];
    return { ...d, fields };
  });
  const duplicateField = (i) => setDraft(d => {
    const copy = {
      ...d.fields[i], id: newId(),
      options: d.fields[i].options ? [...d.fields[i].options] : undefined,
      optionsEn: d.fields[i].optionsEn ? [...d.fields[i].optionsEn] : undefined
    };
    const fields = [...d.fields];
    fields.splice(i + 1, 0, copy);
    setOpenId(copy.id);
    return { ...d, fields };
  });
  const deleteField = (i) => setDraft(d => {
    const gone = d.fields[i];
    const fields = d.fields.filter((_, j) => j !== i).map(f => (f.showIf?.field === gone.id ? { ...f, showIf: null } : f));
    return { ...d, fields };
  });
  const addField = (type) => {
    const f = blankField(type);
    setDraft(d => ({ ...d, fields: [...d.fields, f] }));
    setOpenId(f.id);
    setAdding(false);
    setTimeout(() => document.getElementById(`ffa-q-${f.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
  };

  const save = async () => {
    const bad = {};
    draft.fields.forEach(f => { if (isIncomplete(f)) bad[f.id] = true; });
    if (!draft.title.trim()) { setView('settings'); toast.error(isRTL ? 'العنوان مطلوب' : 'The title is required'); return; }
    if (draft.paymentPageId && payerMissing(draft.fields).length) {
      setView('questions');
      toast.error(isRTL ? 'النموذج المرتبط بالدفع يحتاج أسئلة إلزامية للاسم (إجابة قصيرة) ورقم الجوال والبريد الإلكتروني' : 'A form with payment needs required name (short answer), phone and email questions');
      return;
    }
    if (Object.keys(bad).length) {
      setProblems(bad); setView('questions'); setOpenId(Object.keys(bad)[0]);
      toast.error(isRTL ? 'أكمل نص كل سؤال وخياراته (ونص الشروط والملاحظات)' : 'Fill in every question, option, note and terms text');
      return;
    }
    setProblems({});
    const payload = {
      kind: draft.kind, parentFormId: isSurvey ? (draft.parentFormId || null) : null,
      title: draft.title, description: draft.description, isActive: draft.isActive,
      opensAt: fromLocalInput(draft.opensAt), closesAt: fromLocalInput(draft.closesAt),
      maxResponses: draft.maxResponses === '' ? null : Number(draft.maxResponses),
      successMessage: draft.successMessage, closedMessage: draft.closedMessage, sendConfirmation: isSurvey ? (hasEmail && draft.sendConfirmation) : draft.sendConfirmation,
      paymentPageId: isSurvey ? null : (draft.paymentPageId || null),
      eventStartsAt: fromLocalInput(draft.eventStartsAt), reminderDays: draft.reminderDays,
      askAttendance: draft.askAttendance, reminderMessage: draft.reminderMessage,
      titleEn: draft.titleEn, descriptionEn: draft.descriptionEn,
      successMessageEn: draft.successMessageEn, closedMessageEn: draft.closedMessageEn,
      fields: draft.fields.map(f => ({
        ...f, label: f.label.trim(), options: f.options?.map(o => o.trim()),
        optionsEn: f.options ? enList(f).map(o => (o || '').trim()) : undefined
      }))
    };
    if (draft.slug.trim()) payload.slug = draft.slug.trim().toLowerCase();
    setSaving(true);
    try {
      const { data } = form ? await api.put(`/fablab-forms/${form.formId}`, payload) : await api.post('/fablab-forms', payload);
      toast.success(isSurvey ? (isRTL ? 'تم حفظ الاستبيان' : 'Survey saved') : (isRTL ? 'تم حفظ النموذج' : 'Form saved'));
      onSaved(data.form);
    } catch (err) {
      toast.error(errMsg(err, isRTL, isRTL ? 'تعذّر الحفظ' : 'Could not save'));
    } finally { setSaving(false); }
  };

  const qCount = draft.fields.filter(f => !NO_ANSWER.includes(f.type)).length;

  return (
    <Portal>
      <motion.div className="ffa-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
        <motion.div className="ffa-modal ffa-editor" dir={isRTL ? 'rtl' : 'ltr'} initial={{ opacity: 0, y: 24, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 16 }} transition={{ duration: 0.25 }}>
          <div className="ffa-modal-head">
            <div className="ffa-modal-title">
              <span className="ffa-kicker">{isSurvey
                ? (form ? (isRTL ? 'تعديل استبيان' : 'Edit survey') : (isRTL ? 'استبيان جديد' : 'New survey'))
                : (form ? (isRTL ? 'تعديل نموذج' : 'Edit form') : (isRTL ? 'نموذج جديد' : 'New form'))}</span>
              <h3>{draft.title || (isSurvey ? (isRTL ? 'استبيان بلا عنوان' : 'Untitled survey') : (isRTL ? 'نموذج بلا عنوان' : 'Untitled form'))}</h3>
            </div>
            <div className="ffa-seg" role="tablist">
              {[['questions', isRTL ? 'الأسئلة' : 'Questions', qCount], ['settings', isRTL ? 'الإعدادات' : 'Settings'], ['preview', isRTL ? 'معاينة' : 'Preview']].map(([k, label, n]) => (
                <button key={k} type="button" role="tab" aria-selected={view === k} className={view === k ? 'on' : ''} onClick={() => setView(k)}>
                  {label}{n != null && <i>{n}</i>}
                </button>
              ))}
            </div>
            <button type="button" className="ffa-x" onClick={close} aria-label={isRTL ? 'إغلاق' : 'Close'}><I d="M18 6 6 18M6 6l12 12" /></button>
          </div>

          <div className="ffa-modal-body">
            {view === 'questions' && (
              <div className="ffa-builder">
                <div className="ffa-title-card">
                  <input className="ffa-title-input" value={draft.title} onChange={(e) => set({ title: e.target.value })}
                    placeholder={isSurvey ? (isRTL ? 'عنوان الاستبيان *' : 'Survey title *') : (isRTL ? 'عنوان النموذج *' : 'Form title *')} />
                  <textarea className="ffa-desc-input" rows={3} value={draft.description} onChange={(e) => set({ description: e.target.value })}
                    placeholder={isRTL ? 'وصف النموذج: تفاصيل الفعالية، الشروط، المواعيد…' : 'Description: event details, conditions, dates…'} />
                </div>
                <div className="ffa-qs">
                  {draft.fields.map((f, i) => (
                    <div key={f.id} id={`ffa-q-${f.id}`}>
                      <QuestionCard field={f} index={i} fields={draft.fields} isRTL={isRTL} open={openId === f.id} error={!!problems[f.id]}
                        onOpen={() => setOpenId(f.id)} onChange={(nf) => updateField(i, nf)} onMove={(dir) => moveField(i, dir)}
                        onDuplicate={() => duplicateField(i)} onDelete={() => deleteField(i)} />
                    </div>
                  ))}
                  {!draft.fields.length && <div className="ffa-empty small">{isRTL ? 'لا توجد أسئلة بعد — أضف أول سؤال.' : 'No questions yet — add the first one.'}</div>}
                </div>

                {!isSurvey && (draft.paymentPageId || payPicking) && (
                  <div id="ffa-pay" className={`ffa-pay${draft.paymentPageId ? ' is-set' : ''}`}>
                    <div className="ffa-pay-head">
                      <span className="ffa-pay-ico">{CARD_ICON}</span>
                      <div className="ffa-pay-title">
                        <b>{isRTL ? 'الدفع ضمن النموذج' : 'Payment inside the form'}</b>
                        <small>{isRTL
                          ? 'يدفع المسجّل في آخر النموذج (تحويل بنكي مع الإيصال أو مدى) ولا يُرسل التسجيل دون دفع. يُحفظ الدفع في تبويب «صفحات الدفع» للمراجعة.'
                          : 'People pay at the end of the form (bank transfer with the receipt, or mada); the form is not sent without it. Payments are reviewed in the Payment Pages tab.'}</small>
                      </div>
                      {draft.paymentPageId && !payPicking && (
                        <div className="ffa-pay-tools">
                          <button type="button" className="ffa-btn" onClick={() => setPayPicking(true)}>{isRTL ? 'تغيير' : 'Change'}</button>
                          <button type="button" className="ffa-btn danger" onClick={() => set({ paymentPageId: null })}>{isRTL ? 'إزالة الدفع' : 'Remove'}</button>
                        </div>
                      )}
                    </div>

                    {draft.paymentPageId && payerMissing(draft.fields).length > 0 && (
                      <p className="ffa-note warn">{isRTL
                        ? `أضف أسئلة إلزامية (غير مشروطة) لـ: ${payerMissing(draft.fields).map(x => ({ short: 'الاسم (إجابة قصيرة)', phone: 'رقم الجوال', email: 'البريد الإلكتروني' }[x])).join('، ')} — يُؤخذ منها اسم الدافع وجواله وبريده.`
                        : `Add required (not conditional) questions for: ${payerMissing(draft.fields).map(x => ({ short: 'name (short answer)', phone: 'phone', email: 'email' }[x])).join(', ')} — the payer's details come from them.`}</p>
                    )}
                    {draft.paymentPageId && !payPicking && (
                      payPage ? (
                        <div className="ffa-pay-page">
                          <div>
                            <b>{payPage.title}</b>
                            <span className={`ffa-state ${PAY_STATE[payPage.closedReason || null].cls}`}><i />{isRTL ? PAY_STATE[payPage.closedReason || null].ar : PAY_STATE[payPage.closedReason || null].en}</span>
                          </div>
                          <span className="ffa-pay-amount"><b dir="ltr">{fmtMoney(payPage.amount)}</b> {isRTL ? 'ر.س' : 'SAR'}</span>
                          <small>
                            {payPage.maxPayers ? (isRTL ? `${payPage.stats?.seatsLeft ?? 0} مقعد متبقٍ من ${payPage.maxPayers}` : `${payPage.stats?.seatsLeft ?? 0} of ${payPage.maxPayers} places left`) : (isRTL ? 'بلا حد للعدد' : 'No limit')}
                            {' · '}{(payPage.methods || []).map(m => (m === 'mada' ? (isRTL ? 'مدى' : 'mada') : (isRTL ? 'تحويل بنكي' : 'bank transfer'))).join(isRTL ? ' و' : ' & ')}
                          </small>
                          {payPage.closedReason && (
                            <p className="ffa-note warn">{isRTL ? 'صفحة الدفع غير متاحة الآن، لذلك سيظهر النموذج متوقفًا للزوار حتى تُفتح.' : 'The payment page is not open, so the form shows as paused until it opens.'}</p>
                          )}
                        </div>
                      ) : (
                        <div className="ffa-loading small">{payPages ? (isRTL ? 'صفحة الدفع المرتبطة لم تعد موجودة — اختر غيرها.' : 'The linked payment page no longer exists — pick another.') : (isRTL ? 'جارٍ التحميل…' : 'Loading…')}</div>
                      )
                    )}

                    {payPicking && (
                      <div className="ffa-pay-pick">
                        {!payPages ? <div className="ffa-loading small">{isRTL ? 'جارٍ التحميل…' : 'Loading…'}</div>
                          : !payPages.length ? (
                            <p className="ffa-note">{isRTL ? 'لا توجد صفحات دفع بعد. أنشئ صفحة بالتكلفة وطريقة الدفع من تبويب «صفحات الدفع» ثم اخترها هنا.' : 'No payment pages yet. Create one (price and payment methods) in the Payment Pages tab, then pick it here.'}</p>
                          ) : payPages.map(p => {
                            const st = PAY_STATE[p.closedReason || null];
                            return (
                              <button key={p.pageId} type="button" className={`ffa-pay-opt${draft.paymentPageId === p.pageId ? ' on' : ''}`}
                                onClick={() => { set({ paymentPageId: p.pageId }); setPayPicking(false); }}>
                                <span className="ffa-pay-opt-main"><b>{p.title}</b><small>{p.slug ? `/pay/${p.slug}` : ''}</small></span>
                                <span className={`ffa-state ${st.cls}`}><i />{isRTL ? st.ar : st.en}</span>
                                <span className="ffa-pay-amount"><b dir="ltr">{fmtMoney(p.amount)}</b> {isRTL ? 'ر.س' : 'SAR'}</span>
                              </button>
                            );
                          })}
                        <div className="ffa-pay-pick-foot">
                          <a className="ffa-btn" href="/admin/dashboard?tab=payment-pages" target="_blank" rel="noopener noreferrer">＋ {isRTL ? 'إنشاء صفحة دفع جديدة' : 'New payment page'}</a>
                          <button type="button" className="ffa-btn ghost" onClick={loadPayPages}>{isRTL ? 'تحديث القائمة' : 'Refresh'}</button>
                          <span className="ffa-grow" />
                          <button type="button" className="ffa-btn ghost" onClick={() => setPayPicking(false)}>{isRTL ? 'إلغاء' : 'Cancel'}</button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="ffa-add">
                  <div className="ffa-add-row">
                    <button type="button" className="ffa-btn primary" onClick={() => setAdding(a => !a)}>＋ {isRTL ? 'إضافة سؤال' : 'Add question'}</button>
                    <button type="button" className="ffa-btn ffa-add-kind" onClick={() => addField('note')}>
                      <span className="ffa-type-ico t-note">{TYPES.note.icon}</span>{isRTL ? 'إضافة ملاحظة' : 'Add note'}
                    </button>
                    <button type="button" className="ffa-btn ffa-add-kind" onClick={() => addField('terms')}>
                      <span className="ffa-type-ico t-terms">{TYPES.terms.icon}</span>{isRTL ? 'إضافة الشروط والأحكام' : 'Add terms & conditions'}
                    </button>
                    {isSurvey && (
                      <button type="button" className="ffa-btn ffa-add-kind" onClick={() => addField('rating')}>
                        <span className="ffa-type-ico t-rating">{TYPES.rating.icon}</span>{isRTL ? 'إضافة تقييم 1 – 5' : 'Add 1 – 5 rating'}
                      </button>
                    )}
                    {!isSurvey && !draft.paymentPageId && !payPicking && (
                      <button type="button" className="ffa-btn ffa-add-kind" onClick={openPayPicker}>
                        <span className="ffa-type-ico t-pay">{CARD_ICON}</span>{isRTL ? 'إضافة دفع' : 'Add payment'}
                      </button>
                    )}
                  </div>
                  <AnimatePresence>
                    {adding && (
                      <motion.div className="ffa-types" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
                        {TYPE_ORDER.map(t => (
                          <button key={t} type="button" onClick={() => addField(t)}>
                            <span className={`ffa-type-ico t-${t}`}>{TYPES[t].icon}</span>{isRTL ? TYPES[t].ar : TYPES[t].en}
                          </button>
                        ))}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            )}

            {view === 'settings' && (
              <div className="ffa-settings">
                <section className="ffa-panel">
                  <h4>{isRTL ? 'الأساسيات' : 'Basics'}</h4>
                  <label className="ffa-field"><span>{isSurvey ? (isRTL ? 'عنوان الاستبيان' : 'Title') : (isRTL ? 'عنوان النموذج' : 'Title')} *</span>
                    <input value={draft.title} onChange={(e) => set({ title: e.target.value })} /></label>
                  {isSurvey && (
                    <label className="ffa-field"><span>{isRTL ? 'مرتبط بنموذج التسجيل' : 'Belongs to the registration form'}</span>
                      <select value={draft.parentFormId || ''} onChange={(e) => set({ parentFormId: e.target.value || null })}>
                        <option value="">{isRTL ? 'استبيان مستقل (غير مرتبط)' : 'Standalone survey (not linked)'}</option>
                        {parents.map(f => <option key={f.formId} value={f.formId}>{f.title}</option>)}
                      </select>
                      <small>{isRTL ? 'يظهر الاستبيان تحت النموذج المرتبط في القائمة، ولكل استبيان رابطه ورمز QR خاص به.' : 'The survey shows under its form in the list; every survey has its own link and QR code.'}</small>
                    </label>
                  )}
                  <label className="ffa-field"><span>{isRTL ? 'الوصف' : 'Description'}</span>
                    <textarea rows={5} value={draft.description} onChange={(e) => set({ description: e.target.value })} /></label>
                  <div className="ffa-en-block">
                    <span className="ffa-mini-label"><span className="ffa-en-badge">EN</span>{isRTL ? 'بالإنجليزية (اختياري) — يظهر زر English للزائر عند تعبئتها' : 'English (optional) — visitors get an English button once filled'}</span>
                    <label className="ffa-field"><span>{isRTL ? 'العنوان بالإنجليزية' : 'Title (English)'}</span>
                      <input dir="ltr" value={draft.titleEn} onChange={(e) => set({ titleEn: e.target.value })} /></label>
                    <label className="ffa-field"><span>{isRTL ? 'الوصف بالإنجليزية' : 'Description (English)'}</span>
                      <textarea dir="ltr" rows={4} value={draft.descriptionEn} onChange={(e) => set({ descriptionEn: e.target.value })} /></label>
                  </div>
                  <label className="ffa-field"><span>{isRTL ? 'اسم الرابط (اختياري)' : 'Link name (optional)'}</span>
                    <div className="ffa-slug" dir="ltr">
                      <em>fablabsahsa.com/forms/</em>
                      <input value={draft.slug} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })} placeholder={isRTL ? 'تلقائي' : 'auto'} />
                    </div>
                    <small>{isRTL ? 'حروف إنجليزية صغيرة وأرقام وشرطة. اتركه فارغًا لرابط عشوائي.' : 'Lower-case letters, digits and dashes. Leave empty for a random link.'}</small>
                  </label>
                </section>

                <section className="ffa-panel">
                  <h4>{isRTL ? 'الإتاحة' : 'Availability'}</h4>
                  <button type="button" className={`ffa-switch big${draft.isActive ? ' on' : ''}`} onClick={() => set({ isActive: !draft.isActive })} aria-pressed={draft.isActive}>
                    <i />{isSurvey ? (draft.isActive ? (isRTL ? 'الاستبيان مفعّل' : 'Survey is on') : (isRTL ? 'الاستبيان متوقف' : 'Survey is off')) : draft.isActive ? (isRTL ? 'النموذج مفعّل' : 'Form is on') : (isRTL ? 'النموذج متوقف' : 'Form is off')}
                  </button>
                  <div className="ffa-row">
                    <label className="ffa-field"><span>{isRTL ? 'يُفتح في (اختياري)' : 'Opens at (optional)'}</span>
                      <input type="datetime-local" value={draft.opensAt} onChange={(e) => set({ opensAt: e.target.value })} /></label>
                    <label className="ffa-field"><span>{isRTL ? 'يُغلق في (اختياري)' : 'Closes at (optional)'}</span>
                      <input type="datetime-local" value={draft.closesAt} onChange={(e) => set({ closesAt: e.target.value })} /></label>
                  </div>
                  <label className="ffa-field"><span>{isRTL ? 'الحد الأقصى للردود (اختياري)' : 'Max responses (optional)'}</span>
                    <input type="number" min="1" value={draft.maxResponses} onChange={(e) => set({ maxResponses: e.target.value })} placeholder={isRTL ? 'بلا حد' : 'No limit'} /></label>
                  <p className="ffa-note">{isRTL
                    ? 'يستقبل النموذج الردود فقط عندما يكون مفعّلًا وضمن وقت الفتح والإغلاق (إن حُدِّد) ولم يكتمل العدد.'
                    : 'The form takes answers only while it is on, within the open/close times (if set) and below the limit.'}</p>
                </section>

                {!isSurvey && <section className="ffa-panel">
                  <h4>{isRTL ? 'موعد الفعالية والتذكير' : 'Event & reminders'}</h4>
                  <label className="ffa-field"><span>{isRTL ? 'موعد بداية الفعالية' : 'Event starts at'}</span>
                    <input type="datetime-local" value={draft.eventStartsAt} onChange={(e) => set({ eventStartsAt: e.target.value })} /></label>
                  <div className="ffa-field">
                    <span>{isRTL ? 'إرسال تذكير بالبريد' : 'Email a reminder'}</span>
                    <div className="ffa-chips">
                      {REMINDER_DAYS.map(([d, ar, en]) => {
                        const on = draft.reminderDays.includes(d);
                        return (
                          <button key={d} type="button" className={`ffa-chip${on ? ' on' : ''}`} aria-pressed={on}
                            onClick={() => set({ reminderDays: on ? draft.reminderDays.filter(x => x !== d) : [...draft.reminderDays, d].sort((a, b) => b - a) })}>
                            {on ? '✓ ' : ''}{isRTL ? ar : en}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <button type="button" className={`ffa-switch${draft.askAttendance ? ' on' : ''}`} onClick={() => set({ askAttendance: !draft.askAttendance })} aria-pressed={draft.askAttendance}>
                    <i />{isRTL ? 'اطلب تأكيد الحضور أو الاعتذار في التذكير' : 'Ask people to confirm or decline in the reminder'}
                  </button>
                  <label className="ffa-field"><span>{isRTL ? 'نص إضافي في رسالة التذكير (اختياري)' : 'Extra reminder text (optional)'}</span>
                    <textarea rows={2} value={draft.reminderMessage} onChange={(e) => set({ reminderMessage: e.target.value })}
                      placeholder={isRTL ? 'مثال: يُرجى الحضور قبل الموعد بربع ساعة، والمقعد غير المؤكد يُعوَّض من قائمة الانتظار.' : 'e.g. Please arrive 15 minutes early; unconfirmed seats go to the waiting list.'} /></label>
                  <p className={`ffa-note${!draft.eventStartsAt && draft.reminderDays.length ? ' warn' : ''}`}>{!draft.eventStartsAt
                    ? (isRTL ? 'حدّد موعد الفعالية لتعمل التذكيرات.' : 'Set the event time for reminders to go out.')
                    : (isRTL
                      ? 'يصل التذكير لكل من سجّل قبل موعده ولديه بريد إلكتروني، عدا من اعتذر أو رُفض دفعه. وتظهر ردود الحضور في قائمة الردود.'
                      : 'Everyone who registered before a reminder is due and has an email gets it, except those who declined or whose payment was rejected. Attendance answers show in the responses.')}</p>
                </section>}

                <section className="ffa-panel">
                  <h4>{isRTL ? 'الرسائل' : 'Messages'}</h4>
                  <label className="ffa-field"><span>{isRTL ? 'رسالة بعد الإرسال' : 'After submitting'}</span>
                    <textarea rows={2} value={draft.successMessage} onChange={(e) => set({ successMessage: e.target.value })} placeholder={isRTL ? 'شكرًا لك، وصلتنا إجابتك.' : 'Thank you — we received your answers.'} /></label>
                  <label className="ffa-field"><span>{isRTL ? 'رسالة عند إغلاق النموذج' : 'When the form is closed'}</span>
                    <textarea rows={2} value={draft.closedMessage} onChange={(e) => set({ closedMessage: e.target.value })} placeholder={isRTL ? 'هذا النموذج لا يستقبل ردودًا حاليًا' : 'This form is not taking responses right now'} /></label>
                  <div className="ffa-en-block">
                    <span className="ffa-mini-label"><span className="ffa-en-badge">EN</span>{isRTL ? 'الرسائل بالإنجليزية (اختياري)' : 'Messages in English (optional)'}</span>
                    <label className="ffa-field"><span>{isRTL ? 'بعد الإرسال' : 'After submitting'}</span>
                      <textarea dir="ltr" rows={2} value={draft.successMessageEn} onChange={(e) => set({ successMessageEn: e.target.value })} placeholder="Thank you — we received your answers." /></label>
                    <label className="ffa-field"><span>{isRTL ? 'عند إغلاق النموذج' : 'When the form is closed'}</span>
                      <textarea dir="ltr" rows={2} value={draft.closedMessageEn} onChange={(e) => set({ closedMessageEn: e.target.value })} placeholder="This form is not taking responses right now" /></label>
                  </div>
                  {(!isSurvey || hasEmail) && (
                    <button type="button" className={`ffa-switch${draft.sendConfirmation ? ' on' : ''}`} onClick={() => set({ sendConfirmation: !draft.sendConfirmation })} aria-pressed={draft.sendConfirmation}>
                      <i />{isRTL ? 'إرسال نسخة من الإجابات لبريد المسجّل' : 'Email the respondent a copy'}
                    </button>
                  )}
                  {!isSurvey && draft.sendConfirmation && !hasEmail && (
                    <p className="ffa-note warn">{isRTL ? 'أضف سؤالًا من نوع «بريد إلكتروني» حتى تصل النسخة للمسجّل.' : 'Add an “Email” question so the copy can be sent.'}</p>
                  )}
                </section>
              </div>
            )}

            {view === 'preview' && (
              <div className="ffp ffp--embed" dir={previewLang === 'ar' ? 'rtl' : 'ltr'}>
                <div className="ffa-preview-lang" role="tablist" dir={isRTL ? 'rtl' : 'ltr'}>
                  <span>{isRTL ? 'معاينة بـ' : 'Preview in'}</span>
                  {[['ar', 'العربية'], ['en', 'English']].map(([k, label]) => (
                    <button key={k} type="button" role="tab" aria-selected={previewLang === k} className={previewLang === k ? 'on' : ''} onClick={() => setPreviewLang(k)}>{label}</button>
                  ))}
                </div>
                <div className="ffp-hero">
                  <span className="ffp-hero-strip" aria-hidden="true" />
                  <h1>{tr(draft, 'title', previewLang) || (isRTL ? 'نموذج بلا عنوان' : 'Untitled form')}</h1>
                  {tr(draft, 'description', previewLang) && <p className="ffp-desc">{tr(draft, 'description', previewLang)}</p>}
                </div>
                <div style={{ height: 14 }} />
                <FormQuestions fields={draft.fields.filter(f => !isIncomplete(f))} answers={preview} lang={previewLang}
                  onChange={(id, v) => setPreview(p => {
                    const next = { ...p, [id]: v };
                    const still = new Set(visibleFields(draft.fields, next).map(f => f.id));
                    Object.keys(next).forEach(k => { if (!still.has(k)) delete next[k]; });
                    return next;
                  })} />
                {!isSurvey && payPage && <PayStep payment={{ title: payPage.title, amount: payPage.amount }} t={FORM_TEXT[previewLang]} />}
                <p className="ffa-note center">{isRTL ? 'معاينة فقط — الإجابات هنا لا تُرسل.' : 'Preview only — nothing here is sent.'}</p>
              </div>
            )}
          </div>

          <div className="ffa-modal-foot">
            <span className="ffa-dirty">{dirty ? (isRTL ? '● تغييرات غير محفوظة' : '● Unsaved changes') : ''}</span>
            <button type="button" className="ffa-btn ghost" onClick={close}>{isRTL ? 'إلغاء' : 'Cancel'}</button>
            <button type="button" className="ffa-btn primary" onClick={save} disabled={saving}>
              {saving ? (isRTL ? 'جارٍ الحفظ…' : 'Saving…') : isSurvey ? (isRTL ? 'حفظ الاستبيان' : 'Save survey') : (isRTL ? 'حفظ النموذج' : 'Save form')}
            </button>
          </div>
        </motion.div>
      </motion.div>
    </Portal>
  );
};

// ─────────────────────────── QR code ───────────────────────────
const STAR = <I d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />;
const QR_ICON = <I><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><path d="M14 14h3v3M21 14v.01M14 21h3M20 18v3" /></I>;
const loadImg = (src) => new Promise((resolve, reject) => {
  const im = new Image();
  im.onload = () => resolve(im);
  im.onerror = reject;
  im.src = src;
});
// Text → lines that fit `max` px with the context's current font.
const wrapLines = (ctx, text, max) => {
  const lines = [];
  let line = '';
  String(text || '').split(/\s+/).filter(Boolean).forEach(w => {
    const next = line ? `${line} ${w}` : w;
    if (line && ctx.measureText(next).width > max) { lines.push(line); line = w; } else line = next;
  });
  if (line) lines.push(line);
  return lines;
};
const QR_FONT = '"Readex Pro", "Cairo", "Segoe UI", Tahoma, sans-serif';
const hasArabic = (t) => /[\u0600-\u06FF]/.test(t || '');

// The form's / survey's link as a QR code, downloadable as a ready-to-print
// PNG with the FabLab logo, the title and the link under it.
const QrModal = ({ isRTL, form, onClose }) => {
  const box = useRef(null);
  const [busy, setBusy] = useState(false);
  const isSurvey = form.kind === 'survey';
  const caption = isSurvey ? 'امسح الرمز للمشاركة في الاستبيان' : 'امسح الرمز للتسجيل';
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const download = async () => {
    setBusy(true);
    try {
      const svg = box.current?.querySelector('svg');
      const qr = await loadImg(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`);
      const logo = await loadImg('/fablab.png').catch(() => null);
      if (document.fonts?.ready) await document.fonts.ready;
      const W = 1200; const PAD = 90; const QR = 760; const TITLE = 58; const LINE = 84;
      const c = document.createElement('canvas');
      const ctx = c.getContext('2d');
      ctx.font = `700 ${TITLE}px ${QR_FONT}`;
      const lines = wrapLines(ctx, form.title, W - PAD * 2).slice(0, 4);
      const logoH = logo ? 120 : 0;
      c.width = W;
      c.height = PAD + (logo ? logoH + 44 : 0) + lines.length * LINE + 36 + QR + 40 + 120 + PAD;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.fillStyle = '#EE2329';
      ctx.fillRect(0, 0, W, 14);
      ctx.fillStyle = '#2A4F7C';
      ctx.fillRect(0, c.height - 14, W, 14);
      let y = PAD;
      if (logo) {
        const lw = logo.width * (logoH / logo.height);
        ctx.drawImage(logo, (W - lw) / 2, y, lw, logoH);
        y += logoH + 44;
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.direction = hasArabic(form.title) ? 'rtl' : 'ltr';
      ctx.fillStyle = '#0f1b2d';
      ctx.font = `700 ${TITLE}px ${QR_FONT}`;
      lines.forEach(l => { y += LINE; ctx.fillText(l, W / 2, y - 18); });
      y += 36;
      ctx.drawImage(qr, (W - QR) / 2, y, QR, QR);
      y += QR + 40;
      ctx.direction = 'rtl';
      ctx.fillStyle = '#3f4d63';
      ctx.font = `600 42px ${QR_FONT}`;
      ctx.fillText(caption, W / 2, y + 42);
      ctx.direction = 'ltr';
      ctx.fillStyle = '#6a7890';
      ctx.font = '500 30px Consolas, "Courier New", monospace';
      ctx.fillText(form.url.replace(/^https?:\/\//, ''), W / 2, y + 100);
      await new Promise((resolve) => c.toBlob((blob) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `${form.slug}-qr.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        resolve();
      }, 'image/png'));
    } catch (e) {
      toast.error(isRTL ? 'تعذّر إنشاء الصورة' : 'Could not create the image');
    } finally { setBusy(false); }
  };

  return (
    <Portal>
      <motion.div className="ffa-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <motion.div className="ffa-modal ffa-qr" dir={isRTL ? 'rtl' : 'ltr'} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }}>
          <div className="ffa-modal-head">
            <div className="ffa-modal-title">
              <span className="ffa-kicker">{isRTL ? 'رمز QR' : 'QR code'} · {isSurvey ? (isRTL ? 'استبيان' : 'Survey') : (isRTL ? 'نموذج تسجيل' : 'Registration form')}</span>
              <h3>{form.title}</h3>
            </div>
            <button type="button" className="ffa-x" onClick={onClose} aria-label={isRTL ? 'إغلاق' : 'Close'}><I d="M18 6 6 18M6 6l12 12" /></button>
          </div>
          <div className="ffa-modal-body">
            <div className="ffa-qr-card">
              <img src="/fablab.png" alt="" className="ffa-qr-logo" />
              <b className="ffa-qr-title" dir={hasArabic(form.title) ? 'rtl' : 'ltr'}>{form.title}</b>
              <div className="ffa-qr-code" ref={box}>
                <QRCode value={form.url} size={512} level="M" style={{ width: '100%', height: 'auto' }} />
              </div>
              <span className="ffa-qr-caption">{caption}</span>
              <span className="ffa-qr-url" dir="ltr">{form.url.replace(/^https?:\/\//, '')}</span>
            </div>
            {!form.isActive && (
              <p className="ffa-note warn">{isRTL
                ? 'هذا الرابط متوقف الآن — من يمسح الرمز يرى رسالة الإغلاق حتى تفعّله.'
                : 'This link is switched off — people who scan it see the closed message until you switch it on.'}</p>
            )}
          </div>
          <div className="ffa-modal-foot">
            <button type="button" className="ffa-btn" onClick={() => copyText(form.url, isRTL)}>{isRTL ? 'نسخ الرابط' : 'Copy link'}</button>
            <a className="ffa-btn ghost" href={`/forms/${form.slug}`} target="_blank" rel="noopener noreferrer">{isRTL ? 'فتح' : 'Open'}</a>
            <span className="ffa-grow" />
            <button type="button" className="ffa-btn primary" onClick={download} disabled={busy}>
              <I d="M12 3v12M7 10l5 5 5-5M5 21h14" />{busy ? (isRTL ? 'جارٍ التجهيز…' : 'Preparing…') : (isRTL ? 'تنزيل صورة QR' : 'Download QR image')}
            </button>
          </div>
        </motion.div>
      </motion.div>
    </Portal>
  );
};

// ─────────────────────────── Survey results ───────────────────────────
const SUMMARY_CHOICE = ['radio', 'dropdown', 'checkbox'];
const fmt1 = (n) => (Number.isFinite(n) ? (Math.round(n * 100) / 100).toFixed(2) : '—');
// Per question: rating → average, share and 1..n counts; choice → count per option.
const surveyStats = (fields, responses) => fields
  .filter(f => f.type === 'rating' || SUMMARY_CHOICE.includes(f.type))
  .map(f => {
    const vals = responses.map(r => r.answers?.[f.id]).filter(v => v != null && v !== '');
    if (f.type === 'rating') {
      const n = f.options.length;
      const nums = vals.map(Number).filter(v => v >= 1 && v <= n);
      const counts = Array.from({ length: n }, (_, i) => nums.filter(v => v === i + 1).length);
      const avg = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : NaN;
      return { field: f, kind: 'rating', n, answered: nums.length, avg, pct: Number.isFinite(avg) ? (avg / n) * 100 : NaN, counts };
    }
    const flat = vals.flatMap(v => (Array.isArray(v) ? v : [v]));
    const opts = [...f.options];
    flat.forEach(v => { if (!opts.includes(v)) opts.push(v); });
    return {
      field: f, kind: 'choice', answered: vals.length,
      rows: opts.map(o => ({ option: o, count: flat.filter(v => v === o).length }))
    };
  });

const SurveySummary = ({ isRTL, stats, total }) => {
  const ratings = stats.filter(x => x.kind === 'rating' && x.answered);
  const overallPct = ratings.length ? ratings.reduce((a, x) => a + x.pct, 0) / ratings.length : NaN;
  const sameScale = ratings.every(x => x.n === (ratings[0]?.n || 5));
  const overallAvg = ratings.length && sameScale ? ratings.reduce((a, x) => a + x.avg, 0) / ratings.length : NaN;
  if (!total) return null;
  return (
    <div className="ffa-sum">
      <div className="ffa-sum-kpis">
        <div><b>{total}</b><span>{isRTL ? 'مشاركة' : 'Responses'}</span></div>
        {Number.isFinite(overallAvg) && <div><b dir="ltr">{fmt1(overallAvg)} <small>/ {ratings[0].n}</small></b><span>{isRTL ? 'متوسط التقييم العام' : 'Overall average'}</span></div>}
        {Number.isFinite(overallPct) && <div className="hl"><b dir="ltr">{Math.round(overallPct)}%</b><span>{isRTL ? 'نسبة الرضا العام' : 'Overall satisfaction'}</span></div>}
      </div>
      {stats.map(st => (
        <section key={st.field.id} className="ffa-sum-q">
          <header>
            <b>{st.field.label}</b>
            <small>{st.answered} {isRTL ? 'إجابة' : 'answers'}</small>
          </header>
          {st.kind === 'rating' ? (
            <>
              <div className="ffa-sum-row">
                <div className="ffa-sum-bar" aria-hidden="true"><i style={{ width: `${Number.isFinite(st.pct) ? st.pct : 0}%` }} /></div>
                <span className="ffa-sum-val"><bdi dir="ltr"><b>{fmt1(st.avg)}</b> / {st.n} · {Number.isFinite(st.pct) ? `${Math.round(st.pct)}%` : '—'}</bdi></span>
              </div>
              <div className="ffa-sum-steps">
                {st.counts.map((c, i) => (
                  <span key={i} title={st.field.options[i] || ''}><em>{i + 1}</em>{st.field.options[i] && <small>{st.field.options[i]}</small>}<b>{c}</b></span>
                ))}
              </div>
            </>
          ) : (
            <div className="ffa-sum-opts">
              {st.rows.map(r => {
                const pct = st.answered ? (r.count / st.answered) * 100 : 0;
                return (
                  <div key={r.option} className="ffa-sum-opt">
                    <span className="ffa-sum-opt-label">{r.option}</span>
                    <span className="ffa-sum-opt-bar"><i style={{ width: `${pct}%` }} /></span>
                    <span className="ffa-sum-opt-val" dir="ltr"><b>{r.count}</b> · {Math.round(pct)}%</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ))}
    </div>
  );
};

// ─────────────────────────── Responses ───────────────────────────
const Responses = ({ isRTL, formId, manager, onBack, onAttendance, onCertificates }) => {
  const [data, setData] = useState(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);
  const [show, setShow] = useState('summary'); // surveys: summary | table
  const [wa, setWa] = useState(null); // the response being messaged on WhatsApp

  const load = useCallback(async () => {
    try { const { data: d } = await api.get(`/fablab-forms/${formId}/responses`); setData(d); }
    catch (err) { toast.error(errMsg(err, isRTL, isRTL ? 'تعذّر تحميل الردود' : 'Could not load responses')); setData({ form: null, responses: [] }); }
  }, [formId, isRTL]);
  useEffect(() => { load(); }, [load]);

  // Columns: the form's questions now, plus any older question only found in answers.
  const columns = useMemo(() => {
    if (!data?.form) return [];
    const cols = (data.form.fields || []).filter(f => !NO_ANSWER.includes(f.type));
    const ids = new Set(cols.map(c => c.id));
    (data.responses || []).forEach(r => (r.fieldsSnapshot || []).forEach(f => {
      if (!NO_ANSWER.includes(f.type) && !ids.has(f.id)) { ids.add(f.id); cols.push({ ...f, old: true }); }
    }));
    return cols;
  }, [data]);
  // A payment column when the form pays through a page (or did before).
  const showPay = !!(data?.form?.payment || (data?.responses || []).some(r => r.payment));
  // An attendance column once the form asks for it at an event (or has answers).
  const showAttend = !!((data?.form?.eventStartsAt && data?.form?.askAttendance) || (data?.responses || []).some(r => r.attendance));
  // Attendance taken at the event («التحضير»): days each person was marked present.
  const attendDays = data?.form?.attendDays || [];
  const showCame = (data?.responses || []).some(r => (r.attended || []).length);
  const cameText = (r) => (attendDays.length > 1
    ? (isRTL ? `${(r.attended || []).length} من ${attendDays.length}` : `${(r.attended || []).length} / ${attendDays.length}`)
    : (r.attended || []).length ? (isRTL ? 'حضر' : 'Came') : (isRTL ? 'لم يحضر' : 'Absent'));

  const rows = useMemo(() => {
    const list = data?.responses || [];
    const needle = q.trim().toLowerCase();
    if (!needle) return list;
    return list.filter(r => r.reference.toLowerCase().includes(needle)
      || columns.some(c => answerText(c, r.answers?.[c.id]).toLowerCase().includes(needle)));
  }, [data, q, columns]);

  const isSurvey = data?.form?.kind === 'survey';
  // A WhatsApp column once anyone left a phone number.
  const showWa = !isSurvey && (data?.responses || []).some(r => phoneOf(r, columns));
  const waLogged = (id, contacts) => setData(d => ({ ...d, responses: d.responses.map(x => (x.responseId === id ? { ...x, contacts } : x)) }));
  const stats = useMemo(() => (isSurvey ? surveyStats(data.form.fields || [], data.responses || []) : []), [isSurvey, data]);

  const exportXlsx = () => {
    const form = data.form;
    const payHead = showPay ? [isRTL ? 'حالة الدفع' : 'Payment', isRTL ? 'رقم الدفع' : 'Payment ref', isRTL ? 'المبلغ' : 'Amount'] : [];
    const attendHead = showAttend ? [isRTL ? 'تأكيد الحضور' : 'Attendance'] : [];
    const cameHead = showCame ? [isRTL ? 'التحضير (أيام الحضور)' : 'Days attended'] : [];
    const header = [isRTL ? 'رقم التسجيل' : 'Reference', isRTL ? 'تاريخ الإرسال' : 'Submitted', ...payHead, ...attendHead, ...cameHead, ...columns.map(c => c.label)];
    const body = (data.responses || []).map(r => [
      r.reference, fmtDateTime(r.createdAt, isRTL),
      ...(showPay ? [payStatusText(r.payment, isRTL), r.payment?.reference || '', r.payment ? r.payment.amount : ''] : []),
      ...(showAttend ? [attendText(r.attendance, isRTL)] : []),
      ...(showCame ? [cameText(r)] : []),
      ...columns.map(c => answerText(c, r.answers?.[c.id]))
    ]);
    const ws = XLSX.utils.aoa_to_sheet([header, ...body]);
    ws['!cols'] = header.map((h, i) => ({ wch: Math.min(60, Math.max(12, String(h).length + 2, ...body.map(row => String(row[i] ?? '').length + 2))) }));
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: body.length, c: header.length - 1 } }) };
    const wb = XLSX.utils.book_new();
    wb.Workbook = { Views: [{ RTL: isRTL }] };
    XLSX.utils.book_append_sheet(wb, ws, isRTL ? 'الردود' : 'Responses');
    if (isSurvey && stats.length) {
      // A results sheet: each rating's average / share / counts, each choice's counts.
      const maxN = Math.max(0, ...stats.filter(x => x.kind === 'rating').map(x => x.n));
      const rows = [[isRTL ? 'السؤال' : 'Question', isRTL ? 'عدد الإجابات' : 'Answers', isRTL ? 'المتوسط' : 'Average', isRTL ? 'النسبة' : 'Share',
        ...Array.from({ length: maxN }, (_, i) => String(i + 1))]];
      stats.filter(x => x.kind === 'rating').forEach(x => rows.push([
        x.field.label, x.answered, Number.isFinite(x.avg) ? Number(fmt1(x.avg)) : '', Number.isFinite(x.pct) ? `${Math.round(x.pct)}%` : '', ...x.counts
      ]));
      stats.filter(x => x.kind === 'choice').forEach(x => {
        rows.push([]);
        rows.push([x.field.label, x.answered]);
        x.rows.forEach(r => rows.push([`   ${r.option}`, r.count, '', x.answered ? `${Math.round((r.count / x.answered) * 100)}%` : '']));
      });
      const ss = XLSX.utils.aoa_to_sheet(rows);
      ss['!cols'] = [{ wch: 60 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, ...Array.from({ length: maxN }, () => ({ wch: 6 }))];
      XLSX.utils.book_append_sheet(wb, ss, isRTL ? 'النتائج' : 'Results');
    }
    const day = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `${form.slug}-responses-${day}.xlsx`);
  };

  const removeResponse = async (r) => {
    if (!window.confirm(isRTL ? `حذف الرد ${r.reference} نهائيًا؟` : `Delete response ${r.reference} for good?`)) return;
    try {
      await api.delete(`/fablab-forms/responses/${r.responseId}`);
      toast.success(isRTL ? 'تم حذف الرد' : 'Response deleted');
      setOpen(null); load();
    } catch (err) { toast.error(errMsg(err, isRTL, 'Error')); }
  };

  const form = data?.form;
  return (
    <motion.div className="ffa-resp" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <div className="ffa-resp-head">
        <button type="button" className="ffa-btn ghost" onClick={onBack}>
          <I d={isRTL ? 'm9 18 6-6-6-6' : 'm15 18-6-6 6-6'} />{isRTL ? 'كل النماذج' : 'All forms'}
        </button>
        <div className="ffa-resp-title">
          <h3>{form?.title || '…'}</h3>
          <span>{data ? `${(data.responses || []).length} ${isRTL ? 'ردًا' : 'responses'}` : ''}</span>
        </div>
        <div className="ffa-resp-tools">
          {form && !isSurvey && onAttendance && (
            <button type="button" className="ffa-btn" onClick={onAttendance}>
              <I><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="m16 11 2 2 4-4" /></I>{isRTL ? 'التحضير' : 'Attendance'}
            </button>
          )}
          {form && !isSurvey && onCertificates && (
            <button type="button" className="ffa-btn" onClick={onCertificates}>
              <I><circle cx="12" cy="9" r="6" /><path d="m8.5 13.5-1.5 8 5-3 5 3-1.5-8" /></I>{isRTL ? 'الشهادات' : 'Certificates'}
            </button>
          )}
          {isSurvey && (
            <div className="ffa-filter" role="tablist">
              {[['summary', isRTL ? 'ملخص النتائج' : 'Results'], ['table', isRTL ? 'كل الردود' : 'All answers']].map(([k, label]) => (
                <button key={k} type="button" role="tab" aria-selected={show === k} className={show === k ? 'on' : ''} onClick={() => setShow(k)}>{label}</button>
              ))}
            </div>
          )}
          <label className="ffa-search">
            <I><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></I>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={isRTL ? 'بحث في الردود…' : 'Search responses…'} />
          </label>
          <button type="button" className="ffa-btn excel" onClick={exportXlsx} disabled={!data?.responses?.length}>
            <I><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M9 13l6 6M15 13l-6 6" /></I>
            {isRTL ? 'تصدير Excel' : 'Export Excel'}
          </button>
        </div>
      </div>

      {!data ? <div className="ffa-loading">{isRTL ? 'جارٍ التحميل…' : 'Loading…'}</div>
        : isSurvey && show === 'summary' && (data.responses || []).length ? (
          <SurveySummary isRTL={isRTL} stats={stats} total={(data.responses || []).length} />
        ) : !rows.length ? (
          <div className="ffa-empty">
            <span>📭</span>
            <b>{q ? (isRTL ? 'لا نتائج مطابقة' : 'No matches') : (isRTL ? 'لا توجد ردود بعد' : 'No responses yet')}</b>
            {!q && (isRTL ? 'شارك رابط النموذج لتبدأ الردود بالوصول.' : 'Share the form link to start getting answers.')}
          </div>
        ) : (
          <div className="ffa-table-wrap">
            <table className="ffa-table">
              <thead>
                <tr>
                  <th>{isRTL ? 'الرقم' : 'Ref'}</th>
                  {showWa && <th>{isRTL ? 'واتساب' : 'WhatsApp'}</th>}
                  <th>{isRTL ? 'التاريخ' : 'Date'}</th>
                  {showPay && <th>{isRTL ? 'الدفع' : 'Payment'}</th>}
                  {showAttend && <th>{isRTL ? 'الحضور' : 'Attendance'}</th>}
                  {showCame && <th>{isRTL ? 'التحضير' : 'Came'}</th>}
                  {columns.map(c => <th key={c.id} title={c.label} className={c.old ? 'old' : ''}>{c.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.responseId} onClick={() => setOpen(r)}>
                    <td><b className="ffa-ref" dir="ltr">{r.reference}</b></td>
                    {showWa && (
                      <td className="nowrap">
                        {waDigits(phoneOf(r, columns)) ? (
                          <button type="button" className={`ffa-wa-btn ${(r.contacts || []).length ? 'sent' : ''}`}
                            onClick={(e) => { e.stopPropagation(); setWa(r); }}
                            title={(r.contacts || []).length ? (isRTL ? `أُرسلت ${(r.contacts || []).length} رسالة — آخرها ${fmtDateTime(r.contacts[r.contacts.length - 1].at, isRTL)}` : 'Messaged') : (isRTL ? 'مراسلة على واتساب' : 'Message on WhatsApp')}
                            aria-label={isRTL ? `واتساب ${r.respondentName || r.reference}` : `WhatsApp ${r.reference}`}>
                            {WA_ICON}{(r.contacts || []).length ? <i>✓ {(r.contacts || []).length}</i> : null}
                          </button>
                        ) : <span className="ffa-dash" title={isRTL ? 'لا يوجد رقم جوال صالح' : 'No valid phone'}>—</span>}
                      </td>
                    )}
                    <td className="nowrap">{fmtDateTime(r.createdAt, isRTL)}</td>
                    {showPay && (
                      <td className="nowrap">
                        <span className={`ffa-paychip ${r.payment?.status || 'none'}`}>{payStatusText(r.payment, isRTL)}</span>
                        {r.payment?.reference && <small className="ffa-payref" dir="ltr">{r.payment.reference}</small>}
                      </td>
                    )}
                    {showAttend && (
                      <td className="nowrap"><span className={`ffa-paychip ${ATTEND[r.attendance]?.[2] === 'yes' ? 'verified' : r.attendance === 'no' ? 'rejected' : 'none'}`}>{attendText(r.attendance, isRTL)}</span></td>
                    )}
                    {showCame && (
                      <td className="nowrap"><span className={`ffa-paychip ${(r.attended || []).length ? 'verified' : 'none'}`}>{cameText(r)}</span></td>
                    )}
                    {columns.map(c => {
                      const txt = answerText(c, r.answers?.[c.id]);
                      return <td key={c.id} title={txt}>{txt.length > 60 ? `${txt.slice(0, 60)}…` : (txt || <span className="ffa-dash">—</span>)}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

      <AnimatePresence>
        {open && (
          <Portal>
            <motion.div className="ffa-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(null); }}>
              <motion.div className="ffa-modal ffa-detail" dir={isRTL ? 'rtl' : 'ltr'} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }}>
                <div className="ffa-modal-head">
                  <div className="ffa-modal-title">
                    <span className="ffa-kicker">{fmtDateTime(open.createdAt, isRTL)}</span>
                    <h3 dir="ltr">{open.reference}</h3>
                  </div>
                  <button type="button" className="ffa-x" onClick={() => setOpen(null)} aria-label={isRTL ? 'إغلاق' : 'Close'}><I d="M18 6 6 18M6 6l12 12" /></button>
                </div>
                <div className="ffa-modal-body">
                  {showPay && (
                    <div className={`ffa-paybox ${open.payment?.status || 'none'}`}>
                      <span className="ffa-pay-ico">{CARD_ICON}</span>
                      <div>
                        <b>{payStatusText(open.payment, isRTL)}</b>
                        <small>{open.payment
                          ? <><span dir="ltr">{open.payment.reference}</span> · {fmtMoney(open.payment.amount)} {isRTL ? 'ر.س' : 'SAR'} · {fmtDateTime(open.payment.createdAt, isRTL)}</>
                          : (isRTL ? 'لم يُسجَّل دفع لهذا الرد بعد — يُراجَع الدفع من تبويب «صفحات الدفع».' : 'No payment for this response yet — payments are reviewed in the Payment Pages tab.')}</small>
                      </div>
                    </div>
                  )}
                  {showAttend && (
                    <p className="ffa-note">
                      {isRTL ? 'الحضور: ' : 'Attendance: '}<b>{attendText(open.attendance, isRTL)}</b>
                      {open.attendanceAt ? ` · ${fmtDateTime(open.attendanceAt, isRTL)}` : ''}
                      {(open.remindersSent || []).length > 0 && ` · ${isRTL ? 'أُرسل تذكير قبل' : 'Reminded'} ${open.remindersSent.slice().sort((a, b) => b - a).join(isRTL ? ' و' : ', ')} ${isRTL ? 'أيام' : 'days before'}`}
                    </p>
                  )}
                  <dl className="ffa-answers">
                    {(open.fieldsSnapshot?.length ? open.fieldsSnapshot : columns).filter(f => !NO_ANSWER.includes(f.type) && open.answers?.[f.id] != null).map(f => (
                      <div key={f.id}><dt>{f.label}</dt><dd>{answerText(f, open.answers[f.id])}</dd></div>
                    ))}
                  </dl>
                </div>
                <div className="ffa-modal-foot">
                  {manager && <button type="button" className="ffa-btn danger" onClick={() => removeResponse(open)}>{isRTL ? 'حذف الرد' : 'Delete response'}</button>}
                  <span className="ffa-grow" />
                  {showWa && waDigits(phoneOf(open, columns)) && (
                    <button type="button" className="ffa-btn ffa-wa-send" onClick={() => { setWa(open); setOpen(null); }}>{WA_ICON}{isRTL ? 'واتساب' : 'WhatsApp'}</button>
                  )}
                  <button type="button" className="ffa-btn ghost" onClick={() => setOpen(null)}>{isRTL ? 'إغلاق' : 'Close'}</button>
                </div>
              </motion.div>
            </motion.div>
          </Portal>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {wa && data?.form && (
          <FabFormWhatsApp form={data.form} response={(data.responses || []).find(x => x.responseId === wa.responseId) || wa} list={rows} columns={columns}
            onClose={() => setWa(null)} onLogged={waLogged} onMove={setWa} />
        )}
      </AnimatePresence>
    </motion.div>
  );
};

// ─────────────────────────── Tab ───────────────────────────
const FabFormsTab = ({ isRTL }) => {
  const [forms, setForms] = useState(null);
  const [editing, setEditing] = useState(null); // null | 'new' | { preset } | form
  const [viewing, setViewing] = useState(null); // formId
  const [attending, setAttending] = useState(null); // formId («التحضير»)
  const [certifying, setCertifying] = useState(null); // formId («الشهادات»)
  const [qrFor, setQrFor] = useState(null); // form
  const [filter, setFilter] = useState('all'); // all | form | survey
  const manager = isManager();
  const newSurvey = (parentFormId = null) => setEditing({ preset: NEW_SURVEY(parentFormId) });

  const load = useCallback(async () => {
    try { const { data } = await api.get('/fablab-forms'); setForms(data.forms || []); }
    catch (err) { setForms(f => f || []); toast.error(errMsg(err, isRTL, isRTL ? 'تعذّر تحميل النماذج' : 'Could not load forms')); }
  }, [isRTL]);
  useEffect(() => { load(); }, [load]);

  const totals = useMemo(() => (forms || []).reduce((t, f) => ({
    live: t.live + (f.closedReason ? 0 : 1), responses: t.responses + (f.responseCount || 0),
    surveys: t.surveys + (f.kind === 'survey' ? 1 : 0)
  }), { live: 0, responses: 0, surveys: 0 }), [forms]);
  // "All": each registration form followed by its own surveys.
  const shownForms = useMemo(() => {
    const list = forms || [];
    if (filter !== 'all') return list.filter(f => (f.kind || 'form') === filter);
    const ids = new Set(list.map(f => f.formId));
    const out = [];
    list.forEach(f => {
      if (f.kind === 'survey' && f.parentFormId && ids.has(f.parentFormId)) return;
      out.push(f);
      if (f.kind !== 'survey') list.filter(x => x.kind === 'survey' && x.parentFormId === f.formId).forEach(x => out.push(x));
    });
    return out;
  }, [forms, filter]);

  const replace = (f) => setForms(list => list.map(x => (x.formId === f.formId ? f : x)));
  const toggle = async (f) => {
    try {
      const { data } = await api.patch(`/fablab-forms/${f.formId}/active`, { isActive: !f.isActive });
      replace(data.form);
      toast.success(data.form.isActive ? (isRTL ? 'تم التفعيل' : 'Switched on') : (isRTL ? 'تم الإيقاف' : 'Switched off'));
    } catch (err) { toast.error(errMsg(err, isRTL, 'Error')); }
  };
  const duplicate = async (f) => {
    try {
      await api.post(`/fablab-forms/${f.formId}/duplicate`);
      toast.success(isRTL ? 'تم إنشاء نسخة (متوقفة)' : 'Copy created (off)');
      load();
    } catch (err) { toast.error(errMsg(err, isRTL, 'Error')); }
  };
  const remove = async (f) => {
    if (!window.confirm(isRTL ? `حذف النموذج «${f.title}»؟` : `Delete the form "${f.title}"?`)) return;
    try {
      await api.delete(`/fablab-forms/${f.formId}`);
      toast.success(isRTL ? 'تم حذف النموذج' : 'Form deleted'); load();
    } catch (err) {
      if (err.response?.status !== 409) { toast.error(errMsg(err, isRTL, 'Error')); return; }
      const n = err.response.data?.responseCount;
      const word = isRTL ? 'حذف' : 'DELETE';
      const typed = window.prompt(isRTL
        ? `لهذا النموذج ${n} ردًا. الحذف سيمحو النموذج وكل ردوده نهائيًا — لا توجد نسخة احتياطية.\nصدّر الردود إلى Excel أولًا إن احتجتها.\n\nاكتب «${word}» للتأكيد:`
        : `This form has ${n} responses. Deleting removes the form and every response for good — there is no backup.\nExport to Excel first if you need them.\n\nType "${word}" to confirm:`);
      if ((typed || '').trim() !== word) return;
      try {
        await api.delete(`/fablab-forms/${f.formId}?withResponses=1`);
        toast.success(isRTL ? 'تم حذف النموذج وردوده' : 'Form and responses deleted'); load();
      } catch (e2) { toast.error(errMsg(e2, isRTL, 'Error')); }
    }
  };

  return (
    <motion.div className="ffa" dir={isRTL ? 'rtl' : 'ltr'} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
      {certifying ? (
        <FabFormCertificates formId={certifying} manager={manager} onBack={() => { setViewing(certifying); setCertifying(null); }} />
      ) : attending ? (
        <FabFormAttendance isRTL={isRTL} formId={attending} manager={manager} onBack={() => { setAttending(null); load(); }} />
      ) : viewing ? (
        <Responses isRTL={isRTL} formId={viewing} manager={manager} onBack={() => { setViewing(null); load(); }}
          onAttendance={() => { setAttending(viewing); setViewing(null); }}
          onCertificates={() => { setCertifying(viewing); setViewing(null); }} />
      ) : (
        <>
          <div className="ffa-header">
            <div>
              <span className="ffa-kicker"><i className="ffa-live" />{isRTL ? 'نماذج فاب لاب' : 'FabLab forms'}</span>
              <h2>{isRTL ? 'نماذج التسجيل والاستبيانات' : 'Registration forms & surveys'}</h2>
              <p>{isRTL
                ? 'أنشئ نماذجك الخاصة بدل Google Forms، واربط بكل نموذج استبيان رضا (أو أنشئ استبيانًا مستقلًا)، وشارك الرابط أو رمز QR، وصدّر الردود ونتائجها إلى Excel.'
                : 'Build your own forms instead of Google Forms, add a satisfaction survey to any form (or a standalone one), share the link or a QR code and export answers and results to Excel.'}</p>
            </div>
            {manager && (
              <div className="ffa-header-actions">
                <button type="button" className="ffa-btn big" onClick={() => newSurvey()}>{STAR}{isRTL ? 'استبيان جديد' : 'New survey'}</button>
                <button type="button" className="ffa-btn primary big" onClick={() => setEditing('new')}>＋ {isRTL ? 'نموذج جديد' : 'New form'}</button>
              </div>
            )}
          </div>

          <div className="ffa-kpis four">
            <div className="ffa-kpi"><b>{forms ? forms.length - totals.surveys : '—'}</b><span>{isRTL ? 'نموذج تسجيل' : 'Forms'}</span></div>
            <div className="ffa-kpi amber"><b>{forms ? totals.surveys : '—'}</b><span>{isRTL ? 'استبيان' : 'Surveys'}</span></div>
            <div className="ffa-kpi green"><b>{forms ? totals.live : '—'}</b><span>{isRTL ? 'مفعّل الآن' : 'Live now'}</span></div>
            <div className="ffa-kpi navy"><b>{forms ? totals.responses : '—'}</b><span>{isRTL ? 'إجمالي الردود' : 'Responses'}</span></div>
          </div>

          {forms && forms.length > 0 && (
            <div className="ffa-filter" role="tablist">
              {[['all', isRTL ? 'الكل' : 'All', forms.length], ['form', isRTL ? 'نماذج التسجيل' : 'Forms', forms.length - totals.surveys], ['survey', isRTL ? 'الاستبيانات' : 'Surveys', totals.surveys]].map(([k, label, n]) => (
                <button key={k} type="button" role="tab" aria-selected={filter === k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{label}<i>{n}</i></button>
              ))}
            </div>
          )}

          {!forms ? <div className="ffa-loading">{isRTL ? 'جارٍ التحميل…' : 'Loading…'}</div>
            : !forms.length ? (
              <div className="ffa-empty">
                <span>📝</span>
                <b>{isRTL ? 'لا توجد نماذج بعد' : 'No forms yet'}</b>
                {isRTL ? 'أنشئ أول نموذج وشارك رابطه.' : 'Create your first form and share its link.'}
                {manager && <button type="button" className="ffa-btn primary" onClick={() => setEditing('new')}>＋ {isRTL ? 'نموذج جديد' : 'New form'}</button>}
              </div>
            ) : (
              <div className="ffa-cards">
                {!shownForms.length && (
                  <div className="ffa-empty small">{filter === 'survey'
                    ? (isRTL ? 'لا توجد استبيانات بعد — أضف استبيانًا لنموذج أو أنشئ استبيانًا مستقلًا.' : 'No surveys yet — add one to a form or create a standalone survey.')
                    : (isRTL ? 'لا توجد نماذج هنا.' : 'Nothing here.')}</div>
                )}
                {shownForms.map((f, i) => {
                  const st = STATUS[f.closedReason || 'live'];
                  const qn = (f.fields || []).filter(x => !NO_ANSWER.includes(x.type)).length;
                  const isSurvey = f.kind === 'survey';
                  const linked = (f.surveys || []).map(x => forms.find(y => y.formId === x.formId) || x);
                  return (
                    <motion.article key={f.formId} className={`ffa-card ${st.cls}${isSurvey ? ' is-survey' : ''}${isSurvey && f.parent && filter === 'all' ? ' is-child' : ''}`} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
                      <div className="ffa-card-top">
                        <span className="ffa-card-tags">
                          <span className={`ffa-state ${st.cls}`}><i />{isRTL ? st.ar : st.en}</span>
                          {isSurvey && <span className="ffa-kind">{STAR}{isRTL ? 'استبيان' : 'Survey'}</span>}
                        </span>
                        <button type="button" className="ffa-count" onClick={() => setViewing(f.formId)} title={isRTL ? 'الردود' : 'Responses'}>
                          <b>{f.responseCount}</b><small>{f.maxResponses ? `/ ${f.maxResponses} ` : ''}{isRTL ? 'رد' : 'resp.'}</small>
                        </button>
                      </div>
                      <h4>{f.title}</h4>
                      {isSurvey && (
                        <span className="ffa-parent">
                          <I d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
                          {f.parent ? <>{isRTL ? 'مرتبط بـ: ' : 'Linked to: '}<b>{f.parent.title}</b></> : (isRTL ? 'استبيان مستقل' : 'Standalone survey')}
                        </span>
                      )}
                      {f.description && <p className="ffa-card-desc">{f.description}</p>}
                      <div className="ffa-card-meta">
                        <span><I d="M9 11l3 3L22 4" />{qn} {isRTL ? 'سؤال' : 'questions'}</span>
                        {f.eventStartsAt && <span><I><rect x="3" y="4" width="18" height="18" rx="2.5" /><path d="M16 2v4M8 2v4M3 10h18" /></I>{isRTL ? 'الفعالية' : 'Event'} {fmtDateTime(f.eventStartsAt, isRTL)}</span>}
                        {f.payment && (
                          <span className={`ffa-paymeta${f.payment.closedReason ? ' warn' : ''}`}>
                            {CARD_ICON}
                            {f.payment.missing ? (isRTL ? 'صفحة الدفع محذوفة' : 'Payment page deleted')
                              : <>{fmtMoney(f.payment.amount)} {isRTL ? 'ر.س' : 'SAR'} · {f.payment.title}</>}
                          </span>
                        )}
                        {f.opensAt && <span><I><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></I>{isRTL ? 'يُفتح' : 'Opens'} {fmtDateTime(f.opensAt, isRTL)}</span>}
                        {f.closesAt && <span><I><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></I>{isRTL ? 'يُغلق' : 'Closes'} {fmtDateTime(f.closesAt, isRTL)}</span>}
                      </div>
                      <div className="ffa-link">
                        <span dir="ltr">{f.url.replace(/^https?:\/\//, '')}</span>
                        <button type="button" onClick={() => setQrFor(f)} title={isRTL ? 'رمز QR' : 'QR code'}>{QR_ICON}</button>
                        <button type="button" onClick={() => copyText(f.url, isRTL)} title={isRTL ? 'نسخ الرابط' : 'Copy link'}><I><rect x="9" y="9" width="12" height="12" rx="2.5" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></I></button>
                        <a href={`/forms/${f.slug}`} target="_blank" rel="noopener noreferrer" title={isRTL ? 'فتح' : 'Open'}><I d="M14 3h7v7M21 3l-9 9M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5" /></a>
                      </div>
                      {!isSurvey && (linked.length > 0 || manager) && (
                        <div className="ffa-linked">
                          <span className="ffa-mini-label">{isRTL ? 'الاستبيانات المرتبطة' : 'Linked surveys'}</span>
                          {linked.map(x => (
                            <div key={x.formId} className="ffa-linked-item">
                              <button type="button" className="ffa-linked-open" onClick={() => setViewing(x.formId)} title={isRTL ? 'النتائج' : 'Results'}>
                                <i className={x.closedReason ? '' : 'on'} />{STAR}<span>{x.title}</span>
                                {x.responseCount != null && <b>{x.responseCount}</b>}
                              </button>
                              {x.url && <button type="button" className="ffa-linked-qr" onClick={() => setQrFor(x)} title={isRTL ? 'رمز QR' : 'QR code'}>{QR_ICON}</button>}
                            </div>
                          ))}
                          {manager && (
                            <button type="button" className="ffa-linked-add" onClick={() => newSurvey(f.formId)}>＋ {isRTL ? 'إضافة استبيان لهذا النموذج' : 'Add a survey to this form'}</button>
                          )}
                        </div>
                      )}
                      <div className="ffa-card-foot">
                        <button type="button" className="ffa-btn primary" onClick={() => setViewing(f.formId)}>{isSurvey ? (isRTL ? 'النتائج' : 'Results') : (isRTL ? 'الردود' : 'Responses')}</button>
                        {!isSurvey && (
                          <button type="button" className="ffa-btn" onClick={() => setAttending(f.formId)} title={isRTL ? 'تحضير المسجّلين في أيام الفعالية' : 'Take attendance on the event days'}>
                            <I><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="m16 11 2 2 4-4" /></I>{isRTL ? 'التحضير' : 'Attendance'}
                          </button>
                        )}
                        {manager && (
                          <>
                            <button type="button" className={`ffa-switch${f.isActive ? ' on' : ''}`} onClick={() => toggle(f)} aria-pressed={f.isActive}
                              title={f.isActive ? (isRTL ? 'إيقاف النموذج' : 'Switch off') : (isRTL ? 'تفعيل النموذج' : 'Switch on')}>
                              <i />{f.isActive ? (isRTL ? 'مفعّل' : 'On') : (isRTL ? 'متوقف' : 'Off')}
                            </button>
                            <span className="ffa-grow" />
                            <button type="button" className="ffa-icon-btn" onClick={() => setEditing(f)} title={isRTL ? 'تعديل' : 'Edit'}><I d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></button>
                            <button type="button" className="ffa-icon-btn" onClick={() => duplicate(f)} title={isRTL ? 'نسخ النموذج' : 'Duplicate'}><I><rect x="9" y="9" width="12" height="12" rx="2.5" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></I></button>
                            <button type="button" className="ffa-icon-btn danger" onClick={() => remove(f)} title={isRTL ? 'حذف' : 'Delete'}><I d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" /></button>
                          </>
                        )}
                      </div>
                    </motion.article>
                  );
                })}
              </div>
            )}
        </>
      )}

      <AnimatePresence>
        {editing && (
          <FormEditor key={editing === 'new' || editing.preset ? 'new' : editing.formId} isRTL={isRTL}
            form={editing === 'new' || editing.preset ? null : editing} preset={editing.preset || null} forms={forms || []}
            onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {qrFor && <QrModal key={qrFor.formId} isRTL={isRTL} form={qrFor} onClose={() => setQrFor(null)} />}
      </AnimatePresence>
    </motion.div>
  );
};

export default FabFormsTab;

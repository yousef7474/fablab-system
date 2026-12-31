import React, { useState } from 'react';
import { toast } from 'react-toastify';
import { AutoArea } from '../TrainingKits/KitParts';
import { waDigits, waUrl } from '../OnlineMeetings/meetShared';
import { errMsg, dayMid, timeAr, shortAt, firstName } from './msShared';

// «مراسلة المستفيد» in a session request on the desk (the admin page and
// the manager): a reminder of the session (the automatic ones go a day and
// an hour before) or a written message, by email (sent by the server) or
// WhatsApp (wa.me from the staff's own WhatsApp — like the rest of the
// platform), and the log of everything sent about the session.
const PLACE = 'فاب لاب الأحساء — مؤسسة عبدالمنعم الراشد الإنسانية';
const KIND_AR = { remind_day: 'تذكير قبل يوم', remind_hour: 'تذكير قبل ساعة', reminder: 'تذكير بالموعد', custom: 'رسالة' };
const CHANNEL_AR = { email: '✉️ بريد', whatsapp: '💬 واتساب', platform: '🔔 المنصة' };
const RESULT = {
  sent: { label: 'أُرسل', tone: 'ok' },
  opened: { label: 'فُتح في واتساب', tone: 'ok' },
  skipped: { label: 'لم يُرسل — لا بريد صالح أو البريد غير مفعّل', tone: 'gold' },
  failed: { label: 'تعذّر الإرسال', tone: 'bad' }
};
const slotText = (s) => `${timeAr(s.startTime)} – ${timeAr(s.endTime)}`;
const sign = '\nفاب لاب الأحساء';

export const reminderWa = (s, managerName) => [
  `مرحبًا ${firstName(s.name)} 👋`,
  `نذكّرك بموعد جلستك الحضورية مع ${managerName || 'مدير فاب لاب الأحساء'} (${s.no}):`,
  `📅 ${dayMid(s.date)}`,
  `🕐 ${slotText(s)}`,
  `📍 ${PLACE}`,
  '',
  'يرجى الحضور قبل الموعد بعشر دقائق، وإبراز رمز الدخول (QR) من جوالك عند الدخول — تجده في بريد القبول أو في صفحة طلبك:',
  s.statusLink
].filter(x => x != null).join('\n') + sign;

export const customWa = (s, text) => [
  `مرحبًا ${firstName(s.name)} 👋`,
  text.trim(),
  '',
  `بخصوص طلب جلستك (${s.no}) — ${dayMid(s.date)} ${timeAr(s.startTime)}:`,
  s.statusLink
].filter(x => x != null).join('\n') + sign;

const mailedToast = (m, what) => {
  if (m === 'sent') toast.success(`أُرسل ${what} بالبريد`);
  else if (m === 'skipped') toast.warn('لم يُرسل البريد — لا يوجد بريد صالح للمستفيد أو البريد غير مفعّل');
  else toast.error('تعذّر إرسال البريد — أعد المحاولة');
};

const SessionMessages = ({ api, base, s, managerName, onSent }) => {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState('');
  const canRemind = s.status === 'approved' && !s.past;
  const hasWa = !!waDigits(s.phone);
  const enough = text.trim().length >= 5;
  const log = (s.messages || []).slice().reverse();

  const email = async (kind) => {
    setBusy(`${kind}-email`);
    try {
      const { data: r } = await api.post(`${base}/${s.id}/message`, { channel: 'email', kind, text });
      mailedToast(r.mailed, kind === 'reminder' ? 'التذكير' : 'الرسالة');
      if (kind === 'custom' && r.mailed === 'sent') setText('');
      onSent(r);
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر الإرسال'));
    } finally {
      setBusy('');
    }
  };
  const whatsapp = async (kind) => {
    window.open(waUrl(s.phone, kind === 'reminder' ? reminderWa(s, managerName) : customWa(s, text)), '_blank', 'noopener');
    try {
      const { data: r } = await api.post(`${base}/${s.id}/message`, { channel: 'whatsapp', kind, text });
      if (kind === 'custom') setText('');
      onSent(r);
    } catch { /* the message went; the log is best-effort */ }
  };

  return (
    <section className="ms-msg" aria-label="مراسلة المستفيد">
      <h5>✉ مراسلة المستفيد</h5>
      {canRemind && (
        <div className="ms-msg-row">
          <span>
            <b>🔔 تذكير بالموعد</b>
            <small>الموعد والمكان ورمز الدخول — يصل تلقائيًا بالبريد قبل الجلسة بيوم وقبلها بساعة، ويمكنك إرساله الآن.</small>
          </span>
          <span className="ms-msg-btns">
            <button type="button" className="tk-btn sm" disabled={!!busy} onClick={() => email('reminder')}>{busy === 'reminder-email' ? 'جارٍ الإرسال…' : '✉️ بالبريد'}</button>
            <button type="button" className="tk-btn sm wa" disabled={!hasWa} title={hasWa ? '' : 'رقم الجوال غير صالح لواتساب'} onClick={() => whatsapp('reminder')}>💬 واتساب</button>
          </span>
        </div>
      )}
      <div className="ms-msg-custom">
        <label className="tk-lbl" htmlFor={`ms-msg-${s.id}`}>رسالة للمستفيد</label>
        <AutoArea id={`ms-msg-${s.id}`} rows={2} value={text} onChange={setText} maxLength={2000}
          placeholder="مثل: نرجو إحضار العرض التقديمي معك — أو: تغيّر مكان الجلسة إلى قاعة الاجتماعات" />
        <span className="ms-msg-btns">
          <button type="button" className="tk-btn sm" disabled={!enough || !!busy} onClick={() => email('custom')}>{busy === 'custom-email' ? 'جارٍ الإرسال…' : '✉️ إرسال بالبريد'}</button>
          <button type="button" className="tk-btn sm wa" disabled={!enough || !hasWa} title={hasWa ? '' : 'رقم الجوال غير صالح لواتساب'} onClick={() => whatsapp('custom')}>💬 إرسال عبر واتساب</button>
        </span>
      </div>
      {log.length > 0 && (
        <details className="ms-msg-log">
          <summary>سجل المراسلات ({log.length})</summary>
          <ul>
            {log.map((m, i) => {
              const res = RESULT[m.result] || RESULT.sent;
              return (
                <li key={`${m.at}-${i}`}>
                  <span className="ms-msg-when">{shortAt(m.at)}</span>
                  <span className="ms-msg-what">
                    <b>{KIND_AR[m.kind] || 'رسالة'} {m.to === 'manager' ? 'للمدير' : 'للمستفيد'}</b>
                    <small>{CHANNEL_AR[m.channel] || m.channel} · {m.auto ? 'تلقائي' : m.by}</small>
                    {m.text && <q>{m.text}</q>}
                  </span>
                  <span className={`cd-chipx ${res.tone === 'ok' ? 'ok' : res.tone === 'gold' ? 'gold' : ''}`} style={res.tone === 'bad' ? { color: 'var(--tk-red)' } : undefined}>{res.label}</span>
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </section>
  );
};

export default SessionMessages;

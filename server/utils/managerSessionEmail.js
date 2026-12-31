// Emails of «جلسات مع المدير»: received (an answer within 3 days), new
// (the admin page), approved (the details and the QR code, inline — shown
// from the email at the entrance, no printing), rejected, cancelled, the
// reminders a day and an hour before (the manager's; the beneficiary's
// with the QR code — also sent by hand from the desk), and a message
// written on the desk. Reserved test domains are never sent to.
const sgMail = require('@sendgrid/mail');
const QRCode = require('qrcode');
const { canMail, esc, shell, button } = require('./onlineMeetingEmail');

const TOPIC_AR = {
  partnership: 'شراكة أو تعاون',
  project: 'دعم مشروع أو فكرة',
  proposal: 'مقترح أو مبادرة',
  inquiry: 'استفسار أو ملاحظة',
  other: 'موضوع آخر'
};
const fmtNo = (n) => (n == null ? 'MS-—' : `MS-${String(n).padStart(3, '0')}`);
const dayAr = (date) => new Date(`${date}T12:00:00+03:00`).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', {
  timeZone: 'Asia/Riyadh', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
});
const timeAr = (hhmm) => {
  const [h, m] = String(hhmm || '0:0').split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`;
};
const whenAr = (s) => `${dayAr(s.date)} — من ${timeAr(s.startTime)} إلى ${timeAr(s.endTime)}`;
const qrText = (s) => `#${s.cardCode}`;

const row = (k, v, last) => `<tr><td style="padding:10px 12px;${last ? '' : 'border-bottom:1px solid #eef0f4;'}color:#5f6c82;font-size:13px;width:32%;vertical-align:top">${esc(k)}</td><td style="padding:10px 12px;${last ? '' : 'border-bottom:1px solid #eef0f4;'}color:#0f1b2d">${v}</td></tr>`;
const table = (rows) => `<table style="width:100%;border-collapse:collapse;border:1px solid #eef0f4;border-radius:12px;margin:0 0 6px">${rows.filter(Boolean).map((r, i, a) => row(r[0], r[1], i === a.length - 1)).join('')}</table>`;
const box = (title, text, tone = '#2A4F7C') => (text ? `<div style="margin:14px 0 0;padding:12px 14px;border-radius:12px;background:#f6f8fc;border-inline-start:4px solid ${tone}"><b style="display:block;color:#0f1b2d;margin-bottom:4px">${esc(title)}</b><span style="color:#3f4d63;line-height:1.8">${esc(text).replace(/\n/g, '<br>')}</span></div>` : '');
const p = (html) => `<p style="color:#3f4d63;line-height:1.8;margin:0 0 14px">${html}</p>`;
const hello = (name) => `<h2 style="margin:0 0 10px;color:#0f1b2d;font-size:18px">مرحبًا ${esc(name || '')}</h2>`;
const facts = (s) => [
  ['رقم الطلب', `<b>${esc(fmtNo(s.sessionNumber))}</b>`],
  ['الموعد', `<b>${esc(whenAr(s))}</b>`],
  ['المدة', 'نصف ساعة — حضوري في فاب لاب الأحساء'],
  ['الموضوع', esc(TOPIC_AR[s.topic] || '')],
  ['عنوان الطلب', esc(s.subject || '')],
  s.attendees > 1 ? ['عدد الحضور', esc(String(s.attendees))] : null
];
const QR_CID = 'manager-session-qr';
const PLACE = 'فاب لاب الأحساء — مؤسسة عبدالمنعم الراشد الإنسانية';
const qrBlock = (s) => `<div style="margin:18px 0 6px;padding:18px 14px;border-radius:16px;border:1px solid #e2e8f0;background:#ffffff;text-align:center">
          <b style="display:block;color:#0f1b2d;font-size:15px;margin-bottom:10px">رمز الدخول لجلستك</b>
          <img src="cid:${QR_CID}" alt="${esc(qrText(s))}" width="200" height="200" style="display:block;margin:0 auto;width:200px;height:200px" />
          <div dir="ltr" style="margin-top:8px;font-family:monospace;font-size:15px;color:#0f1b2d;letter-spacing:1px">${esc(qrText(s))}</div>
          <p style="color:#3f4d63;line-height:1.8;margin:10px 0 0;font-size:13px"><b>لا حاجة لطباعة أي بطاقة</b> — أبرز هذا البريد ورمز QR من جوالك عند الدخول لتسجيل حضورك.</p>
        </div>`;
// The emails that carry the QR code (inline image).
const WITH_QR = new Set(['approved', 'guest_remind']);

// links: { statusLink, bookLink, adminLink, managerName, managerTitle }
const build = (kind, s, L = {}) => {
  const no = fmtNo(s.sessionNumber);
  const mgr = esc(L.managerName || 'مدير فاب لاب الأحساء');
  if (kind === 'received') {
    return {
      subject: `استلمنا طلب جلستك مع ${L.managerName || 'المدير'} — ${no}`,
      html: shell('طلب جلسة', `${hello(s.name)}
        ${p(`شكرًا لك، استلمنا طلبك لحجز جلسة حضورية مع <b>${mgr}</b>${L.managerTitle ? ` (${esc(L.managerTitle)})` : ''}.`)}
        ${table(facts(s))}
        <div style="margin:16px 0 0;padding:14px;border-radius:12px;background:#fff8eb;border:1px solid #f6e2b5;color:#7a5410;line-height:1.8">
          <b>سيتم الرد على طلبك خلال 3 أيام</b> على هذا البريد. الموعد محجوز لك حتى يصدر القرار، وعند الموافقة يصلك بريد بتفاصيل الجلسة ورمز QR لتسجيل حضورك.
        </div>
        ${button(L.statusLink, 'متابعة طلبك')}`)
    };
  }
  if (kind === 'approved') {
    return {
      subject: `تم قبول طلب جلستك مع ${L.managerName || 'المدير'} — ${no}`,
      html: shell('قبول الجلسة', `${hello(s.name)}
        ${p(`يسعدنا إبلاغك بقبول طلبك لجلسة حضورية مع <b>${mgr}</b>.`)}
        ${table([...facts(s), ['المكان', PLACE]])}
        ${box(`ملاحظة ${L.managerName || 'المدير'}`, s.note)}
        ${qrBlock(s)}
        ${p('<span style="display:block;margin-top:12px">يرجى <b>الحضور قبل الموعد بعشر دقائق</b>. إن تعذّر حضورك فأبلغنا بالرد على هذا البريد.</span>')}
        ${button(L.statusLink, 'صفحة طلبك ورمز الدخول')}`)
    };
  }
  if (kind === 'rejected' || kind === 'cancelled') {
    const rejected = kind === 'rejected';
    return {
      subject: rejected ? `بخصوص طلب جلستك مع ${L.managerName || 'المدير'} — ${no}` : `إلغاء الجلسة مع ${L.managerName || 'المدير'} — ${no}`,
      html: shell(rejected ? 'طلب جلسة' : 'إلغاء الجلسة', `${hello(s.name)}
        ${p(rejected
          ? `نعتذر، لم يُقبل طلبك (${esc(no)}) لجلسة مع <b>${mgr}</b> في ${esc(whenAr(s))}.`
          : `نعتذر، أُلغيت جلستك (${esc(no)}) مع <b>${mgr}</b> المحددة في ${esc(whenAr(s))}.`)}
        ${box('السبب', s.reason, '#EE2329')}
        ${L.bookLink ? `${p('<span style="display:block;margin-top:14px">يمكنك طلب موعد آخر متاح من الرابط نفسه.</span>')}${button(L.bookLink, 'طلب موعد آخر')}` : ''}`)
    };
  }
  if (kind === 'new') {
    return {
      subject: `طلب جلسة مع المدير — ${no} — ${s.name}`,
      html: shell('طلب جلسة مع المدير', `${hello('فريق الإدارة')}
        ${p(`وصل طلب جلسة حضورية مع <b>${mgr}</b>. راجعه مع جدول المدير ووافق عليه مبدئيًا أو ارفضه — والرد للمستفيد خلال 3 أيام.`)}
        ${table([
          ['المستفيد', `<b>${esc(s.name)}</b>${s.entity ? ` — ${esc(s.entity)}` : ''}`],
          ...facts(s).slice(1)
        ])}
        ${box('تفاصيل الطلب', s.details)}
        ${button(L.adminLink, 'فتح «جلسات مع المدير»')}`)
    };
  }
  // The beneficiary's reminder — automatic (a day / an hour before) or sent
  // by hand from the desk. L.hour: an hour before; L.dayWord: «غدًا»,
  // «اليوم» or «يوم …».
  if (kind === 'guest_remind') {
    const when = L.dayWord || 'غدًا';
    return {
      subject: L.hour ? `بعد ساعة: جلستك مع ${L.managerName || 'المدير'} — ${timeAr(s.startTime)}` : `تذكير بموعد جلستك مع ${L.managerName || 'المدير'} ${when} — ${timeAr(s.startTime)}`,
      html: shell('تذكير بموعد الجلسة', `${hello(s.name)}
        ${p(L.hour
          ? `نذكّرك بأن جلستك الحضورية مع <b>${mgr}</b> <b>تبدأ بعد ساعة تقريبًا</b> — الساعة ${esc(timeAr(s.startTime))}.`
          : `نذكّرك بموعد جلستك الحضورية مع <b>${mgr}</b> <b>${esc(when)}</b> الساعة ${esc(timeAr(s.startTime))}.`)}
        ${table([...facts(s), ['المكان', PLACE]])}
        ${qrBlock(s)}
        ${p('<span style="display:block;margin-top:12px">يرجى <b>الحضور قبل الموعد بعشر دقائق</b>. إن تعذّر حضورك فأبلغنا بالرد على هذا البريد.</span>')}
        ${button(L.statusLink, 'صفحة طلبك ورمز الدخول')}`)
    };
  }
  // A message written on the desk (the admin page or the manager).
  if (kind === 'custom') {
    return {
      subject: `بخصوص طلب جلستك مع ${L.managerName || 'المدير'} — ${no}`,
      html: shell('رسالة بخصوص جلستك', `${hello(s.name)}
        <div style="color:#0f1b2d;line-height:1.9;margin:0 0 16px;white-space:normal">${esc(L.text || '').replace(/\n/g, '<br>')}</div>
        ${table([['رقم الطلب', `<b>${esc(no)}</b>`], ['الموعد', esc(whenAr(s))], ['عنوان الطلب', esc(s.subject || '')]])}
        ${p('<span style="display:block;margin-top:12px">للرد، أجب على هذا البريد.</span>')}
        ${button(L.statusLink, 'صفحة طلبك')}`)
    };
  }
  // remind_day | remind_hour → the manager
  const hour = kind === 'remind_hour';
  return {
    subject: hour ? `بعد ساعة: جلسة مع ${s.name} — ${timeAr(s.startTime)}` : `تذكير: جلسة ${L.dayWord || 'غدًا'} مع ${s.name} — ${timeAr(s.startTime)}`,
    html: shell('تذكير بجلسة', `${hello(L.managerName || 'المدير')}
      ${p(hour ? `تبدأ جلستك مع <b>${esc(s.name)}</b> <b>بعد ساعة تقريبًا</b>.` : `لديك جلسة حضورية <b>${esc(L.dayWord || 'غدًا')}</b> مع <b>${esc(s.name)}</b>.`)}
      ${table([
        ['الموعد', `<b>${esc(whenAr(s))}</b>`],
        ['المستفيد', `${esc(s.name)}${s.entity ? ` — ${esc(s.entity)}` : ''}${s.jobTitle ? ` (${esc(s.jobTitle)})` : ''}`],
        ['الموضوع', esc(TOPIC_AR[s.topic] || '')],
        ['عنوان الطلب', esc(s.subject || '')],
        s.attendees > 1 ? ['عدد الحضور', esc(String(s.attendees))] : null,
        ['رقم الطلب', esc(no)]
      ])}
      ${box('تفاصيل الطلب', s.details)}
      ${button(L.adminLink, 'جدول الجلسات')}`)
  };
};

// → 'sent' | 'skipped' (no usable address) — throws when sending fails.
async function sendManagerSessionEmail(kind, s, links = {}, to = s.email) {
  const list = (Array.isArray(to) ? to : String(to || '').split(/[,;\s]+/)).map(x => String(x).trim()).filter(canMail);
  if (!list.length || !process.env.SENDGRID_API_KEY || !process.env.SENDGRID_FROM_EMAIL) return 'skipped';
  sgMail.setApiKey(process.env.SENDGRID_API_KEY);
  const { subject, html } = build(kind, s, links);
  const msg = { to: [...new Set(list)], from: { email: process.env.SENDGRID_FROM_EMAIL, name: process.env.SENDGRID_FROM_NAME }, subject, html };
  if (WITH_QR.has(kind) && s.cardCode) {
    const png = await QRCode.toBuffer(qrText(s), { errorCorrectionLevel: 'M', margin: 1, width: 400, type: 'png', color: { dark: '#0f172a', light: '#ffffff' } });
    msg.attachments = [{ content: png.toString('base64'), filename: 'qr.png', type: 'image/png', disposition: 'inline', content_id: QR_CID }];
  }
  await sgMail.send(msg);
  return 'sent';
}

module.exports = { sendManagerSessionEmail, buildManagerSessionEmail: build, TOPIC_AR, fmtNo, whenAr, dayAr, timeAr };

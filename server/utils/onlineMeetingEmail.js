// Emails of an online meeting (الاجتماعات الأونلاين): the invitation with
// the person's own meeting page link, the rating request after it, and the
// cancellation. Addresses on reserved test domains (RFC 2606: .test,
// .invalid, .example, .localhost, example.com/net/org) are never sent to.
const sgMail = require('@sendgrid/mail');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
sgMail.setApiKey(process.env.SENDGRID_API_KEY);

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RESERVED = /\.(test|invalid|example|localhost)$|(^|\.)example\.(com|net|org)$/i;
const canMail = (to) => EMAIL_RE.test(String(to || '').trim()) && !RESERVED.test(String(to).trim().split('@')[1] || '');

const whenAr = (d) => new Date(d).toLocaleString('ar-SA-u-ca-gregory-nu-latn', {
  timeZone: 'Asia/Riyadh', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit'
});
// Arabic counted noun: 1 ساعة، 2 ساعتان، 3–10 ساعات، 11+ ساعة.
const arCount = (n, [one, two, few, many]) => (n === 1 ? one : n === 2 ? two : n % 100 >= 3 && n % 100 <= 10 ? `${n} ${few}` : `${n} ${many}`);
const durAr = (m) => {
  const h = Math.floor(m / 60); const r = m % 60;
  const MIN = ['دقيقة', 'دقيقتان', 'دقائق', 'دقيقة'];
  return [h ? arCount(h, ['ساعة', 'ساعتان', 'ساعات', 'ساعة']) : '', r ? arCount(r, MIN) : ''].filter(Boolean).join(' و') || arCount(m, MIN);
};

const shell = (title, inner) => `
  <div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;max-width:620px;margin:0 auto;background:#f3f5fa;padding:18px">
    <div style="background:linear-gradient(135deg,#1f3d63,#2A4F7C);padding:22px;border-radius:16px 16px 0 0;text-align:center">
      <h1 style="color:#fff;margin:0;font-size:20px">فاب لاب الأحساء</h1>
      <p style="color:rgba(255,255,255,.85);margin:6px 0 0;font-size:13px">${esc(title)}</p>
    </div>
    <div style="background:#fff;padding:24px;border-radius:0 0 16px 16px">${inner}
      <p style="color:#8f9cb3;font-size:12px;margin:18px 0 0">هذه رسالة تلقائية، يُرجى عدم الرد عليها.</p>
    </div>
  </div>`;
const button = (href, text) => `<p style="text-align:center;margin:22px 0"><a href="${esc(href)}" style="display:inline-block;background:#EE2329;color:#fff;text-decoration:none;padding:13px 28px;border-radius:12px;font-weight:700;font-size:15px">${esc(text)}</a></p>`;
const facts = (m) => `
  <table style="width:100%;border-collapse:collapse;border:1px solid #eef0f4;border-radius:12px;margin:0 0 6px">
    <tr><td style="padding:10px 12px;border-bottom:1px solid #eef0f4;color:#5f6c82;font-size:13px;width:34%">الاجتماع</td><td style="padding:10px 12px;border-bottom:1px solid #eef0f4;color:#0f1b2d;font-weight:700">${esc(m.title)}</td></tr>
    <tr><td style="padding:10px 12px;border-bottom:1px solid #eef0f4;color:#5f6c82;font-size:13px">المسؤول</td><td style="padding:10px 12px;border-bottom:1px solid #eef0f4;color:#0f1b2d">${esc(m.hostName)}</td></tr>
    <tr><td style="padding:10px 12px;border-bottom:1px solid #eef0f4;color:#5f6c82;font-size:13px">الموعد</td><td style="padding:10px 12px;border-bottom:1px solid #eef0f4;color:#0f1b2d">${esc(whenAr(m.startsAt))}</td></tr>
    <tr><td style="padding:10px 12px;color:#5f6c82;font-size:13px">المدة</td><td style="padding:10px 12px;color:#0f1b2d">${esc(durAr(m.durationMin))}</td></tr>
  </table>`;

const build = (kind, { name, meeting: m, link }) => {
  const hello = `<h2 style="margin:0 0 10px;color:#0f1b2d;font-size:18px">مرحبًا ${esc(name || '')}</h2>`;
  if (kind === 'invite') {
    return {
      subject: `دعوة لاجتماع أونلاين — ${m.title}`,
      html: shell('اجتماع أونلاين', `${hello}
        <p style="color:#3f4d63;line-height:1.8;margin:0 0 14px">يسعدنا دعوتك إلى اجتماع أونلاين مع فاب لاب الأحساء.</p>
        ${facts(m)}
        ${m.description ? `<p style="color:#3f4d63;line-height:1.8;margin:12px 0 0">${esc(m.description).replace(/\n/g, '<br>')}</p>` : ''}
        ${button(link, 'صفحة الاجتماع والانضمام')}
        <p style="color:#5f6c82;font-size:13px;line-height:1.8;margin:0">الرابط خاص بك. افتحه قبل الموعد بدقائق واضغط «انضم إلى الاجتماع» — يعمل من المتصفح أو تطبيق Jitsi Meet دون حساب. قد تنتظر قليلًا حتى يسمح لك المسؤول بالدخول.</p>`)
    };
  }
  // 15 minutes before: the guest (their personal page) and the host (the room).
  if (kind === 'remind' || kind === 'remind_host') {
    const mins = Math.max(1, Math.round((new Date(m.startsAt).getTime() - Date.now()) / 60000));
    const inAr = mins >= 14 && mins <= 16 ? 'بعد ربع ساعة' : `بعد ${arCount(mins, ['دقيقة', 'دقيقتين', 'دقائق', 'دقيقة'])}`;
    if (kind === 'remind') {
      return {
        subject: `تذكير: اجتماعك يبدأ ${inAr} — ${m.title}`,
        html: shell('تذكير بموعد الاجتماع', `${hello}
          <p style="color:#3f4d63;line-height:1.8;margin:0 0 14px">نذكّرك بأن اجتماعك الأونلاين مع فاب لاب الأحساء يبدأ <b>${esc(inAr)}</b>. رابط الاجتماع متاح الآن.</p>
          ${facts(m)}
          ${button(link, 'الدخول إلى الاجتماع')}
          <p style="color:#5f6c82;font-size:13px;line-height:1.8;margin:0">افتح الرابط واضغط «انضم إلى الاجتماع» — يعمل من المتصفح أو تطبيق Jitsi Meet دون حساب. قد تنتظر قليلًا حتى يسمح لك المسؤول بالدخول.</p>`)
      };
    }
    const who = Array.isArray(m.guestNames) && m.guestNames.length ? m.guestNames.join('، ') : '';
    return {
      subject: `تذكير: الاجتماع يبدأ ${inAr} — ${m.title}`,
      html: shell('تذكير بموعد الاجتماع', `${hello}
        <p style="color:#3f4d63;line-height:1.8;margin:0 0 14px">يبدأ الاجتماع الأونلاين الذي تديره <b>${esc(inAr)}</b>، ورابط الاجتماع متاح الآن.${who ? ` المدعوون: ${esc(who)}.` : ''}</p>
        ${facts(m)}
        ${button(link, 'ابدأ الاجتماع')}
        <p style="color:#5f6c82;font-size:13px;line-height:1.8;margin:0">تجده أيضًا في لوحتك ← «الاجتماعات الأونلاين». أُرسل تذكير مماثل للمدعوين برابطهم الخاص.</p>`)
    };
  }
  if (kind === 'rate') {
    return {
      subject: `قيّم الاجتماع — ${m.title}`,
      html: shell('تقييم الاجتماع', `${hello}
        <p style="color:#3f4d63;line-height:1.8;margin:0 0 14px">شكرًا لحضورك «${esc(m.title)}». رأيك يهمنا: كيف كان الاجتماع مع ${esc(m.hostName)}؟ التقييم يستغرق أقل من دقيقة.</p>
        ${button(link, 'قيّم الاجتماع')}`)
    };
  }
  return {
    subject: `إلغاء الاجتماع — ${m.title}`,
    html: shell('إلغاء اجتماع', `${hello}
      <p style="color:#3f4d63;line-height:1.8;margin:0 0 14px">نعتذر، أُلغي الاجتماع الأونلاين التالي:</p>
      ${facts(m)}
      <p style="color:#3f4d63;line-height:1.8;margin:12px 0 0">سنتواصل معك لتحديد موعد آخر إن لزم.</p>`)
  };
};

// → 'sent' | 'skipped' (no usable address) — throws when sending fails.
async function sendMeetingEmail(kind, { to, name, meeting, link }) {
  if (!canMail(to)) return 'skipped';
  const { subject, html } = build(kind, { name, meeting, link });
  await sgMail.send({ to: String(to).trim(), from: { email: process.env.SENDGRID_FROM_EMAIL, name: process.env.SENDGRID_FROM_NAME }, subject, html });
  return 'sent';
}

module.exports = { sendMeetingEmail, canMail, whenAr, durAr, arCount, esc, shell, button };

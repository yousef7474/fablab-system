// Emails of a consultation with the consultation engineer (براءات الاختراع
// وأصالة الفكرة): received (review within 3 working days), accepted (the
// meeting link when remote, the consultation card when in person, the
// engineer's note), rejected (reason + book again), cancelled, and the
// engineer's "new request". Reserved test domains are never sent to.
const sgMail = require('@sendgrid/mail');
const { canMail, esc, shell, button, arCount } = require('./onlineMeetingEmail');

const TOPIC_AR = {
  patent_holder: 'لديّ براءة اختراع (مسجلة أو قيد الفحص)',
  patent_apply: 'أرغب في التقديم على براءة اختراع',
  originality: 'مناقشة أصالة الفكرة والابتكار'
};
const MODE_AR = { remote: 'عن بعد (اجتماع أونلاين)', onsite: 'حضوري في فاب لاب الأحساء' };
const fmtNo = (n) => (n == null ? 'CS-—' : `CS-${String(n).padStart(3, '0')}`);
const dayAr = (date) => new Date(`${date}T12:00:00+03:00`).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', {
  timeZone: 'Asia/Riyadh', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
});
const timeAr = (hhmm) => {
  const [h, m] = String(hhmm || '0:0').split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`;
};
const durAr = (min) => {
  const h = Math.floor(min / 60); const r = min % 60;
  const MIN = ['دقيقة', 'دقيقتان', 'دقائق', 'دقيقة'];
  return [h ? arCount(h, ['ساعة', 'ساعتان', 'ساعات', 'ساعة']) : '', r ? arCount(r, MIN) : ''].filter(Boolean).join(' و') || arCount(min, MIN);
};
const whenAr = (c) => `${dayAr(c.date)} — من ${timeAr(c.startTime)} إلى ${timeAr(c.endTime)}`;

const row = (k, v, last) => `<tr><td style="padding:10px 12px;${last ? '' : 'border-bottom:1px solid #eef0f4;'}color:#5f6c82;font-size:13px;width:32%;vertical-align:top">${esc(k)}</td><td style="padding:10px 12px;${last ? '' : 'border-bottom:1px solid #eef0f4;'}color:#0f1b2d">${v}</td></tr>`;
const table = (rows) => `<table style="width:100%;border-collapse:collapse;border:1px solid #eef0f4;border-radius:12px;margin:0 0 6px">${rows.map((r, i) => row(r[0], r[1], i === rows.length - 1)).join('')}</table>`;
const box = (title, text, tone = '#2A4F7C') => (text ? `<div style="margin:14px 0 0;padding:12px 14px;border-radius:12px;background:#f6f8fc;border-inline-start:4px solid ${tone}"><b style="display:block;color:#0f1b2d;margin-bottom:4px">${esc(title)}</b><span style="color:#3f4d63;line-height:1.8">${esc(text).replace(/\n/g, '<br>')}</span></div>` : '');
const p = (html) => `<p style="color:#3f4d63;line-height:1.8;margin:0 0 14px">${html}</p>`;
const hello = (name) => `<h2 style="margin:0 0 10px;color:#0f1b2d;font-size:18px">مرحبًا ${esc(name || '')}</h2>`;

const build = (kind, c, { statusLink, meetLink, bookLink, deskLink, modeChanged } = {}) => {
  const no = fmtNo(c.consultationNumber);
  const who = esc(c.consultantName);
  if (kind === 'received') {
    return {
      subject: `استلمنا طلب استشارتك — ${no}`,
      html: shell('طلب استشارة', `${hello(c.name)}
        ${p(`شكرًا لك، استلمنا طلب استشارتك مع <b>${who}</b> في براءات الاختراع وأصالة الأفكار.`)}
        ${table([
          ['رقم الطلب', `<b>${esc(no)}</b>`],
          ['الموعد المطلوب', esc(whenAr(c))],
          ['نوع الاستشارة', esc(MODE_AR[c.requestedMode])],
          ['الموضوع', esc(TOPIC_AR[c.topic] || '')],
          ['الفكرة', esc(c.ideaTitle)]
        ])}
        <div style="margin:16px 0 0;padding:14px;border-radius:12px;background:#fff8eb;border:1px solid #f6e2b5;color:#7a5410;line-height:1.8">
          <b>سيُراجع طلبك خلال 3 أيام عمل</b>، ويصلك الرد بالقبول أو الرفض على هذا البريد.
          عند القبول يصلك رابط الاجتماع إن كانت الاستشارة عن بعد، أو بطاقة الاستشارة إن كانت حضورية.
        </div>
        ${button(statusLink, 'متابعة طلبك')}`)
    };
  }
  if (kind === 'accepted') {
    const remote = c.mode === 'remote';
    return {
      subject: `تم قبول طلب استشارتك — ${no}`,
      html: shell('قبول الاستشارة', `${hello(c.name)}
        ${p(`يسعدنا إبلاغك بقبول طلب استشارتك مع <b>${who}</b>.`)}
        ${table([
          ['رقم الطلب', `<b>${esc(no)}</b>`],
          ['الموعد', `<b>${esc(whenAr(c))}</b>`],
          ['المدة', esc(durAr(c.durationMin))],
          ['نوع الاستشارة', `<b>${esc(MODE_AR[c.mode])}</b>`]
        ])}
        ${modeChanged ? box('تغيير نوع الاستشارة', `غيّر المهندس نوع الاستشارة من «${MODE_AR[c.requestedMode]}» إلى «${MODE_AR[c.mode]}».`, '#b45309') : ''}
        ${box(`ملاحظة ${c.consultantName}`, c.note)}
        ${remote
          ? `${button(meetLink, 'رابط الاجتماع')}
             <p style="color:#5f6c82;font-size:13px;line-height:1.8;margin:0">الرابط خاص بك: افتحه قبل الموعد بدقائق واضغط «انضم إلى الاجتماع». يعمل من المتصفح أو تطبيق Jitsi Meet دون حساب، وقد تنتظر لحظات حتى يسمح لك المهندس بالدخول.</p>`
          : `${p('<b>يرجى الحضور في الموعد</b> إلى فاب لاب الأحساء، وإحضار <b>بطاقة الاستشارة</b> على الجوال أو مطبوعة لمسحها عند الدخول.')}
             ${button(statusLink, 'بطاقة الاستشارة')}`}`)
    };
  }
  if (kind === 'rejected' || kind === 'cancelled') {
    const rejected = kind === 'rejected';
    return {
      subject: rejected ? `بخصوص طلب استشارتك — ${no}` : `إلغاء الاستشارة — ${no}`,
      html: shell(rejected ? 'طلب استشارة' : 'إلغاء الاستشارة', `${hello(c.name)}
        ${p(rejected
          ? `نعتذر، لم يُقبل طلب استشارتك (${esc(no)}) مع <b>${who}</b> في الموعد المطلوب.`
          : `نعتذر، أُلغيت استشارتك (${esc(no)}) مع <b>${who}</b> المحددة في ${esc(whenAr(c))}.`)}
        ${box('السبب', c.reason, '#EE2329')}
        ${p('<span style="display:block;margin-top:14px">يمكنك تسجيل طلب جديد في موعد آخر متاح.</span>')}
        ${button(bookLink, 'تسجيل طلب جديد')}`)
    };
  }
  // new request → the engineer
  return {
    subject: `طلب استشارة جديد — ${no} — ${c.name}`,
    html: shell('طلب استشارة جديد', `${hello(c.consultantName)}
      ${p('وصلك طلب استشارة جديد، وينتظر قبولك أو رفضه خلال 3 أيام عمل.')}
      ${table([
        ['المستفيد', `<b>${esc(c.name)}</b>`],
        ['الموعد المطلوب', esc(whenAr(c))],
        ['نوع الاستشارة', esc(MODE_AR[c.requestedMode])],
        ['الموضوع', esc(TOPIC_AR[c.topic] || '')],
        ['الفكرة', esc(c.ideaTitle)]
      ])}
      ${box('وصف الفكرة', c.ideaSummary)}
      ${button(deskLink, 'فتح طلبات الاستشارات')}`)
  };
};

// → 'sent' | 'skipped' (no usable address) — throws when sending fails.
async function sendConsultationEmail(kind, c, links = {}, to = c.email) {
  if (!canMail(to)) return 'skipped';
  const { subject, html } = build(kind, c, links);
  await sgMail.send({ to: String(to).trim(), from: { email: process.env.SENDGRID_FROM_EMAIL, name: process.env.SENDGRID_FROM_NAME }, subject, html });
  return 'sent';
}

module.exports = { sendConsultationEmail, buildConsultationEmail: build, TOPIC_AR, MODE_AR, fmtNo, whenAr, dayAr, timeAr };

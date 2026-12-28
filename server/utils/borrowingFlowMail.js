// E-mails of the borrowing review chain: the section's employees, the
// manager, the admin inbox and the beneficiary are told at every step
// (new request, forwarded to another section, preliminary approval, final
// approval, hand-over, return, rejection).
const sgMail = require('@sendgrid/mail');
const { canMail } = require('./onlineMeetingEmail');

const OPS_INBOX = 'fablabspec@fablabsahsa.com';
const siteUrl = () => String(process.env.CLIENT_URL || 'https://fablabsahsa.com').replace(/\/+$/, '');

const esc = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const SECTION_AR = {
  'Electronics and Programming': 'الإلكترونيات والبرمجة',
  'CNC Laser': 'الليزر CNC',
  'CNC Wood': 'الخشب CNC',
  'CNC Metal': 'المعادن CNC',
  '3D': 'الطباعة ثلاثية الأبعاد',
  'Robotic and AI': 'الروبوتات والذكاء الاصطناعي',
  "Kid's Club": 'نادي الأطفال',
  'Vinyl Cutting': 'قص الفينيل',
  'UV Printing and Sticker Making': 'طباعة UV والملصقات'
};
const sectionAr = (s) => SECTION_AR[s] || s || '—';

const fmtDay = (d) => {
  if (!d) return '—';
  const x = new Date(String(d).length <= 10 ? `${d}T12:00:00` : d);
  if (Number.isNaN(x.getTime())) return String(d);
  return new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(x);
};

const userName = (u) => (u ? (u.firstName && u.lastName ? `${u.firstName} ${u.lastName}` : (u.name || '')).trim() : '') || 'المستفيد';

const itemsHtml = (b) => {
  const items = Array.isArray(b.items) && b.items.length ? b.items : null;
  if (!items) return `<div style="white-space:pre-wrap">${esc(b.componentDescription || '—')}</div>`;
  return `<ol style="margin:0;padding-inline-start:20px">${items.map(i => `<li><b>${esc(i.name)}</b>${Number(i.quantity) > 1 ? ` × ${esc(i.quantity)}` : ''}${i.notes ? ` <span style="color:#64748b">— ${esc(i.notes)}</span>` : ''}</li>`).join('')}</ol>`;
};

const facts = (b, u, extra = []) => {
  const rows = [
    ['رقم الطلب', `<b style="font-family:monospace;color:#0f766e">${esc(b.borrowingId)}</b>`],
    ['المستعير', esc(userName(u))],
    ...(u?.phoneNumber ? [['الجوال', `<span dir="ltr">${esc(u.phoneNumber)}</span>`]] : []),
    ['القسم', esc(sectionAr(b.section))],
    ['مدة الاستعارة', `${esc(fmtDay(b.borrowDate))} ← ${esc(fmtDay(b.expectedReturnDate))}`],
    ['الغرض', `<span style="white-space:pre-wrap">${esc(b.purpose || '—')}</span>`],
    ['القطع المطلوبة', itemsHtml(b)],
    ...extra
  ];
  return `<table style="width:100%;border-collapse:collapse;font-size:13.5px;margin:12px 0">${rows.map(([k, v]) => `<tr><td style="padding:7px 10px;background:#f0fdfa;color:#115e59;font-weight:600;width:130px;vertical-align:top;border:1px solid #ccfbf1">${k}</td><td style="padding:7px 10px;border:1px solid #e2e8f0;vertical-align:top">${v}</td></tr>`).join('')}</table>`;
};

const quote = (label, text, color = '#0f766e') => (text
  ? `<div style="margin:12px 0;padding:10px 14px;border-inline-start:4px solid ${color};background:#f8fafc;border-radius:8px"><b style="color:${color}">${esc(label)}</b><div style="white-space:pre-wrap;margin-top:4px">${esc(text)}</div></div>`
  : '');
const button = (href, text) => `<p style="margin:18px 0 4px"><a href="${esc(href)}" style="display:inline-block;background:#0f766e;color:#fff;text-decoration:none;padding:11px 22px;border-radius:10px;font-weight:700">${esc(text)}</a></p>`;

const shell = (title, accent, body) => `<div dir="rtl" style="font-family:'Segoe UI',Tahoma,Arial,sans-serif;background:#f4f6fb;padding:24px;color:#0f172a">
  <div style="max-width:640px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 6px 24px rgba(15,23,42,.10)">
    <div style="background:linear-gradient(135deg,${accent},#0f172a);color:#fff;padding:20px 24px">
      <div style="font-size:12px;opacity:.85">FABLAB الأحساء · استعارة المكونات</div>
      <div style="font-size:19px;font-weight:800;margin-top:4px">${esc(title)}</div>
    </div>
    <div style="padding:20px 24px;font-size:14px;line-height:1.85">${body}
      <p style="margin:18px 0 0;color:#64748b;font-size:12.5px">فريق فاب لاب الأحساء</p>
    </div>
  </div></div>`;

const send = async (to, subject, html) => {
  const list = [...new Set((Array.isArray(to) ? to : [to]).map(x => String(x || '').trim().toLowerCase()).filter(canMail))];
  if (!list.length || !process.env.SENDGRID_API_KEY || !process.env.SENDGRID_FROM_EMAIL) return 'skipped';
  try {
    sgMail.setApiKey(process.env.SENDGRID_API_KEY);
    // isMultiple: one message per recipient (they don't see each other).
    await sgMail.send({
      to: list,
      isMultiple: list.length > 1,
      from: { email: process.env.SENDGRID_FROM_EMAIL, name: process.env.SENDGRID_FROM_NAME || 'FABLAB Al-Ahsa' },
      subject,
      html
    });
    return 'sent';
  } catch (err) {
    console.error('borrowing flow email failed:', err?.response?.body?.errors?.[0]?.message || err.message);
    return 'failed';
  }
};

const empLink = () => `${siteUrl()}/employee/dashboard`;
const mgrLink = () => `${siteUrl()}/manager/dashboard?tab=approvals`;
const adminLink = () => `${siteUrl()}/admin/dashboard?tab=borrowing`;

// ── To the staff ─────────────────────────────────────────────────

/** A new request (or one forwarded from another section) → the section's employees. */
const toSection = (emails, b, u, { forwardedFrom = null, by = null, note = null } = {}) => send(emails,
  forwardedFrom ? `↪ حُوّل إليك طلب استعارة ${b.borrowingId} من قسم ${sectionAr(forwardedFrom)}` : `📥 طلب استعارة جديد في قسمك — ${b.borrowingId}`,
  shell(forwardedFrom ? 'طلب استعارة محوَّل إلى قسمك' : 'طلب استعارة جديد في قسمك', '#0f766e', `
    <p>${forwardedFrom
      ? `حوّل <b>${esc(by || 'مسؤول القسم')}</b> طلب الاستعارة التالي من قسم <b>${esc(sectionAr(forwardedFrom))}</b> إلى قسم <b>${esc(sectionAr(b.section))}</b> لأن القطع المطلوبة لديكم.`
      : `وصل طلب استعارة جديد إلى قسم <b>${esc(sectionAr(b.section))}</b>.`}</p>
    ${facts(b, u)}
    ${quote('ملاحظة التحويل', note)}
    <p>راجع الطلب من «طلبات الاستعارة» في لوحة الموظف: <b>وافق مبدئيًا</b> ليصل للمدير للاعتماد النهائي، أو <b>حوّله</b> لقسم آخر إن لم تكن القطع لديكم، أو <b>ارفضه</b> مع ذكر السبب.</p>
    ${button(empLink(), 'افتح طلبات الاستعارة')}`));

/** Preliminary approval → the manager. */
const toManager = (emails, b, u, { by, note }) => send(emails,
  `✅ طلب استعارة بانتظار اعتمادك النهائي — ${b.borrowingId}`,
  shell('طلب استعارة بانتظار الاعتماد النهائي', '#7c3aed', `
    <p>وافق <b>${esc(by)}</b> (مسؤول قسم ${esc(sectionAr(b.section))}) مبدئيًا على طلب الاستعارة التالي، وهو بانتظار اعتمادك النهائي.</p>
    ${facts(b, u)}
    ${quote('ملاحظة مسؤول القسم', note, '#7c3aed')}
    <p>بعد اعتمادك يُحال للإدارة لتسليم القطع وطباعة نموذج الاستعارة وتوقيعه.</p>
    ${button(mgrLink(), 'افتح الاعتمادات والطلبات ← الاستعارات')}`));

/** Final approval → the admin inbox (hand over, print, sign). */
const toAdmin = (b, u, { by, note }) => send([OPS_INBOX],
  `📦 استعارة معتمدة جاهزة للتسليم — ${b.borrowingId} (${userName(u)})`,
  shell('استعارة معتمدة — جهّز التسليم', '#b45309', `
    <p>اعتمد <b>${esc(by)}</b> طلب الاستعارة التالي نهائيًا. عند حضور المستفيد: اطبع نموذج الاستعارة من «إدارة الاستعارات» في لوحة الإدارة، ووقّعه معه، ثم سجّل التسليم.</p>
    ${facts(b, u, b.sectionDecidedBy ? [['موافقة القسم', esc(b.sectionDecidedBy)]] : [])}
    ${quote('ملاحظة المدير', note, '#b45309')}
    ${button(adminLink(), 'افتح إدارة الاستعارات')}`));

/** A step the section's employees should know of (final decision, hand-over, return). */
const STEP_AR = {
  manager_approved: ['اعتمد المدير طلب استعارة من قسمك', 'اعتمد <b>{by}</b> نهائيًا طلب الاستعارة الذي وافقت عليه، وأُحيل للإدارة لتسليم القطع.'],
  manager_rejected: ['رفض المدير طلب استعارة من قسمك', 'رفض <b>{by}</b> طلب الاستعارة الذي وافقت عليه.'],
  handed_over: ['سُلّمت قطع استعارة من قسمك', 'سلّمت الإدارة (<b>{by}</b>) القطع للمستعير ووُقّع نموذج الاستعارة.'],
  returned: ['أُرجعت قطع استعارة من قسمك', 'وثّقت الإدارة (<b>{by}</b>) إرجاع القطع كاملة وأُغلق الطلب.'],
  cancelled: ['أُلغي طلب استعارة من قسمك', 'ألغت الإدارة (<b>{by}</b>) طلب الاستعارة قبل التسليم.']
};
const stepToSection = (emails, b, u, type, { by, note }) => {
  const [title, line] = STEP_AR[type] || [];
  if (!title) return Promise.resolve('skipped');
  return send(emails, `${title} — ${b.borrowingId}`, shell(title, type.endsWith('rejected') || type === 'cancelled' ? '#b91c1c' : '#0f766e', `
    <p>${line.replace('{by}', esc(by || 'الإدارة'))}</p>
    ${facts(b, u)}
    ${quote(type === 'manager_rejected' || type === 'cancelled' ? 'السبب' : 'ملاحظة', note, type.endsWith('rejected') || type === 'cancelled' ? '#b91c1c' : '#0f766e')}
    ${button(empLink(), 'افتح طلبات الاستعارة')}`));
};

// ── To the beneficiary ───────────────────────────────────────────

const toBeneficiary = (u, b, kind, { note = null } = {}) => {
  const name = esc(userName(u));
  const K = {
    received: ['📥 استلمنا طلب الاستعارة', '#0f766e',
      `<p>مرحباً ${name}، استلمنا طلب استعارة المكونات. يراجعه مسؤول قسم <b>${esc(sectionAr(b.section))}</b> ثم يعتمده مدير فاب لاب، وتصلك النتيجة على بريدك.</p>`],
    forwarded: ['↪ حُوّل طلب الاستعارة إلى قسم آخر', '#0f766e',
      `<p>مرحباً ${name}، القطع التي طلبتها متوفرة في قسم <b>${esc(sectionAr(b.section))}</b>، فحُوّل طلبك إليه ليراجعه مسؤوله. لا تحتاج لفعل شيء.</p>`],
    approved: ['✅ اعتُمد طلب الاستعارة', '#15803d',
      `<p>مرحباً ${name}، اعتُمد طلب الاستعارة نهائيًا. احضر إلى فاب لاب الأحساء لاستلام القطع وتوقيع نموذج الاستعارة — أحضر هويتك معك.</p>`],
    rejected: ['تعذّر قبول طلب الاستعارة', '#b91c1c',
      `<p>مرحباً ${name}، نعتذر، تعذّر قبول طلب الاستعارة.</p>`],
    handed_over: ['📦 سُلّمت لك القطع المستعارة', '#0f766e',
      `<p>مرحباً ${name}، سُلّمت لك القطع التالية ووُقّع نموذج الاستعارة. نرجو المحافظة عليها وإرجاعها بحالتها <b>قبل ${esc(fmtDay(b.expectedReturnDate))}</b>.</p>`],
    returned: ['✓ تأكيد إرجاع القطع المستعارة', '#15803d',
      `<p>مرحباً ${name}، استلمنا القطع المستعارة كاملة وأُغلق طلب الاستعارة. هذه الرسالة إثبات للإرجاع — شكرًا لالتزامك.</p>`]
  }[kind];
  if (!K || !u?.email) return Promise.resolve('skipped');
  const [title, accent, intro] = K;
  return send([u.email], `${title} — ${b.borrowingId}`, shell(title, accent, `
    ${intro}
    ${facts(b, u)}
    ${quote(kind === 'rejected' ? 'السبب' : 'ملاحظة', note, kind === 'rejected' ? '#b91c1c' : accent)}`));
};

module.exports = { toSection, toManager, toAdmin, stepToSection, toBeneficiary, sectionAr, SECTION_AR, OPS_INBOX };

// «الشكاوى والاستفسارات والاقتراحات» (models/BeneficiaryFeedback.js).
//
//   POST /api/feedback               public, from /register: a numbered
//                                     request (FB-001); the beneficiary
//                                     gets an acknowledgement email and
//                                     the FabLab inbox a copy.
//   GET  /api/feedback/admin         the list + counts (admin).
//   PUT  /api/feedback/admin/:id     status / internal note / reply — a
//                                     reply is emailed to the beneficiary.
//   DELETE /api/feedback/admin/:id   admin / manager roles (requireManager).
const sgMail = require('@sendgrid/mail');
const { Op } = require('sequelize');
const { BeneficiaryFeedback, Notification, sequelize } = require('../models');
const { rateLimited } = require('../utils/siteContent');

const INBOX = 'fablabspec@fablabsahsa.com';
const TYPES = ['complaint', 'inquiry', 'suggestion'];
const TYPE_AR = { complaint: 'شكوى', inquiry: 'استفسار', suggestion: 'اقتراح للتطوير' };
const CATEGORIES = ['registration', 'workshops', 'consultations', 'borrowing', 'print3d', 'facility', 'staff', 'platform', 'other'];
const CATEGORY_AR = {
  registration: 'التسجيل والمواعيد', workshops: 'الورش التدريبية', consultations: 'الاستشارات',
  borrowing: 'الاستعارة', print3d: 'الطباعة ثلاثية الأبعاد والمتجر', facility: 'المرافق والأجهزة',
  staff: 'التعامل وخدمة الموظفين', platform: 'الموقع والمنصة الإلكترونية', other: 'أخرى'
};
const STATUSES = ['new', 'in_progress', 'closed'];
const STATUS_AR = { new: 'جديد', in_progress: 'قيد المتابعة', closed: 'مغلق' };
const PREFS = ['email', 'phone', 'whatsapp'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const s = (v, max) => String(v == null ? '' : v).replace(/\s+$/g, '').trim().slice(0, max);
const bad = (res, status, message, messageAr, extra = {}) => res.status(status).json({ message, messageAr, ...extra });
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtNo = (n) => (n == null ? 'FB-—' : `FB-${String(n).padStart(3, '0')}`);
const phoneOf = (v) => {
  const d = String(v || '').replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[^\d+]/g, '');
  if (/^05\d{8}$/.test(d)) return d;
  if (/^(\+?966)5\d{8}$/.test(d)) return `0${d.slice(-9)}`;
  return null;
};

// Not to reserved / test addresses (the same rule as the meeting emails).
const canMail = (to) => {
  try { return require('../utils/onlineMeetingEmail').canMail(to); } catch { return EMAIL_RE.test(String(to || '')); }
};
const send = async (to, subject, title, bodyHtml) => {
  if (!to || !canMail(to) || !process.env.SENDGRID_API_KEY || !process.env.SENDGRID_FROM_EMAIL) return false;
  try {
    sgMail.setApiKey(process.env.SENDGRID_API_KEY);
    await sgMail.send({
      to, subject,
      from: { email: process.env.SENDGRID_FROM_EMAIL, name: process.env.SENDGRID_FROM_NAME || 'FABLAB Al-Ahsa' },
      html: `<div dir="rtl" style="font-family:'Segoe UI',Tahoma,Arial,sans-serif;background:#f4f6fb;padding:24px;color:#0f172a"><div style="max-width:620px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden">
        <div style="background:linear-gradient(135deg,#be123c,#1e1b4b);color:#fff;padding:18px 22px"><div style="font-size:12px;opacity:.85">فاب لاب الأحساء · الشكاوى والاستفسارات والاقتراحات</div><div style="font-size:18px;font-weight:800;margin-top:4px">${esc(title)}</div></div>
        <div style="padding:18px 22px;font-size:14px;line-height:1.9">${bodyHtml}</div>
        <div style="background:#f8fafc;padding:10px;text-align:center;font-size:11px;color:#94a3b8">فاب لاب الأحساء — مبادرة مؤسسة عبدالمنعم الراشد الإنسانية</div></div></div>`
    });
    return true;
  } catch (e) {
    console.error('feedback email failed:', e?.response?.body?.errors?.[0]?.message || e.message);
    return false;
  }
};
const rowsHtml = (rows) => `<table style="width:100%;font-size:13px;border-collapse:collapse;background:#f8fafc;border-radius:8px;margin-top:10px">${rows.filter(([, v]) => v).map(([k, v]) => `<tr><td style="padding:7px 12px;color:#64748b;width:130px;vertical-align:top">${esc(k)}</td><td style="padding:7px 12px;white-space:pre-wrap">${esc(v)}</td></tr>`).join('')}</table>`;

const view = (f) => ({
  id: f.feedbackId, number: f.number, no: fmtNo(f.number), type: f.type, typeAr: TYPE_AR[f.type],
  category: f.category, categoryAr: CATEGORY_AR[f.category] || f.category,
  subject: f.subject, message: f.message, reference: f.reference,
  name: f.name, phone: f.phone, email: f.email, contactPref: f.contactPref,
  status: f.status, statusAr: STATUS_AR[f.status], reply: f.reply, repliedAt: f.repliedAt, repliedBy: f.repliedBy,
  replyEmailed: f.replyEmailed, internalNote: f.internalNote, closedAt: f.closedAt, ackEmailed: f.ackEmailed,
  createdAt: f.createdAt, updatedAt: f.updatedAt
});

// ---------- public ----------
exports.submit = async (req, res) => {
  try {
    if (rateLimited(req, 'feedback', 5, 15 * 60 * 1000)) return bad(res, 429, 'Too many messages — please try again later', 'أرسلت عدة رسائل — يرجى المحاولة لاحقًا');
    const b = req.body || {};
    // A hidden field people don't see; bots fill it.
    if (s(b.website, 100)) return res.status(201).json({ ok: true, no: fmtNo(null) });
    const type = TYPES.includes(b.type) ? b.type : null;
    const category = CATEGORIES.includes(b.category) ? b.category : 'other';
    const subject = s(b.subject, 200);
    const message = s(b.message, 5000);
    const name = s(b.name, 150);
    const email = s(b.email, 150).toLowerCase();
    const phoneRaw = s(b.phone, 30);
    const phone = phoneRaw ? phoneOf(phoneRaw) : null;
    const contactPref = PREFS.includes(b.contactPref) ? b.contactPref : (email ? 'email' : 'phone');
    const reference = s(b.reference, 60) || null;

    if (!type) return bad(res, 400, 'Choose the type of your message', 'اختر نوع الرسالة: شكوى أو استفسار أو اقتراح');
    if (subject.length < 3) return bad(res, 400, 'Write a short subject', 'اكتب عنوانًا مختصرًا للرسالة', { field: 'subject' });
    if (message.length < 15) return bad(res, 400, 'Describe it in a little more detail (15 characters at least)', 'اكتب تفاصيل أكثر (15 حرفًا على الأقل)', { field: 'message' });
    if (name.length < 2) return bad(res, 400, 'Your name is required', 'اكتب اسمك', { field: 'name' });
    if (email && !EMAIL_RE.test(email)) return bad(res, 400, 'Invalid email address', 'البريد الإلكتروني غير صحيح', { field: 'email' });
    if (phoneRaw && !phone) return bad(res, 400, 'Invalid mobile number (05xxxxxxxx)', 'رقم الجوال غير صحيح — اكتبه بصيغة 05xxxxxxxx', { field: 'phone' });
    if (!email && !phone) return bad(res, 400, 'Leave an email or a mobile number so we can reply', 'اترك بريدًا إلكترونيًا أو رقم جوال لنتواصل معك', { field: 'email' });
    if (contactPref === 'email' && !email) return bad(res, 400, 'Add your email, or choose another way to reach you', 'أضف بريدك الإلكتروني أو اختر وسيلة تواصل أخرى', { field: 'email' });
    if (contactPref !== 'email' && !phone) return bad(res, 400, 'Add your mobile number, or choose email', 'أضف رقم جوالك أو اختر التواصل بالبريد', { field: 'phone' });

    const f = await sequelize.transaction(async (transaction) => {
      await sequelize.query('SELECT pg_advisory_xact_lock(74210551)', { transaction });
      const max = await BeneficiaryFeedback.max('number', { transaction });
      return BeneficiaryFeedback.create({ number: (max || 0) + 1, type, category, subject, message, reference, name, phone, email: email || null, contactPref }, { transaction });
    });
    const no = fmtNo(f.number);
    const rows = [['رقم المرجع', no], ['النوع', TYPE_AR[type]], ['المجال', CATEGORY_AR[category]], ['العنوان', subject], ['التفاصيل', message], ['رقم الطلب المرتبط', reference]];
    const acked = await send(email, `استلمنا ${TYPE_AR[type]} — ${no}`, `شكرًا لك، استلمنا رسالتك`,
      `<p>مرحبًا ${esc(name)}،</p><p>وصلت رسالتك إلى فريق فاب لاب الأحساء وسنتابعها ونرد عليك في أقرب وقت. احتفظ برقم المرجع <b>${no}</b> للمتابعة.</p>${rowsHtml(rows)}`);
    if (acked) await f.update({ ackEmailed: true });
    send(INBOX, `${type === 'complaint' ? '⚠️ ' : ''}${TYPE_AR[type]} جديد${type === 'complaint' ? 'ة' : ''} — ${no} — ${subject}`, `${TYPE_AR[type]} من ${name}`,
      `<p>وصلت رسالة من نموذج «الشكاوى والاستفسارات والاقتراحات» في صفحة التسجيل. تابعها من لوحة الإدارة ← الشكاوى والاقتراحات.</p>${rowsHtml([...rows, ['الاسم', name], ['الجوال', phone], ['البريد', email], ['التواصل المفضّل', { email: 'البريد', phone: 'اتصال', whatsapp: 'واتساب' }[contactPref]]])}`).catch(() => {});
    if (type === 'complaint') {
      Notification.create({ audience: 'manager', type: 'feedback_complaint', tone: 'warn', title: `شكوى جديدة ${no}: ${subject}`.slice(0, 300), body: `${name} · ${CATEGORY_AR[category]}`, actorName: name }).catch(() => {});
    }
    res.status(201).json({ ok: true, no, ackEmailed: acked, type });
  } catch (e) {
    console.error('feedback submit:', e);
    bad(res, 500, 'Could not send your message — please try again', 'تعذّر إرسال رسالتك — يرجى المحاولة مرة أخرى');
  }
};

// ---------- admin ----------
exports.list = async (req, res) => {
  try {
    const rows = await BeneficiaryFeedback.findAll({ order: [['createdAt', 'DESC']], limit: 2000 });
    const counts = { new: 0, in_progress: 0, closed: 0, open: 0 };
    rows.forEach(r => { counts[r.status] = (counts[r.status] || 0) + 1; if (r.status !== 'closed') counts.open++; });
    res.json({ items: rows.map(view), counts, types: TYPE_AR, categories: CATEGORY_AR });
  } catch (e) {
    console.error('feedback list:', e);
    bad(res, 500, 'Server error', 'تعذّر تحميل الرسائل');
  }
};

exports.counts = async (req, res) => {
  try {
    const open = await BeneficiaryFeedback.count({ where: { status: { [Op.ne]: 'closed' } } });
    const fresh = await BeneficiaryFeedback.count({ where: { status: 'new' } });
    res.json({ open, new: fresh });
  } catch (e) { bad(res, 500, 'Server error', 'خطأ في الخادم'); }
};

exports.update = async (req, res) => {
  try {
    const f = await BeneficiaryFeedback.findByPk(req.params.id);
    if (!f) return bad(res, 404, 'Not found', 'الرسالة غير موجودة');
    const b = req.body || {};
    const by = req.admin?.fullName || req.admin?.username || 'الإدارة';
    const patch = {};
    if (b.internalNote !== undefined) patch.internalNote = s(b.internalNote, 3000) || null;
    let mailed = null;
    if (b.reply !== undefined) {
      const reply = s(b.reply, 5000);
      if (reply.length < 2) return bad(res, 400, 'Write the reply', 'اكتب الرد');
      Object.assign(patch, { reply, repliedAt: new Date(), repliedBy: by });
      if (f.status === 'new') patch.status = 'in_progress';
      mailed = await send(f.email, `رد على ${TYPE_AR[f.type]} — ${fmtNo(f.number)}`, `ردّ فاب لاب الأحساء على رسالتك`,
        `<p>مرحبًا ${esc(f.name)}،</p><p style="white-space:pre-wrap;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:12px 14px">${esc(reply)}</p>
         <p style="color:#64748b;font-size:12.5px;margin-top:14px">رسالتك (${fmtNo(f.number)} — ${esc(f.subject)}):</p><p style="white-space:pre-wrap;color:#475569;font-size:13px">${esc(f.message)}</p>`);
      patch.replyEmailed = mailed;
    }
    if (b.status !== undefined) {
      if (!STATUSES.includes(b.status)) return bad(res, 400, 'Invalid status', 'حالة غير صحيحة');
      patch.status = b.status;
      patch.closedAt = b.status === 'closed' ? new Date() : null;
    }
    await f.update(patch);
    res.json({ ...view(f), mailed });
  } catch (e) {
    console.error('feedback update:', e);
    bad(res, 500, 'Server error', 'تعذّر الحفظ');
  }
};

exports.remove = async (req, res) => {
  try {
    const n = await BeneficiaryFeedback.destroy({ where: { feedbackId: req.params.id } });
    if (!n) return bad(res, 404, 'Not found', 'الرسالة غير موجودة');
    res.json({ message: 'Deleted', messageAr: 'تم الحذف' });
  } catch (e) { bad(res, 500, 'Server error', 'تعذّر الحذف'); }
};

exports._test = { phoneOf, fmtNo };

// «مراسلة المسؤول التنفيذي» — the top manager writes from the shared overview
// page (token link); the FabLab manager receives it in the manager page
// (bell + phone push + e-mail), reads it, replies and marks it done. The
// overview page lists what was sent from it with the replies.
const sgMail = require('@sendgrid/mail');
const { Op } = require('sequelize');
const { Admin, Notification, ExecutiveMessage, ExecutiveMessageFile, sequelize } = require('../models');

const KIND = { note: 'ملاحظة', request: 'طلب', alert: 'تنبيه' };
const PRIORITY = {
  normal: { ar: 'عادي', color: '#2A4F7C', soft: '#e8eef6' },
  important: { ar: 'مهم', color: '#b45309', soft: '#fef3c7' },
  urgent: { ar: 'عاجل', color: '#b91c1c', soft: '#fee2e2' }
};
const MAX_FILES = 5;
const MAX_FILE = 10 * 1024 * 1024;
const MAX_TOTAL = 25 * 1024 * 1024;
const DAILY_LIMIT = 40;

const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const bad = (res, status, message, messageAr) => res.status(status).json({ message, messageAr });
const fail = (res, where) => (err) => { console.error(`executive message ${where}:`, err); if (!res.headersSent) res.status(500).json({ message: 'Server error', messageAr: 'حدث خطأ، حاول مرة أخرى' }); };
const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || ''));
const who = (req) => req.admin?.fullName || req.admin?.username || 'المدير';
const siteUrl = () => String(process.env.CLIENT_URL || 'https://fablabsahsa.com').replace(/\/+$/, '');
const safeFile = (v) => String(v || 'file').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 150);
const disposition = (name) => `attachment; filename="${safeFile(name).replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(safeFile(name))}`;
const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`);
const from = () => ({ email: process.env.SENDGRID_FROM_EMAIL, name: process.env.SENDGRID_FROM_NAME || 'FabLab Al-Ahsa' });
const canSend = () => !!process.env.SENDGRID_API_KEY && !!process.env.SENDGRID_FROM_EMAIL;

// What the overview page sees (no e-mail addresses of the managers).
const publicJson = (m) => ({
  messageId: m.messageId, kind: m.kind, priority: m.priority, subject: m.subject, body: m.body, senderName: m.senderName,
  files: m.files || [], status: m.status, readAt: m.readAt, reply: m.reply, repliedAt: m.repliedAt, repliedBy: m.repliedBy,
  doneAt: m.doneAt, createdAt: m.createdAt
});
const managerJson = (m) => ({ ...publicJson(m), senderEmail: m.senderEmail, readBy: m.readBy, managerEmailOk: m.managerEmailOk, replyEmailOk: m.replyEmailOk });

const shell = (title, badge, inner, footer) => `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;padding:0;background:#f1f4f8">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f4f8"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="margin:0 auto;max-width:600px;width:100%;table-layout:fixed;background:#ffffff;border-radius:16px;overflow:hidden;font-family:Tahoma,Arial,sans-serif;direction:rtl;text-align:right;border:1px solid #e5e9f0">
  <tr><td style="background:#0f1726;background-image:linear-gradient(135deg,#0f1726,#1f3d63);padding:22px 26px">
    <div style="color:#ffffff;font-size:13px;opacity:.8">فاب لاب الأحساء · مراسلة المسؤول التنفيذي</div>
    <div style="color:#ffffff;font-size:20px;font-weight:bold;margin-top:6px">${esc(title)}</div>${badge}
  </td></tr>
  <tr><td style="padding:22px 26px 8px;color:#0f172a;font-size:15px;line-height:1.9">${inner}</td></tr>
  <tr><td style="background:#f8fafc;border-top:1px solid #e5e9f0;padding:14px 26px;color:#94a3b8;font-size:12px">${footer}</td></tr>
</table></td></tr></table></body></html>`;
const badgeOf = (m) => {
  const p = PRIORITY[m.priority] || PRIORITY.normal;
  return `<div style="margin-top:10px"><span style="display:inline-block;padding:3px 12px;border-radius:999px;background:#ffffff22;color:#fff;font-size:12px;font-weight:bold;margin-left:6px">${esc(KIND[m.kind] || 'ملاحظة')}</span><span style="display:inline-block;padding:3px 12px;border-radius:999px;background:${p.soft};color:${p.color};font-size:12px;font-weight:bold">${p.ar}</span></div>`;
};
const quote = (text, color = '#2A4F7C') => `<div style="border-right:4px solid ${color};background:#f8fafc;border-radius:10px;padding:14px 16px;white-space:normal">${esc(text).replace(/\r?\n/g, '<br>')}</div>`;

// To the manager(s): a new message arrived.
const mailManagers = async (m) => {
  const ms = await Admin.findAll({ where: { role: 'manager', isActive: true }, attributes: ['email', 'fullName'] });
  const to = [...new Set(ms.map(x => x.email).filter(isEmail))];
  if (!to.length || !canSend()) return false;
  const sender = m.senderName ? `<b>${esc(m.senderName)}</b> (المدير الأعلى)` : '<b>المدير الأعلى</b>';
  const files = (m.files || []).length ? `<p style="margin:12px 0 0;color:#475569;font-size:13px">📎 ${m.files.length} ${m.files.length === 1 ? 'مرفق' : 'مرفقات'} — ${m.files.map(f => esc(f.name)).join('، ')}</p>` : '';
  const html = shell(m.subject, badgeOf(m),
    `<p style="margin:0 0 12px">وصلك ${KIND[m.kind] || 'ملاحظة'} من ${sender} عبر صفحة النظرة الشاملة:</p>${quote(m.body, (PRIORITY[m.priority] || PRIORITY.normal).color)}${files}
     <p style="margin:16px 0 0"><a href="${esc(siteUrl())}/manager/dashboard" style="display:inline-block;background:#EE2329;color:#fff;text-decoration:none;padding:10px 18px;border-radius:10px;font-weight:bold">افتح «رسائل المدير الأعلى» للرد</a></p>`,
    'وصلت هذه الرسالة من رابط النظرة الشاملة الخاص · يمكنك الرد عليها من لوحة المدير');
  const prefix = m.priority === 'urgent' ? '[عاجل] ' : m.priority === 'important' ? '[مهم] ' : '';
  try {
    await sgMail.send({
      to, from: from(), subject: `${prefix}${KIND[m.kind] || 'ملاحظة'} من المدير الأعلى: ${m.subject}`,
      text: `${KIND[m.kind] || 'ملاحظة'} من ${m.senderName || 'المدير الأعلى'}:\n\n${m.subject}\n\n${m.body}\n\nللرد: ${siteUrl()}/manager/dashboard`,
      html
    });
    return true;
  } catch (err) { console.error('executive message mail:', err?.response?.body?.errors?.[0]?.message || err.message); return false; }
};

// ───────────── Overview page (token) ─────────────

// GET /api/public/overview/:token/messages — what was sent from the page, with replies.
exports.publicList = async (req, res) => {
  try {
    const rows = await ExecutiveMessage.findAll({ order: [['createdAt', 'DESC']], limit: 60 });
    res.set('Cache-Control', 'no-store');
    res.json({ messages: rows.map(publicJson) });
  } catch (err) { fail(res, 'publicList')(err); }
};

// POST /api/public/overview/:token/messages
//   { kind, priority, subject, body, senderName, senderEmail, files: [{ name, type, data(base64) }] }
exports.publicSend = async (req, res) => {
  try {
    const b = req.body || {};
    const kind = KIND[b.kind] ? b.kind : 'note';
    const priority = PRIORITY[b.priority] ? b.priority : 'normal';
    const subject = str(b.subject, 200);
    const body = str(b.body, 8000);
    if (subject.length < 2) return bad(res, 400, 'Subject required', 'اكتب عنوان الرسالة');
    if (body.length < 2) return bad(res, 400, 'Message required', 'اكتب نص الرسالة');
    const senderEmail = str(b.senderEmail, 200);
    if (senderEmail && !isEmail(senderEmail)) return bad(res, 400, 'Invalid e-mail', 'البريد الإلكتروني غير صحيح');
    const recent = await ExecutiveMessage.count({ where: { createdAt: { [Op.gte]: new Date(Date.now() - 864e5) } } });
    if (recent >= DAILY_LIMIT) return bad(res, 429, 'Too many messages today', 'وصلت للحد اليومي من الرسائل، حاول غدًا');
    const list = (Array.isArray(b.files) ? b.files : []).slice(0, MAX_FILES + 1);
    if (list.length > MAX_FILES) return bad(res, 400, 'Too many files', `${MAX_FILES} مرفقات كحد أقصى`);
    const files = [];
    let total = 0;
    for (const f of list) {
      const data = Buffer.from(String(f?.data || '').replace(/^data:[^,]*,/, ''), 'base64');
      if (!data.length) continue;
      if (data.length > MAX_FILE) return bad(res, 400, 'File too large', `«${str(f.name, 80)}» أكبر من 10 MB`);
      total += data.length;
      if (total > MAX_TOTAL) return bad(res, 400, 'Files too large', 'حجم المرفقات أكبر من 25 MB');
      files.push({ name: safeFile(str(f.name, 150) || 'file'), mime: str(f.type, 120) || 'application/octet-stream', size: data.length, data });
    }
    const m = await sequelize.transaction(async (transaction) => {
      const row = await ExecutiveMessage.create({ kind, priority, subject, body, senderName: str(b.senderName, 200) || null, senderEmail: senderEmail || null }, { transaction });
      const saved = [];
      for (const f of files) {
        // eslint-disable-next-line no-await-in-loop
        const x = await ExecutiveMessageFile.create({ messageId: row.messageId, ...f }, { transaction });
        saved.push({ fileId: x.fileId, name: x.name, mime: x.mime, size: x.size });
      }
      await row.update({ files: saved }, { transaction });
      return row;
    });
    const label = KIND[kind];
    Notification.create({
      audience: 'manager', type: 'exec_message', tone: priority === 'urgent' ? 'danger' : priority === 'important' ? 'warning' : 'info',
      actorName: m.senderName || 'المدير الأعلى',
      title: `${priority === 'urgent' ? '🔴 ' : ''}${label} من المدير الأعلى: ${subject}`.slice(0, 300),
      body: body.slice(0, 400)
    }).catch(() => {});
    mailManagers(m).then(ok => m.update({ managerEmailOk: ok })).catch(() => {});
    res.status(201).json({ message: publicJson(m), messageAr: 'وصلت رسالتك إلى المسؤول التنفيذي' });
  } catch (err) { fail(res, 'publicSend')(err); }
};

const sendFile = (res, f) => {
  res.set('Content-Type', f.mime || 'application/octet-stream');
  res.set('Content-Disposition', disposition(f.name));
  res.set('Content-Length', String(f.data.length));
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Cache-Control', 'private, no-store');
  res.end(f.data);
};
// GET /api/public/overview/:token/messages/files/:fileId
exports.publicFile = async (req, res) => {
  try {
    const f = await ExecutiveMessageFile.findByPk(req.params.fileId);
    if (!f) return bad(res, 404, 'Not found', 'الملف غير موجود');
    sendFile(res, f);
  } catch (err) { fail(res, 'publicFile')(err); }
};

// ───────────── Manager page ─────────────

// GET /api/executive-messages?status=new|read|done|all
exports.list = async (req, res) => {
  try {
    const status = String(req.query.status || 'all');
    const where = ['new', 'read', 'done'].includes(status) ? { status } : status === 'open' ? { status: { [Op.ne]: 'done' } } : {};
    const [rows, counts] = await Promise.all([
      ExecutiveMessage.findAll({ where, order: [['createdAt', 'DESC']], limit: 200 }),
      ExecutiveMessage.findAll({ attributes: ['status', [sequelize.fn('COUNT', sequelize.col('messageId')), 'n']], group: ['status'], raw: true })
    ]);
    const c = { new: 0, read: 0, done: 0 };
    counts.forEach(x => { c[x.status] = Number(x.n); });
    res.set('Cache-Control', 'no-store');
    res.json({ messages: rows.map(managerJson), counts: { ...c, all: c.new + c.read + c.done, open: c.new + c.read } });
  } catch (err) { fail(res, 'list')(err); }
};

// GET /api/executive-messages/count — the sidebar badge.
exports.count = async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json({ new: await ExecutiveMessage.count({ where: { status: 'new' } }) });
  } catch (err) { fail(res, 'count')(err); }
};

// POST /api/executive-messages/:id/read
exports.markRead = async (req, res) => {
  try {
    const m = await ExecutiveMessage.findByPk(req.params.id);
    if (!m) return bad(res, 404, 'Not found', 'الرسالة غير موجودة');
    if (m.status === 'new') await m.update({ status: 'read', readAt: new Date(), readBy: who(req) });
    res.json(managerJson(m));
  } catch (err) { fail(res, 'markRead')(err); }
};

// POST /api/executive-messages/:id/reply { reply, done }
exports.reply = async (req, res) => {
  try {
    const m = await ExecutiveMessage.findByPk(req.params.id);
    if (!m) return bad(res, 404, 'Not found', 'الرسالة غير موجودة');
    const reply = str(req.body?.reply, 8000);
    if (reply.length < 2) return bad(res, 400, 'Reply required', 'اكتب الرد');
    const done = req.body?.done === true;
    const now = new Date();
    await m.update({
      reply, repliedAt: now, repliedBy: who(req),
      ...(m.readAt ? {} : { readAt: now, readBy: who(req) }),
      status: done ? 'done' : (m.status === 'new' ? 'read' : m.status), ...(done ? { doneAt: now } : {})
    });
    let emailed = null;
    if (isEmail(m.senderEmail)) {
      emailed = false;
      if (canSend()) {
        try {
          await sgMail.send({
            to: m.senderEmail, from: from(), subject: `رد المسؤول التنفيذي: ${m.subject}`,
            text: `${reply}\n\n— ${who(req)}، فاب لاب الأحساء\n\nرسالتك: ${m.subject}\n${m.body}`,
            html: shell(`رد على: ${m.subject}`, badgeOf(m),
              `<p style="margin:0 0 12px">${m.senderName ? `مرحبًا ${esc(m.senderName)}،` : 'مرحبًا،'}</p>${quote(reply, '#16a34a')}
               <p style="margin:16px 0 6px;color:#64748b;font-size:13px">رسالتك (${esc(KIND[m.kind] || 'ملاحظة')}):</p>${quote(m.body, '#94a3b8')}
               <p style="margin:14px 0 0;color:#475569;font-size:13px">مع التحية،<br><b style="color:#0f172a">${esc(who(req))}</b> — فاب لاب الأحساء</p>`,
              'رد من لوحة المدير على رسالتك من صفحة النظرة الشاملة')
          });
          emailed = true;
        } catch (err) { console.error('executive reply mail:', err?.response?.body?.errors?.[0]?.message || err.message); }
      }
      await m.update({ replyEmailOk: emailed });
    }
    res.json({ ...managerJson(m), messageAr: emailed ? 'أُرسل الرد — ويظهر في صفحة النظرة الشاملة ووصل بالبريد' : 'حُفظ الرد — يظهر في صفحة النظرة الشاملة' });
  } catch (err) { fail(res, 'reply')(err); }
};

// POST /api/executive-messages/:id/status { status: 'done' | 'read' }
exports.setStatus = async (req, res) => {
  try {
    const m = await ExecutiveMessage.findByPk(req.params.id);
    if (!m) return bad(res, 404, 'Not found', 'الرسالة غير موجودة');
    const status = req.body?.status;
    if (!['done', 'read'].includes(status)) return bad(res, 400, 'Invalid status', 'حالة غير صحيحة');
    await m.update({ status, doneAt: status === 'done' ? new Date() : null, ...(m.readAt ? {} : { readAt: new Date(), readBy: who(req) }) });
    res.json(managerJson(m));
  } catch (err) { fail(res, 'setStatus')(err); }
};

// GET /api/executive-messages/files/:fileId
exports.file = async (req, res) => {
  try {
    const f = await ExecutiveMessageFile.findByPk(req.params.fileId);
    if (!f) return bad(res, 404, 'Not found', 'الملف غير موجود');
    sendFile(res, f);
  } catch (err) { fail(res, 'file')(err); }
};

exports.fmtSize = fmtSize;

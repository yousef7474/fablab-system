const crypto = require('crypto');
const sgMail = require('@sendgrid/mail');
const { Op } = require('sequelize');
const { Employee, StaffMessage, StaffMessageFile } = require('../models');

// «مراسلة الموظفين» — the manager e-mails a note to chosen employees (or
// all of them) right away; every message is kept with its delivery.
// Files of any type can go with it: each e-mail lists them with a
// download link, and carries them as attachments when they are small
// enough for e-mail (SendGrid takes about 30 MB per message).

const MAX_FILE = 50 * 1024 * 1024;
const MAX_FILES = 10;
const MAX_EMAIL_ATTACH = 15 * 1024 * 1024; // total, before base64
const fileAttrs = ['fileId', 'messageId', 'name', 'mime', 'size', 'createdAt'];
const MIME_BY_EXT = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  dxf: 'image/vnd.dxf', dwg: 'image/vnd.dwg', stl: 'model/stl', obj: 'model/obj', step: 'model/step', stp: 'model/step', '3mf': 'model/3mf',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  zip: 'application/zip', rar: 'application/vnd.rar', txt: 'text/plain', mp4: 'video/mp4', mp3: 'audio/mpeg'
};
const guessMime = (name, given) => {
  const g = String(given || '').toLowerCase().slice(0, 150);
  if (g && g !== 'application/octet-stream') return g;
  return MIME_BY_EXT[String(name).split('.').pop().toLowerCase()] || 'application/octet-stream';
};
const hdr = (req, name) => { try { return decodeURIComponent(String(req.get(name) || '')); } catch { return String(req.get(name) || ''); } };
const safeFile = (v) => String(v || 'file').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 150);
const disposition = (name) => `attachment; filename="${safeFile(name).replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(safeFile(name))}`;
const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const siteUrl = () => String(process.env.CLIENT_URL || 'https://fablabsahsa.com').replace(/\/+$/, '');
const fileLink = (f) => `${siteUrl()}/api/staff-messages/f/${f.token}`;

const PRIORITY = {
  normal: { ar: 'ملاحظة', color: '#2A4F7C', soft: '#e8eef6' },
  important: { ar: 'مهم', color: '#b45309', soft: '#fef3c7' },
  urgent: { ar: 'عاجل', color: '#b91c1c', soft: '#fee2e2' }
};
const esc = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const bad = (res, status, message, messageAr) => res.status(status).json({ message, messageAr });
const who = (req) => req.admin?.fullName || req.admin?.username || 'المدير';
const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || ''));

const filesHtml = (files, attached) => (!files.length ? '' : `
      <tr><td style="padding:4px 26px 8px">
        <div style="font-size:13px;font-weight:bold;color:#0f172a;margin-bottom:8px">📎 المرفقات (${files.length})${attached ? '' : ' — حمّلها من الروابط'}</div>
        ${files.map(f => `<a href="${esc(fileLink(f))}" style="display:block;text-decoration:none;border:1px solid #e5e9f0;border-radius:10px;padding:10px 14px;margin-bottom:6px;background:#ffffff">
          <span style="display:inline-block;min-width:44px;padding:3px 6px;border-radius:6px;background:#1f3d63;color:#fff;font:bold 11px monospace;text-align:center">${esc((String(f.name).split('.').pop() || 'FILE').slice(0, 5).toUpperCase())}</span>
          <b style="color:#0f172a;font-size:14px;margin-right:8px;unicode-bidi:plaintext">${esc(f.name)}</b>
          <span style="color:#64748b;font-size:12px;direction:ltr;unicode-bidi:isolate">${fmtSize(f.size)}</span>
          <span style="color:#2A4F7C;font-size:12px;float:left">تحميل ⬇</span>
        </a>`).join('')}
      </td></tr>`);

const emailHtml = ({ name, subject, body, priority, from, files = [], attached = false }) => {
  const p = PRIORITY[priority] || PRIORITY.normal;
  const text = esc(body).replace(/\r?\n/g, '<br>');
  const site = siteUrl();
  return `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;padding:0;background:#f1f4f8">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f4f8">
  <tr><td align="center" style="padding:24px 12px">
    <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="margin:0 auto;max-width:600px;width:100%;table-layout:fixed;background:#ffffff;border-radius:16px;overflow:hidden;font-family:Tahoma,Arial,sans-serif;direction:rtl;text-align:right;border:1px solid #e5e9f0">
      <tr><td style="background:#0f1726;background-image:linear-gradient(135deg,#0f1726,#1f3d63);padding:22px 26px">
        <div style="color:#ffffff;font-size:13px;opacity:.8">فاب لاب الأحساء · لوحة المدير</div>
        <div style="color:#ffffff;font-size:20px;font-weight:bold;margin-top:6px">${esc(subject)}</div>
        <span style="display:inline-block;margin-top:10px;padding:3px 12px;border-radius:999px;background:${p.soft};color:${p.color};font-size:12px;font-weight:bold">${p.ar}</span>
      </td></tr>
      <tr><td style="padding:24px 26px 8px;color:#0f172a;font-size:15px;line-height:1.9">
        <p style="margin:0 0 12px">مرحبًا ${esc(name)}،</p>
        <div style="border-right:4px solid ${p.color};background:#f8fafc;border-radius:10px;padding:14px 16px">${text}</div>
      </td></tr>${filesHtml(files, attached)}
      <tr><td style="padding:8px 26px 24px;color:#475569;font-size:13px">
        مع التحية،<br><b style="color:#0f172a">${esc(from)}</b> — إدارة فاب لاب الأحساء
      </td></tr>
      <tr><td style="background:#f8fafc;border-top:1px solid #e5e9f0;padding:14px 26px;color:#94a3b8;font-size:12px">
        رسالة من لوحة المدير إلى فريق فاب لاب · <a href="${esc(site)}/employee/dashboard" style="color:#2A4F7C">لوحة الموظف</a>
      </td></tr>
    </table>
  </td></tr>
</table></body></html>`;
};

// GET /recipients — active employees who can receive a note.
exports.recipients = async (req, res) => {
  try {
    const rows = await Employee.findAll({
      where: { isActive: true },
      attributes: ['employeeId', 'name', 'email', 'section', 'sections'],
      order: [['name', 'ASC']]
    });
    res.json({
      employees: rows.map(e => ({ employeeId: e.employeeId, name: e.name, email: e.email, section: e.section, sections: e.sections || [], hasEmail: isEmail(e.email) })),
      mailEnabled: !!process.env.SENDGRID_API_KEY
    });
  } catch (e) {
    console.error('staff recipients:', e);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// GET / — the messages sent, newest first.
exports.list = async (req, res) => {
  try {
    const rows = await StaffMessage.findAll({
      order: [['createdAt', 'DESC']], limit: 200,
      include: [{ model: StaffMessageFile, as: 'files', attributes: fileAttrs, separate: true, order: [['createdAt', 'ASC']] }]
    });
    res.json({ messages: rows });
  } catch (e) {
    console.error('staff messages:', e);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// POST / { employeeIds | toAll, subject, body, priority }
exports.send = async (req, res) => {
  try {
    const b = req.body || {};
    const subject = str(b.subject, 200);
    const body = str(b.body, 10000);
    const priority = PRIORITY[b.priority] ? b.priority : 'normal';
    if (!subject) return bad(res, 400, 'Write the subject', 'اكتب عنوان الرسالة');
    if (!body) return bad(res, 400, 'Write the message', 'اكتب نص الرسالة');
    if (!process.env.SENDGRID_API_KEY || !process.env.SENDGRID_FROM_EMAIL) {
      return bad(res, 503, 'E-mail is not set up on the server', 'إرسال البريد غير مفعّل على الخادم (SendGrid)');
    }
    const toAll = b.toAll === true;
    const ids = Array.isArray(b.employeeIds) ? b.employeeIds.map(String).slice(0, 500) : [];
    if (!toAll && !ids.length) return bad(res, 400, 'Pick at least one employee', 'اختر موظفًا واحدًا على الأقل');
    const employees = await Employee.findAll({
      where: toAll ? { isActive: true } : { employeeId: { [Op.in]: ids }, isActive: true },
      attributes: ['employeeId', 'name', 'email'],
      order: [['name', 'ASC']]
    });
    if (!employees.length) return bad(res, 400, 'No employees found', 'لم يُعثر على الموظفين المختارين');

    // Attachments uploaded for this note (drafts not sent yet).
    const fileIds = Array.isArray(b.fileIds) ? [...new Set(b.fileIds.map(String))].slice(0, MAX_FILES) : [];
    const files = fileIds.length ? await StaffMessageFile.findAll({ where: { fileId: fileIds, messageId: null }, order: [['createdAt', 'ASC']] }) : [];
    if (files.length !== fileIds.length) return bad(res, 400, 'Attachment missing', 'تعذّر العثور على أحد المرفقات — أعد إرفاقه');
    const totalSize = files.reduce((a, f) => a + f.size, 0);
    const attached = files.length > 0 && totalSize <= MAX_EMAIL_ATTACH;
    const attachments = attached ? files.map(f => ({
      content: Buffer.from(f.content).toString('base64'), filename: safeFile(f.name), type: f.mime || 'application/octet-stream', disposition: 'attachment'
    })) : undefined;
    const fileLines = files.length ? `\n\nالمرفقات:\n${files.map(f => `- ${f.name} (${fmtSize(f.size)}): ${fileLink(f)}`).join('\n')}` : '';

    const from = who(req);
    const fromEmail = { email: process.env.SENDGRID_FROM_EMAIL, name: process.env.SENDGRID_FROM_NAME || 'FabLab Al-Ahsa' };
    const prefix = priority === 'urgent' ? '[عاجل] ' : priority === 'important' ? '[مهم] ' : '';
    const recipients = [];
    // A few at a time: fast, without hitting SendGrid's rate limits.
    for (let i = 0; i < employees.length; i += 8) {
      // eslint-disable-next-line no-await-in-loop
      await Promise.all(employees.slice(i, i + 8).map(async (e) => {
        const r = { employeeId: e.employeeId, name: e.name, email: e.email || null };
        if (!isEmail(e.email)) { recipients.push({ ...r, status: 'no_email' }); return; }
        try {
          await sgMail.send({
            to: e.email,
            from: fromEmail,
            subject: `${prefix}${subject}`,
            text: `مرحبًا ${e.name}،\n\n${body}${fileLines}\n\n— ${from}، إدارة فاب لاب الأحساء`,
            html: emailHtml({ name: e.name, subject, body, priority, from, files, attached }),
            ...(attachments ? { attachments } : {})
          });
          recipients.push({ ...r, status: 'sent' });
        } catch (err) {
          recipients.push({ ...r, status: 'failed', error: String(err?.response?.body?.errors?.[0]?.message || err.message || '').slice(0, 300) });
        }
      }));
    }
    const sentCount = recipients.filter(r => r.status === 'sent').length;
    const msg = await StaffMessage.create({
      subject, body, priority, toAll, recipients, sentCount, failedCount: recipients.length - sentCount, sentBy: from
    });
    if (files.length) await StaffMessageFile.update({ messageId: msg.messageId }, { where: { fileId: files.map(f => f.fileId) } });
    console.log(`staff message ${msg.messageId}: ${sentCount}/${recipients.length} sent by ${from}, ${files.length} file(s)`);
    const out = msg.toJSON();
    out.files = files.map(f => ({ fileId: f.fileId, messageId: msg.messageId, name: f.name, mime: f.mime, size: f.size, createdAt: f.createdAt }));
    res.status(201).json({ message: out, attached });
  } catch (e) {
    console.error('staff message send:', e);
    res.status(500).json({ message: 'Server error', messageAr: 'تعذّر الإرسال' });
  }
};

// POST /files — raw body = one attachment (any type), while writing a note.
// Headers: X-File-Name, X-File-Type (URI-encoded).
exports.upload = async (req, res) => {
  try {
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) return bad(res, 400, 'Empty file', 'الملف فارغ');
    if (buf.length > MAX_FILE) return bad(res, 413, 'File too large', `الحد الأقصى للملف ${MAX_FILE / 1048576} MB`);
    const name = str(hdr(req, 'X-File-Name'), 255) || 'file';
    // Drafts nobody sent within a day are cleared.
    await StaffMessageFile.destroy({ where: { messageId: null, createdAt: { [Op.lt]: new Date(Date.now() - 24 * 3600e3) } } });
    const f = await StaffMessageFile.create({
      name, mime: guessMime(name, req.get('X-File-Type')), size: buf.length, content: buf,
      uploadedBy: req.admin?.adminId || null, token: crypto.randomBytes(24).toString('hex')
    });
    res.status(201).json({ file: { fileId: f.fileId, name: f.name, mime: f.mime, size: f.size } });
  } catch (e) {
    console.error('staff message upload:', e);
    res.status(500).json({ message: 'Server error', messageAr: 'تعذّر رفع الملف' });
  }
};

// DELETE /files/:fileId — remove an attachment before sending.
exports.removeDraft = async (req, res) => {
  try {
    const n = await StaffMessageFile.destroy({ where: { fileId: String(req.params.fileId), messageId: null } });
    if (!n) return bad(res, 404, 'Not found', 'المرفق غير موجود أو أُرسل بالفعل');
    res.json({ ok: true });
  } catch (e) {
    console.error('staff message removeDraft:', e);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

const sendFile = (res, f) => {
  res.set('Content-Type', f.mime || 'application/octet-stream');
  res.set('Content-Length', String(f.content.length));
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Cache-Control', 'private, max-age=86400');
  res.set('Content-Disposition', disposition(f.name));
  res.send(f.content);
};

// GET /files/:fileId — the manager downloads an attachment.
exports.file = async (req, res) => {
  try {
    const f = await StaffMessageFile.findByPk(String(req.params.fileId));
    if (!f) return bad(res, 404, 'Not found', 'الملف غير موجود');
    sendFile(res, f);
  } catch (e) {
    console.error('staff message file:', e);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// GET /f/:token — the link in the e-mail (no login; the token is the key).
exports.publicFile = async (req, res) => {
  try {
    const token = String(req.params.token || '');
    const f = /^[a-f0-9]{48}$/.test(token) ? await StaffMessageFile.findOne({ where: { token, messageId: { [Op.ne]: null } } }) : null;
    if (!f) return res.status(404).type('text/plain; charset=utf-8').send('الملف غير موجود أو انتهت صلاحية الرابط');
    sendFile(res, f);
  } catch (e) {
    console.error('staff message publicFile:', e);
    res.status(500).type('text/plain; charset=utf-8').send('خطأ في الخادم');
  }
};
exports.emailHtml = emailHtml; // used by tests / previews

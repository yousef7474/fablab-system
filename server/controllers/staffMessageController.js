const sgMail = require('@sendgrid/mail');
const { Op } = require('sequelize');
const { Employee, StaffMessage } = require('../models');

// «مراسلة الموظفين» — the manager e-mails a note to chosen employees (or
// all of them) right away; every message is kept with its delivery.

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

const emailHtml = ({ name, subject, body, priority, from }) => {
  const p = PRIORITY[priority] || PRIORITY.normal;
  const text = esc(body).replace(/\r?\n/g, '<br>');
  const site = process.env.CLIENT_URL || 'https://fablabsahsa.com';
  return `<!DOCTYPE html><html dir="rtl" lang="ar"><body style="margin:0;padding:0;background:#f1f4f8">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f4f8;padding:24px 12px">
  <tr><td align="center">
    <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:16px;overflow:hidden;font-family:Tahoma,Arial,sans-serif;direction:rtl;text-align:right;border:1px solid #e5e9f0">
      <tr><td style="background:#0f1726;background-image:linear-gradient(135deg,#0f1726,#1f3d63);padding:22px 26px">
        <div style="color:#ffffff;font-size:13px;opacity:.8">فاب لاب الأحساء · لوحة المدير</div>
        <div style="color:#ffffff;font-size:20px;font-weight:bold;margin-top:6px">${esc(subject)}</div>
        <span style="display:inline-block;margin-top:10px;padding:3px 12px;border-radius:999px;background:${p.soft};color:${p.color};font-size:12px;font-weight:bold">${p.ar}</span>
      </td></tr>
      <tr><td style="padding:24px 26px 8px;color:#0f172a;font-size:15px;line-height:1.9">
        <p style="margin:0 0 12px">مرحبًا ${esc(name)}،</p>
        <div style="border-right:4px solid ${p.color};background:#f8fafc;border-radius:10px;padding:14px 16px">${text}</div>
      </td></tr>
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
    const rows = await StaffMessage.findAll({ order: [['createdAt', 'DESC']], limit: 200 });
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
            text: `مرحبًا ${e.name}،\n\n${body}\n\n— ${from}، إدارة فاب لاب الأحساء`,
            html: emailHtml({ name: e.name, subject, body, priority, from })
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
    console.log(`staff message ${msg.messageId}: ${sentCount}/${recipients.length} sent by ${from}`);
    res.status(201).json({ message: msg });
  } catch (e) {
    console.error('staff message send:', e);
    res.status(500).json({ message: 'Server error', messageAr: 'تعذّر الإرسال' });
  }
};

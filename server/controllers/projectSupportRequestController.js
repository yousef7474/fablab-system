const crypto = require('crypto');
const path = require('path');
const sgMail = require('@sendgrid/mail');
const { Op } = require('sequelize');
const { ProjectSupportRequest, ProjectSupportQuota, Notification } = require('../models');
const { sequelize } = require('../config/database');
const { archiveSentApproval, markArchiveDecided } = require('./approvalArchiveController');
const { rateLimited } = require('../utils/siteContent');
const {
  generateCode, normalizeCode, isValidCode,
  loadAccess, setAccessCode, checkAccessCode, issueAccessToken, verifyAccessToken
} = require('../utils/projectSupportAccess');

const { canMail } = require('../utils/onlineMeetingEmail');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
if (process.env.SENDGRID_API_KEY) sgMail.setApiKey(process.env.SENDGRID_API_KEY);

// Ops inbox that gets the "new request received" heads-up (same
// convention as FabLab visits + 3D print requests).
const OPS_NOTIFY_EMAIL = 'fablabspec@fablabsahsa.com';
// Response SLA the confirmation email promises the user. Also
// mentioned in the manager email + admin UI so it stays consistent.
const RESPONSE_SLA_DAYS = 5;
// Client-side caps are also enforced here to defend against a
// modified request bypassing the browser. Kept a bit above the
// client cap so a rounding difference doesn't reject valid submits.
const MAX_FILES = 10;
const MAX_FILE_BYTES = 12 * 1024 * 1024; // 12 MB base64 per file

// Whitelist of support types the form offers. Unknown values are
// dropped at ingest — keeps the JSON column honest for reporting.
const SUPPORT_TYPE_LABELS_AR = {
  funding:    'دعم مالي',
  tech:       'دعم فني / تقني',
  materials:  'مواد وأدوات',
  mentorship: 'إرشاد وتوجيه',
  other:      'أخرى'
};
const SUPPORT_TYPE_KEYS = Object.keys(SUPPORT_TYPE_LABELS_AR);

// Normalise whatever the client sent — array, single string, or the
// legacy `supportType` field — into an array of known keys.
const _normSupportTypes = (raw) => {
  const arr = Array.isArray(raw)
    ? raw
    : (raw == null ? [] : [raw]);
  const out = [];
  for (const v of arr) {
    const k = String(v || '').trim().toLowerCase();
    if (SUPPORT_TYPE_KEYS.includes(k) && !out.includes(k)) out.push(k);
  }
  return out;
};

// Human-readable joined string for emails / plain-text contexts.
const _labelSupportTypes = (arr) => {
  const list = Array.isArray(arr) ? arr : [];
  if (list.length === 0) return '';
  return list.map(k => SUPPORT_TYPE_LABELS_AR[k] || k).join('، ');
};

const _publicOrigin = () =>
  process.env.PUBLIC_APP_URL ||
  (process.env.NODE_ENV === 'production' ? 'https://fablabsahsa.com' : 'http://localhost:3000');

const _UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const _esc = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const formatRequestNumber = (n) => n == null ? '—' : `PSR-${String(n).padStart(3, '0')}`;
exports.formatRequestNumber = formatRequestNumber;

// The consultation engineer (استشارات براءات الاختراع), when one is set,
// reviews every request first; the manager then confirms or reverses.
// Without one the old flow stays (any reviewer decides directly).
const _engineer = () => require('./consultationController').consultant();
const ENGINEER_OPEN = ['draft', 'pending'];
const _fullName = (row) => `${row.firstName || ''}${row.lastName ? ' ' + row.lastName : ''}`.trim();

// ─── Support policy: one project per person a year ───
// The requester carries out 60–70% of the work himself.
const PARTICIPATION_TEXT = '60% إلى 70%';
exports.PARTICIPATION_TEXT = PARTICIPATION_TEXT;
// One request a calendar year per person — known by national ID or phone
// — unless the manager allows more (utils/projectSupportQuota.js).
const quota = require('../utils/projectSupportQuota');
const _waitingForEngineer = (engineer) => ({
  message: 'The consultation engineer reviews this request first',
  messageAr: `الطلب عند ${engineer.name} للمراجعة أولًا، ثم يؤكد المدير قراره`
});

// Atomically assign the next sequential requestNumber.
const _assignNextNumber = async () => {
  return await sequelize.transaction(async (t) => {
    const [row] = await sequelize.query(
      `SELECT COALESCE(MAX("requestNumber"), 0) + 1 AS next FROM project_support_requests`,
      { transaction: t }
    );
    return Number(row?.[0]?.next) || 1;
  });
};

// Shared fire-and-forget mail send with unified logging so pm2 logs
// clearly show who got what.
const _sendMail = async (to, subject, html, text) => {
  if (!process.env.SENDGRID_API_KEY || !process.env.SENDGRID_FROM_EMAIL) {
    console.warn(`⚠️  psr: SENDGRID not configured — skipping mail to ${to} (${subject})`);
    return false;
  }
  try {
    await sgMail.send({
      to,
      from: {
        email: process.env.SENDGRID_FROM_EMAIL,
        name: process.env.SENDGRID_FROM_NAME || 'FABLAB Al-Ahsa'
      },
      subject,
      html,
      text: text || String(subject)
    });
    console.log(`✉️  psr mail sent to ${to}: ${subject}`);
    return true;
  } catch (err) {
    console.error(`❌ psr mail FAILED to ${to}:`, err?.response?.body || err.message);
    return false;
  }
};

// ─────────────── Email templates ───────────────

const _buildUserReceivedEmail = (row) => {
  const reqNo = formatRequestNumber(row.requestNumber);
  const brand = '#8b5cf6';
  return {
    subject: `تم استلام طلب الدعم — ${reqNo}`,
    text: `تم استلام طلبك ${reqNo}. سيتم الرد خلال ${RESPONSE_SLA_DAYS} أيام عمل.`,
    html: `<!doctype html><html dir="rtl"><body style="margin:0;font-family:Segoe UI,Tahoma,Arial,sans-serif;background:#f4f6fb;color:#0f172a;padding:24px">
<div style="max-width:640px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 20px rgba(15,23,42,0.08)">
  <div style="background:linear-gradient(135deg,${brand},#6d28d9);color:#fff;padding:22px 26px">
    <div style="font-size:12px;letter-spacing:1.2px;opacity:0.85">FABLAB الأحساء · طلب دعم للمشروع</div>
    <div style="font-size:22px;font-weight:800;margin-top:4px">تم استلام طلبك ✓</div>
  </div>
  <div style="padding:24px 26px;font-size:14px;line-height:1.75">
    <p style="margin:0 0 14px">مرحباً <b>${_esc(row.firstName)}${row.lastName ? ' ' + _esc(row.lastName) : ''}</b>،</p>
    <p style="margin:0 0 14px">شكراً لتواصلك مع فاب لاب الأحساء. تم استلام طلب الدعم الخاص بمشروعك بنجاح، وسيتم مراجعته من قبل الإدارة والرد عليك في أقرب وقت.</p>
    <table style="width:100%;font-size:13px;border-collapse:collapse;background:#f8fafc;border-radius:10px;margin:12px 0;overflow:hidden">
      <tr><td style="padding:8px 14px;color:#64748b;width:150px">رقم الطلب:</td><td style="padding:8px 14px;font-weight:800;font-family:monospace;color:${brand}">${_esc(reqNo)}</td></tr>
      ${row.projectTitle ? `<tr><td style="padding:8px 14px;color:#64748b">المشروع:</td><td style="padding:8px 14px;font-weight:600">${_esc(row.projectTitle)}</td></tr>` : ''}
      ${_labelSupportTypes(row.supportTypes) ? `<tr><td style="padding:8px 14px;color:#64748b">نوع الدعم:</td><td style="padding:8px 14px">${_esc(_labelSupportTypes(row.supportTypes))}</td></tr>` : ''}
      <tr><td style="padding:8px 14px;color:#64748b">عدد الملفات المرفقة:</td><td style="padding:8px 14px">${Array.isArray(row.files) ? row.files.length : 0}</td></tr>
    </table>
    <div style="background:#fef3c7;border-inline-start:4px solid #f59e0b;padding:14px 18px;border-radius:8px;margin:16px 0">
      <div style="font-weight:800;color:#92400e;margin-bottom:4px">⏳ موعد الرد</div>
      <div style="color:#78350f;font-size:13px;line-height:1.7">
        سيصلكم قرار الإدارة (قبول أو اعتذار) مع تعليقاتها خلال أقصى مدة <b>${RESPONSE_SLA_DAYS} أيام عمل</b> عبر هذا البريد الإلكتروني.
      </div>
    </div>
    <p style="margin:14px 0 0;font-size:13px;color:#475569">
      شكراً لاختياركم فاب لاب الأحساء شريكاً لمشروعكم.<br>
      فريق فاب لاب الأحساء
    </p>
  </div>
  <div style="background:#f8fafc;padding:12px 24px;font-size:11px;color:#94a3b8;text-align:center">
    فاب لاب الأحساء · مؤسسة عبدالمنعم الراشد الإنسانية
  </div>
</div>
</body></html>`
  };
};

const _buildOpsReceivedEmail = (row) => {
  const reqNo = formatRequestNumber(row.requestNumber);
  const fileCount = Array.isArray(row.files) ? row.files.length : 0;
  return {
    subject: `${row.withCode ? '🔑 أولوية — ' : ''}طلب دعم جديد ${reqNo} — ${row.firstName}${row.lastName ? ' ' + row.lastName : ''}`,
    text: `New project-support request ${reqNo} from ${row.firstName} — ${fileCount} file(s) attached.`,
    html: `<!doctype html><html dir="rtl"><body style="margin:0;font-family:Segoe UI,Tahoma,Arial,sans-serif;background:#f4f6fb;color:#0f172a;padding:24px">
<div style="max-width:640px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 20px rgba(15,23,42,0.08)">
  <div style="background:linear-gradient(135deg,#EE2329,#c41e24);color:#fff;padding:22px 26px">
    <div style="font-size:12px;letter-spacing:1.2px;opacity:0.85">FABLAB الأحساء · دعم مشاريع</div>
    <div style="font-size:20px;font-weight:800;margin-top:4px">طلب دعم جديد ${_esc(reqNo)}</div>
  </div>
  <div style="padding:22px 26px;font-size:14px;line-height:1.7">
    <p style="margin:0 0 14px">وصل طلب دعم جديد بحاجة إلى مراجعتكم — يقبله أو يرفضه المدير أو مسؤول إدارة المشاريع أو الإدارة.</p>
    <p style="margin:0 0 14px;font-weight:800;color:${row.withCode ? '#b45309' : '#475569'}">${row.withCode ? '🔑 قُدّم برمز التسجيل — له الأولوية.' : 'قُدّم بدون رمز — ضمن الطلبات العادية.'}</p>
    <table style="width:100%;font-size:13px;border-collapse:collapse;margin:0 0 16px">
      <tr><td style="padding:6px 0;color:#64748b;width:150px">مقدم الطلب:</td><td style="padding:6px 0;font-weight:700">${_esc(row.firstName)} ${_esc(row.lastName || '')}</td></tr>
      <tr><td style="padding:6px 0;color:#64748b">رقم الهوية:</td><td style="padding:6px 0" dir="ltr">${_esc(row.nationalId)}</td></tr>
      <tr><td style="padding:6px 0;color:#64748b">الجوال:</td><td style="padding:6px 0" dir="ltr">${_esc(row.phoneNumber)}</td></tr>
      <tr><td style="padding:6px 0;color:#64748b">البريد:</td><td style="padding:6px 0" dir="ltr">${_esc(row.email)}</td></tr>
      ${row.projectTitle ? `<tr><td style="padding:6px 0;color:#64748b">المشروع:</td><td style="padding:6px 0;font-weight:600">${_esc(row.projectTitle)}</td></tr>` : ''}
      ${_labelSupportTypes(row.supportTypes) ? `<tr><td style="padding:6px 0;color:#64748b">نوع الدعم:</td><td style="padding:6px 0">${_esc(_labelSupportTypes(row.supportTypes))}</td></tr>` : ''}
      <tr><td style="padding:6px 0;color:#64748b;vertical-align:top">الوصف:</td><td style="padding:6px 0;white-space:pre-wrap">${_esc(row.description)}</td></tr>
      <tr><td style="padding:6px 0;color:#64748b">مرفقات:</td><td style="padding:6px 0"><b>${fileCount}</b> ملف</td></tr>
    </table>
    <div style="text-align:center;margin-top:16px">
      <a href="${_publicOrigin()}/admin/dashboard?tab=project-support" style="display:inline-block;background:#EE2329;color:#fff;padding:12px 28px;border-radius:8px;text-decoration:none;font-weight:800">مراجعة الطلب</a>
    </div>
  </div>
  <div style="background:#f8fafc;padding:12px 24px;font-size:11px;color:#94a3b8;text-align:center">
    فاب لاب الأحساء · مؤسسة عبدالمنعم الراشد الإنسانية
  </div>
</div>
</body></html>`
  };
};

const _buildManagerEmail = ({ row, token, origin }) => {
  const reqNo = formatRequestNumber(row.requestNumber);
  const previewUrl = `${origin}/public/project-support/${token}`;
  const fileCount = Array.isArray(row.files) ? row.files.length : 0;
  return {
    subject: `طلب دعم مشروع ${reqNo} — يستدعي اعتمادكم`,
    text: `طلب دعم مشروع ${reqNo}. للاعتماد: ${previewUrl}`,
    html: `<!doctype html><html dir="rtl"><body style="margin:0;font-family:Segoe UI,Tahoma,Arial,sans-serif;background:#f4f6fb;color:#0f172a;padding:24px">
<div style="max-width:680px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 8px 30px -12px rgba(15,23,42,0.15)">
  <div style="background:linear-gradient(135deg,#8b5cf6,#6d28d9);color:#fff;padding:24px 28px">
    <div style="font-size:12px;letter-spacing:1.4px;opacity:0.85;text-transform:uppercase">FABLAB الأحساء · طلب دعم مشروع</div>
    <div style="font-size:22px;font-weight:800;margin-top:6px">طلب دعم جديد يستدعي اعتمادكم</div>
    <div style="font-family:monospace;font-size:13px;letter-spacing:1.6px;background:rgba(255,255,255,0.2);display:inline-block;padding:4px 12px;border-radius:6px;margin-top:8px">${_esc(reqNo)}</div>
  </div>
  <div style="padding:22px 28px;font-size:14px;line-height:1.7">
    <p style="margin:0 0 14px">
      وصل طلب دعم من مستفيد يستدعي اعتمادكم. نأمل مراجعة التفاصيل والرد بالقبول أو الرفض مع ملاحظاتكم — التي سيتم إرسالها للمستفيد مباشرة.
    </p>
    <table style="width:100%;font-size:13px;border-collapse:collapse;background:#f8fafc;border-radius:10px;overflow:hidden;margin-bottom:16px">
      <tr><td style="padding:8px 14px;color:#64748b;width:150px">مقدم الطلب:</td><td style="padding:8px 14px;font-weight:700">${_esc(row.firstName)} ${_esc(row.lastName || '')}</td></tr>
      <tr><td style="padding:8px 14px;color:#64748b">الجوال / البريد:</td><td style="padding:8px 14px" dir="ltr">${_esc(row.phoneNumber)} · ${_esc(row.email)}</td></tr>
      ${row.projectTitle ? `<tr><td style="padding:8px 14px;color:#64748b">المشروع:</td><td style="padding:8px 14px;font-weight:600">${_esc(row.projectTitle)}</td></tr>` : ''}
      ${_labelSupportTypes(row.supportTypes) ? `<tr><td style="padding:8px 14px;color:#64748b">نوع الدعم:</td><td style="padding:8px 14px">${_esc(_labelSupportTypes(row.supportTypes))}</td></tr>` : ''}
      <tr><td style="padding:8px 14px;color:#64748b;vertical-align:top">الوصف:</td><td style="padding:8px 14px;white-space:pre-wrap">${_esc(row.description)}</td></tr>
      <tr><td style="padding:8px 14px;color:#64748b">مرفقات:</td><td style="padding:8px 14px"><b>${fileCount}</b> ملف — يمكن تنزيلها من صفحة المراجعة</td></tr>
    </table>
    <div style="text-align:center;margin:24px 0 4px">
      <a href="${previewUrl}" style="display:inline-block;background:linear-gradient(135deg,#8b5cf6,#6d28d9);color:#fff;padding:14px 32px;border-radius:10px;text-decoration:none;font-weight:800;box-shadow:0 10px 24px -8px rgba(139,92,246,0.5)">مراجعة الطلب واتخاذ القرار</a>
    </div>
    <p style="font-size:11.5px;color:#94a3b8;text-align:center;margin-top:14px">
      يمكنكم أيضاً الاعتماد مباشرة من لوحة الإدارة عبر تبويب "الاعتمادات".
    </p>
  </div>
  <div style="background:#f8fafc;padding:12px 24px;font-size:11px;color:#94a3b8;text-align:center;border-top:1px solid #e5e7eb">
    فاب لاب الأحساء · مؤسسة عبدالمنعم الراشد الإنسانية
  </div>
</div>
</body></html>`
  };
};

// The user's final decision email. Response = the manager's own text.
const _buildUserDecisionEmail = ({ row, accepted, response }) => {
  const reqNo = formatRequestNumber(row.requestNumber);
  const brand = accepted ? '#16a34a' : '#dc2626';
  const status = accepted ? 'تمت الموافقة على طلب الدعم' : 'اعتذار بخصوص طلب الدعم';
  return {
    subject: accepted
      ? `تمت الموافقة على طلب الدعم — ${reqNo}`
      : `اعتذار بخصوص طلب الدعم — ${reqNo}`,
    text: `${status} ${reqNo}\n\n${response || ''}`,
    html: `<!doctype html><html dir="rtl"><body style="margin:0;font-family:Segoe UI,Tahoma,Arial,sans-serif;background:#f4f6fb;color:#0f172a;padding:24px">
<div style="max-width:640px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 6px 24px rgba(15,23,42,0.10)">
  <div style="background:${brand};color:#fff;padding:22px 28px">
    <div style="font-size:12px;letter-spacing:1.2px;opacity:0.9">FABLAB الأحساء · طلب دعم مشروع</div>
    <div style="font-size:22px;font-weight:800;margin-top:6px">${_esc(status)}</div>
  </div>
  <div style="padding:24px 28px;font-size:14px;line-height:1.75">
    <p style="margin:0 0 12px">مرحباً <b>${_esc(row.firstName)}${row.lastName ? ' ' + _esc(row.lastName) : ''}</b>،</p>
    ${accepted ? `
      <p style="margin:0 0 14px">يسعدنا إعلامكم بأن طلب الدعم الخاص بمشروعكم قد <b>حصل على الموافقة</b> من إدارة فاب لاب الأحساء.</p>
    ` : `
      <p style="margin:0 0 14px">شكراً لتواصلكم مع فاب لاب الأحساء. للأسف لم نتمكن من قبول طلب الدعم في هذه المرحلة.</p>
    `}
    <table style="width:100%;font-size:13px;border-collapse:collapse;background:#f8fafc;border-radius:10px;overflow:hidden;margin:12px 0 18px">
      <tr><td style="padding:10px 14px;color:#64748b;width:140px">رقم الطلب:</td><td style="padding:10px 14px;font-weight:800;color:${brand};font-family:monospace">${_esc(reqNo)}</td></tr>
      ${row.projectTitle ? `<tr><td style="padding:10px 14px;color:#64748b">المشروع:</td><td style="padding:10px 14px;font-weight:700">${_esc(row.projectTitle)}</td></tr>` : ''}
      ${row.managerName ? `<tr><td style="padding:10px 14px;color:#64748b">اعتمد بواسطة:</td><td style="padding:10px 14px">${_esc(row.managerName)}</td></tr>` : ''}
    </table>
    ${response ? `
      <div style="background:${accepted ? '#ecfdf5' : '#fef2f2'};border-inline-start:4px solid ${brand};padding:14px 18px;border-radius:8px;margin:16px 0">
        <div style="font-size:12px;font-weight:800;color:${brand};margin-bottom:6px">💬 رد الإدارة</div>
        <div style="font-size:14px;color:#0f172a;white-space:pre-wrap;line-height:1.7">${_esc(response)}</div>
      </div>` : ''}
    <p style="margin:20px 0 0;color:#64748b;font-size:12.5px">
      شكراً لثقتكم بفاب لاب الأحساء.<br>
      فريق فاب لاب الأحساء
    </p>
  </div>
  <div style="background:#f8fafc;padding:12px 24px;font-size:11px;color:#94a3b8;text-align:center">
    فاب لاب الأحساء · مؤسسة عبدالمنعم الراشد الإنسانية
  </div>
</div>
</body></html>`
  };
};

// The engineer's decision, emailed as soon as he decides. An acceptance
// still waits for the manager's final approval (a second email follows);
// a rejection gives his reason.
const _buildEngineerDecisionEmail = ({ row, accepted, response, engineerName }) => {
  const reqNo = formatRequestNumber(row.requestNumber);
  const brand = accepted ? '#2A4F7C' : '#dc2626';
  const status = accepted ? `وافق ${engineerName} على طلب الدعم` : 'اعتذار بخصوص طلب الدعم';
  const formLink = `${_publicOrigin()}/project-support`;
  return {
    subject: accepted ? `طلب الدعم ${reqNo} — وافق عليه ${engineerName}` : `اعتذار بخصوص طلب الدعم — ${reqNo}`,
    text: `${status} ${reqNo}\n\n${response || ''}`,
    html: `<!doctype html><html dir="rtl"><body style="margin:0;font-family:Segoe UI,Tahoma,Arial,sans-serif;background:#f4f6fb;color:#0f172a;padding:24px">
<div style="max-width:640px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 6px 24px rgba(15,23,42,0.10)">
  <div style="background:${brand};color:#fff;padding:22px 28px">
    <div style="font-size:12px;letter-spacing:1.2px;opacity:0.9">FABLAB الأحساء · طلب دعم مشروع</div>
    <div style="font-size:22px;font-weight:800;margin-top:6px">${_esc(status)}</div>
  </div>
  <div style="padding:24px 28px;font-size:14px;line-height:1.75">
    <p style="margin:0 0 12px">مرحباً <b>${_esc(_fullName(row))}</b>،</p>
    ${accepted ? `
      <p style="margin:0 0 14px">راجع <b>${_esc(engineerName)}</b> طلب الدعم الخاص بمشروعكم <b>ووافق عليه</b>، وأُحيل الطلب إلى إدارة فاب لاب الأحساء لاعتماده النهائي — سيصلكم بريد عند الاعتماد.</p>
    ` : `
      <p style="margin:0 0 14px">شكراً لتواصلكم مع فاب لاب الأحساء. راجع <b>${_esc(engineerName)}</b> طلب الدعم الخاص بمشروعكم، ونعتذر عن قبوله في هذه المرحلة.</p>
    `}
    <table style="width:100%;font-size:13px;border-collapse:collapse;background:#f8fafc;border-radius:10px;overflow:hidden;margin:12px 0 18px">
      <tr><td style="padding:10px 14px;color:#64748b;width:140px">رقم الطلب:</td><td style="padding:10px 14px;font-weight:800;color:${brand};font-family:monospace">${_esc(reqNo)}</td></tr>
      ${row.projectTitle ? `<tr><td style="padding:10px 14px;color:#64748b">المشروع:</td><td style="padding:10px 14px;font-weight:700">${_esc(row.projectTitle)}</td></tr>` : ''}
      <tr><td style="padding:10px 14px;color:#64748b">راجعه:</td><td style="padding:10px 14px">${_esc(engineerName)}</td></tr>
    </table>
    ${response ? `
      <div style="background:${accepted ? '#f1f5fb' : '#fef2f2'};border-inline-start:4px solid ${brand};padding:14px 18px;border-radius:8px;margin:16px 0">
        <div style="font-size:12px;font-weight:800;color:${brand};margin-bottom:6px">💬 ${accepted ? 'ملاحظات' : 'السبب والملاحظات من'} ${_esc(engineerName)}</div>
        <div style="font-size:14px;color:#0f172a;white-space:pre-wrap;line-height:1.7">${_esc(response)}</div>
      </div>` : ''}
    ${accepted ? '' : `<p style="margin:16px 0 0">يمكنكم تقديم طلب جديد بعد مراعاة الملاحظات: <a href="${formLink}" style="color:${brand};font-weight:700">نموذج طلب دعم مشروع</a></p>`}
    <p style="margin:20px 0 0;color:#64748b;font-size:12.5px">
      شكراً لثقتكم بفاب لاب الأحساء.<br>
      فريق فاب لاب الأحساء
    </p>
  </div>
  <div style="background:#f8fafc;padding:12px 24px;font-size:11px;color:#94a3b8;text-align:center">
    فاب لاب الأحساء · مؤسسة عبدالمنعم الراشد الإنسانية
  </div>
</div>
</body></html>`
  };
};
exports._buildEngineerDecisionEmail = _buildEngineerDecisionEmail;

// The engineer gets a heads-up for each new request.
const _buildEngineerNewEmail = ({ row, engineerName }) => {
  const reqNo = formatRequestNumber(row.requestNumber);
  const desk = `${_publicOrigin()}/employee/dashboard`;
  return {
    subject: `طلب دعم مشروع ${reqNo} — بانتظار مراجعتك`,
    text: `طلب دعم مشروع ${reqNo} بانتظار مراجعتك: ${desk}`,
    html: `<!doctype html><html dir="rtl"><body style="margin:0;font-family:Segoe UI,Tahoma,Arial,sans-serif;background:#f4f6fb;color:#0f172a;padding:24px">
<div style="max-width:640px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 6px 24px rgba(15,23,42,0.10)">
  <div style="background:#2A4F7C;color:#fff;padding:22px 28px">
    <div style="font-size:12px;letter-spacing:1.2px;opacity:0.9">FABLAB الأحساء · طلب دعم مشروع</div>
    <div style="font-size:22px;font-weight:800;margin-top:6px">طلب جديد بانتظار مراجعتك</div>
  </div>
  <div style="padding:24px 28px;font-size:14px;line-height:1.75">
    <p style="margin:0 0 12px">مرحباً <b>${_esc(engineerName)}</b>، وصل طلب دعم مشروع جديد. راجعه واقبله أو ارفضه مع ملاحظاتك — يصل ردك لمقدم الطلب بالبريد، ثم يؤكده المدير.</p>
    <table style="width:100%;font-size:13px;border-collapse:collapse;background:#f8fafc;border-radius:10px;overflow:hidden;margin:12px 0 18px">
      <tr><td style="padding:10px 14px;color:#64748b;width:140px">رقم الطلب:</td><td style="padding:10px 14px;font-weight:800;font-family:monospace">${_esc(reqNo)}</td></tr>
      <tr><td style="padding:10px 14px;color:#64748b">مقدم الطلب:</td><td style="padding:10px 14px;font-weight:700">${_esc(_fullName(row))}</td></tr>
      ${row.projectTitle ? `<tr><td style="padding:10px 14px;color:#64748b">المشروع:</td><td style="padding:10px 14px">${_esc(row.projectTitle)}</td></tr>` : ''}
      ${_labelSupportTypes(row.supportTypes) ? `<tr><td style="padding:10px 14px;color:#64748b">نوع الدعم:</td><td style="padding:10px 14px">${_esc(_labelSupportTypes(row.supportTypes))}</td></tr>` : ''}
    </table>
    <div style="text-align:center;margin:20px 0 4px"><a href="${desk}" style="display:inline-block;background:#EE2329;color:#fff;padding:12px 28px;border-radius:10px;text-decoration:none;font-weight:800">فتح طلبات دعم المشاريع</a></div>
    <p style="font-size:12px;color:#94a3b8;text-align:center;margin-top:12px">من صفحتك: «استشارات براءات الاختراع» ← «طلبات دعم المشاريع».</p>
  </div>
</div>
</body></html>`
  };
};

// Shared helper: send the decision email to the user + record when.
const _sendUserDecisionEmail = async (row, { accepted, response }) => {
  if (!row?.email) return false;
  const mail = _buildUserDecisionEmail({ row, accepted, response });
  const ok = await _sendMail(row.email, mail.subject, mail.html, mail.text);
  if (ok) {
    await row.update({ userEmailSentAt: new Date() });
  }
  return ok;
};

// ─────────────── Validation ───────────────

const _sanitizeFiles = (input) => {
  if (!Array.isArray(input)) return [];
  return input.slice(0, MAX_FILES).map(f => ({
    fileName: String(f?.fileName || '').slice(0, 250),
    fileType: String(f?.fileType || '').toLowerCase().replace(/^\./, '').slice(0, 12),
    fileSize: Math.max(0, Number(f?.fileSize) || 0),
    fileData: f?.fileData ? String(f.fileData) : ''
  })).filter(f => f.fileName && f.fileData);
};

// ─────────────── Public: access code ───────────────

// POST /public/project-support/access  body: { code }
// The form is closed to the public — a correct code (shared by the
// admin) returns a token the submit call must carry. 403, not 401, so
// the client's 401 handler never kicks in on a public page.
exports.publicAccess = async (req, res) => {
  try {
    if (rateLimited(req, 'psr-access', 15, 10 * 60 * 1000)) {
      return res.status(429).json({ message: 'Too many attempts — try again in a few minutes', messageAr: 'محاولات كثيرة — حاول مجدداً بعد دقائق' });
    }
    const code = await checkAccessCode(req.body?.code);
    if (!code) {
      return res.status(403).json({ code: 'PSR_CODE_INVALID', message: 'Invalid access code', messageAr: 'رمز الدخول غير صحيح' });
    }
    res.json({ token: issueAccessToken(code) });
  } catch (err) {
    console.error('psr publicAccess:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// ─────────────── Public: who is applying ───────────────

// POST /public/project-support/lookup { identifier } — a returning person
// by national ID or phone: only enough to confirm it is him (first name,
// a masked phone), the fields his record lacks, and whether he may send a
// request this year.
exports.publicLookup = async (req, res) => {
  try {
    if (rateLimited(req, 'psr-lookup', 30, 10 * 60 * 1000)) {
      return res.status(429).json({ message: 'Too many lookups — try again later', messageAr: 'محاولات كثيرة، حاول لاحقًا' });
    }
    const id = quota.digits(req.body?.identifier);
    if (id.length < 6) return res.status(400).json({ message: 'Enter a national ID or phone', messageAr: 'أدخل رقم الهوية أو رقم الجوال' });
    const p = await quota.resolvePerson(id);
    const asPhone = quota.looksLikePhone(id);
    const q = await quota.quotaFor(p ? p : (asPhone ? { phoneNumber: id } : { nationalId: id }));
    const blocked = q.left <= 0 ? quota.refusal(q) : null;
    res.json({
      found: !!p,
      identifierKind: asPhone ? 'phone' : 'nationalId',
      person: p ? { firstName: p.firstName || '', lastInitial: String(p.lastName || '').slice(0, 1), phoneHint: quota.phoneHint(p.phoneNumber) } : null,
      missing: p ? quota.missingOf(p) : [],
      quota: { year: q.year, allowed: q.allowed, used: q.used, left: q.left, nextOpen: q.nextOpen },
      blocked: blocked ? { messageAr: blocked.messageAr, message: blocked.message } : null
    });
  } catch (err) {
    console.error('psr publicLookup:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// ─────────────── Manager: yearly allowance per person ───────────────

// GET /project-support/quota?identifier=&year= — the person (national ID or
// phone), his requests that year and his allowance.
exports.getQuota = async (req, res) => {
  try {
    const id = quota.digits(req.query.identifier);
    if (id.length < 6) return res.status(400).json({ message: 'Enter a national ID or phone', messageAr: 'أدخل رقم الهوية أو رقم الجوال' });
    const p = await quota.resolvePerson(id);
    if (!p) return res.status(404).json({ message: 'Not found', messageAr: 'لا يوجد طلب دعم أو تسجيل بهذا الرقم' });
    const year = Number(req.query.year) || quota.riyadhYear();
    res.json({ person: { name: _fullName(p), nationalId: p.nationalId, phoneNumber: p.phoneNumber, email: p.email, source: p.source }, quota: await quota.quotaFor(p, year) });
  } catch (err) {
    console.error('psr getQuota:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// PUT /project-support/quota { nationalId, year, allowed, note } — only the
// manager; applies to that year (the next one starts again at one).
exports.setQuota = async (req, res) => {
  try {
    if (req.admin?.role !== 'manager') return res.status(403).json({ message: 'Manager only', messageAr: 'تحديد عدد طلبات الدعم المسموح بها للمدير فقط' });
    const { nationalId, year, allowed, note } = req.body || {};
    const p = await quota.resolvePerson(nationalId);
    if (!p || !quota.digits(p.nationalId)) return res.status(404).json({ message: 'Not found', messageAr: 'لا يوجد طلب دعم أو تسجيل بهذا الرقم' });
    const row = await quota.setAllowed({
      nationalId: p.nationalId, year, allowed, note,
      personName: _fullName(p), phoneNumber: p.phoneNumber,
      setByName: req.admin?.fullName || req.admin?.username || 'المدير'
    });
    if (!row) return res.status(400).json({ message: 'Invalid allowance', messageAr: `عدد الطلبات المسموح بها من 0 إلى ${quota.MAX_ALLOWED}` });
    res.json({ person: { name: _fullName(p), nationalId: p.nationalId, phoneNumber: p.phoneNumber }, quota: await quota.quotaFor(p, row.year) });
  } catch (err) {
    console.error('psr setQuota:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /project-support/quotas?year= — the people allowed more (or less) than
// one request that year, with what they used.
exports.listQuotas = async (req, res) => {
  try {
    const year = Number(req.query.year) || quota.riyadhYear();
    const rows = await ProjectSupportQuota.findAll({ where: { year }, order: [['updatedAt', 'DESC']] });
    const out = [];
    for (const r of rows) {
      const q = await quota.quotaFor({ nationalId: r.nationalId, phoneNumber: r.phoneNumber }, year);
      out.push({ nationalId: r.nationalId, name: r.personName, phoneNumber: r.phoneNumber, allowed: r.allowed, used: q.used, note: r.note, setByName: r.setByName, updatedAt: r.updatedAt });
    }
    res.json({ year, quotas: out });
  } catch (err) {
    console.error('psr listQuotas:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// ─────────────── Public: submit ───────────────

exports.publicCreate = async (req, res) => {
  try {
    const body = req.body || {};
    const { projectTitle, supportType, supportTypes, description, files, accessToken } = body;
    // A returning person (an earlier request, or a registered user) gives
    // only his national ID or phone: his data is taken from the record;
    // the form asks only for what the record lacks.
    let person = body;
    if (body.returning) {
      const found = await quota.resolvePerson(body.identifier);
      if (!found) {
        return res.status(404).json({
          code: 'PSR_PERSON_NOT_FOUND',
          message: 'No registration with this national ID or phone',
          messageAr: 'لم نجد تسجيلًا سابقًا بهذا الرقم — أدخل بياناتك كاملة'
        });
      }
      const filled = { ...found };
      quota.missingOf(found).forEach(k => { filled[k] = body[k]; });
      person = filled;
    }
    const { firstName, lastName, sex, nationality, nationalId, phoneNumber, email, age, city } = person;

    // With the registration code → priority. Without one → a normal
    // request. A code that no longer works (changed / expired) is not
    // silently downgraded: the requester is asked for it again.
    const withCode = !!accessToken;
    if (withCode && !(await verifyAccessToken(accessToken))) {
      return res.status(403).json({
        code: 'PSR_ACCESS_REQUIRED',
        message: 'The registration code changed — enter it again',
        messageAr: 'تغيّر رمز التسجيل أو انتهت صلاحيته — أدخل الرمز مرة أخرى، أو أرسل الطلب بدون رمز'
      });
    }
    // A flood guard; the one-project-a-year rule is checked below.
    if (rateLimited(req, 'psr-submit', 30, 60 * 60 * 1000)) {
      return res.status(429).json({ message: 'Too many requests — try again later', messageAr: 'طلبات كثيرة في وقت قصير — حاول مجدداً بعد قليل' });
    }

    if (!firstName || !nationalId || !phoneNumber || !email || !description) {
      return res.status(400).json({
        message: 'Missing required fields',
        messageAr: 'يرجى تعبئة الحقول المطلوبة (الاسم، الهوية، الجوال، البريد، الوصف)'
      });
    }
    if (String(description).trim().length < 20) {
      return res.status(400).json({
        message: 'Description too short',
        messageAr: 'وصف الطلب قصير جداً — يرجى إضافة تفاصيل أكثر (20 حرفاً على الأقل)'
      });
    }

    if (req.body?.participationAck !== true) {
      return res.status(400).json({
        code: 'PSR_PARTICIPATION',
        message: 'Accept the participation condition',
        messageAr: `يرجى الموافقة على شرط المشاركة: تنفّذ بنفسك ${PARTICIPATION_TEXT} من العمل في المشروع`
      });
    }
    // One request per person a calendar year (by national ID or phone; a
    // rejected one does not count) unless the manager allowed more.
    const q = await quota.quotaFor({ nationalId, phoneNumber });
    if (q.left <= 0) return res.status(409).json(quota.refusal(q));

    const cleanFiles = _sanitizeFiles(files);
    if (cleanFiles.length > MAX_FILES) {
      return res.status(400).json({
        message: `Max ${MAX_FILES} files`,
        messageAr: `الحد الأقصى ${MAX_FILES} ملفات`
      });
    }
    const oversized = cleanFiles.find(f => f.fileData.length > MAX_FILE_BYTES * 1.4);
    if (oversized) {
      return res.status(413).json({
        message: `File "${oversized.fileName}" exceeds the per-file cap`,
        messageAr: `الملف "${oversized.fileName}" أكبر من الحد المسموح لكل ملف (~${Math.round(MAX_FILE_BYTES / (1024 * 1024))} MB)`
      });
    }

    const requestNumber = await _assignNextNumber();

    const row = await ProjectSupportRequest.create({
      requestNumber,
      firstName: String(firstName).trim(),
      lastName: lastName ? String(lastName).trim() : null,
      sex: sex ? String(sex).trim() : null,
      nationality: nationality ? String(nationality).trim() : null,
      nationalId: quota.digits(nationalId) || String(nationalId).trim(),
      phoneNumber: String(phoneNumber).trim(),
      email: String(email).trim(),
      age: age ? Number(age) || null : null,
      city: city ? String(city).trim() : null,
      projectTitle: projectTitle ? String(projectTitle).trim() : null,
      supportTypes: _normSupportTypes(supportTypes ?? supportType),
      description: String(description).trim(),
      files: cleanFiles,
      withCode,
      participationAck: true,
      approvalStatus: 'draft'
    });

    // The manager's and the project manager's feeds; with an engineer,
    // he reviews first (and gets an email).
    const who = `${row.firstName}${row.lastName ? ' ' + row.lastName : ''}`;
    const engineer = await _engineer().catch(() => null);
    Notification.bulkCreate(['manager', 'pm'].map(audience => ({
      audience,
      type: 'psr_new',
      tone: withCode ? 'warn' : 'info',
      actorName: who,
      title: `${withCode ? '🔑 طلب دعم مشروع برمز (أولوية)' : 'طلب دعم مشروع جديد'} ${formatRequestNumber(row.requestNumber)}: ${row.projectTitle || who}`,
      body: engineer
        ? `يراجعه ${engineer.name} أولًا، ثم يصلك لتأكيد قراره.`
        : 'راجعه واقبله أو ارفضه من «طلبات دعم المشاريع».'
    }))).catch(() => {});
    if (engineer && canMail(engineer.email)) {
      const m = _buildEngineerNewEmail({ row, engineerName: engineer.name });
      _sendMail(engineer.email, m.subject, m.html, m.text);
    }

    // Fire-and-forget confirmation email to the user + heads-up to
    // the ops inbox. Same pattern as fablab-visit publicCreate.
    (async () => {
      const userMail = _buildUserReceivedEmail(row);
      _sendMail(row.email, userMail.subject, userMail.html, userMail.text);
      const opsMail = _buildOpsReceivedEmail(row);
      _sendMail(OPS_NOTIFY_EMAIL, opsMail.subject, opsMail.html, opsMail.text);
    })();

    // Strip file blobs from the response — the client only needs to
    // know the request was accepted.
    const stripped = row.toJSON();
    stripped.files = (stripped.files || []).map(f => ({ ...f, fileData: undefined }));
    res.status(201).json({
      message: 'Request received',
      messageAr: 'تم استلام طلبك بنجاح',
      requestNumber: formatRequestNumber(row.requestNumber),
      withCode,
      request: stripped
    });
  } catch (err) {
    console.error('psr publicCreate:', err);
    res.status(500).json({ message: 'Server error', detail: err.message });
  }
};

// ─────────────── Admin: access code ───────────────

// GET /project-support/access-code
exports.getAccessCode = async (req, res) => {
  try {
    res.json(await loadAccess());
  } catch (err) {
    console.error('psr getAccessCode:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// PUT /project-support/access-code  body: { code } or { regenerate: true }
// Takes effect at once: the old code and pages opened with it stop working.
exports.updateAccessCode = async (req, res) => {
  try {
    const code = req.body?.regenerate ? generateCode() : normalizeCode(req.body?.code);
    if (!isValidCode(code)) {
      return res.status(400).json({
        message: 'The code must be 4–20 English letters or digits',
        messageAr: 'الرمز يجب أن يكون من 4 إلى 20 حرفاً إنجليزياً أو رقماً'
      });
    }
    res.json(await setAccessCode(code, req.admin?.fullName || req.admin?.username));
  } catch (err) {
    console.error('psr updateAccessCode:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// ─────────────── Admin: list / detail / delete ───────────────

exports.list = async (req, res) => {
  try {
    const { status, search } = req.query || {};
    const where = {};
    if (status) where.approvalStatus = status;
    if (search && String(search).trim()) {
      const like = `%${String(search).trim()}%`;
      where[Op.or] = [
        { firstName: { [Op.iLike]: like } },
        { lastName: { [Op.iLike]: like } },
        { projectTitle: { [Op.iLike]: like } },
        { email: { [Op.iLike]: like } },
        { phoneNumber: { [Op.iLike]: like } },
        { nationalId: { [Op.iLike]: like } }
      ];
    }
    const rows = await ProjectSupportRequest.findAll({
      where,
      order: [['createdAt', 'DESC']],
      // Strip file blobs from the LIST to keep it fast; detail
      // endpoint returns them.
      attributes: { exclude: ['files'] }
    });
    // Attach file count derived from the excluded column via a
    // separate raw query so the list doesn't lie about attachments.
    const ids = rows.map(r => r.requestId);
    const counts = ids.length > 0
      ? await sequelize.query(
          `SELECT "requestId", COALESCE(jsonb_array_length(files::jsonb), 0) AS n
             FROM project_support_requests
            WHERE "requestId" IN (:ids)`,
          { replacements: { ids }, type: sequelize.QueryTypes.SELECT }
        )
      : [];
    const countByRid = Object.fromEntries(counts.map(c => [c.requestId, Number(c.n) || 0]));
    res.json(rows.map(r => {
      const j = r.toJSON();
      j.fileCount = countByRid[j.requestId] || 0;
      return j;
    }));
  } catch (err) {
    console.error('psr list:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.get = async (req, res) => {
  try {
    const row = await ProjectSupportRequest.findByPk(req.params.id);
    if (!row) return res.status(404).json({ message: 'Not found' });
    // File names / sizes only — each file downloads from /:id/files/:index.
    const j = row.toJSON();
    j.files = (j.files || []).map((f, index) => ({ index, fileName: f.fileName, fileType: f.fileType, fileSize: f.fileSize }));
    // The person's requests that year and his allowance.
    j.quota = await quota.quotaFor({ nationalId: row.nationalId, phoneNumber: row.phoneNumber }, quota.riyadhYear(new Date(row.createdAt))).catch(() => null);
    res.json(j);
  } catch (err) {
    console.error('psr get:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /project-support/:id/files/:index — download a single file.
// Kept as its own endpoint so the admin UI can pull heavy blobs on
// demand instead of loading them upfront.
exports.downloadFile = async (req, res) => {
  try {
    const row = await ProjectSupportRequest.findByPk(req.params.id);
    if (!row) return res.status(404).json({ message: 'Not found' });
    const idx = parseInt(req.params.index, 10);
    const file = Array.isArray(row.files) ? row.files[idx] : null;
    if (!file || !file.fileData) return res.status(404).json({ message: 'File not found' });
    res.json({
      fileName: file.fileName,
      fileType: file.fileType,
      fileSize: file.fileSize,
      fileData: file.fileData
    });
  } catch (err) {
    console.error('psr downloadFile:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.remove = async (req, res) => {
  try {
    const row = await ProjectSupportRequest.findByPk(req.params.id);
    if (!row) return res.status(404).json({ message: 'Not found' });
    await row.destroy();
    res.json({ message: 'Deleted' });
  } catch (err) {
    console.error('psr remove:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// ─────────────── Admin: send for approval ───────────────

exports.sendForApproval = async (req, res) => {
  try {
    const row = await ProjectSupportRequest.findByPk(req.params.id);
    if (!row) return res.status(404).json({ message: 'Not found' });
    const engineer = await _engineer();
    if (engineer && ['draft', 'pending', 'review'].includes(row.approvalStatus)) {
      return res.status(409).json(_waitingForEngineer(engineer));
    }

    const managerEmail = String(req.body?.managerEmail || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(managerEmail)) {
      return res.status(400).json({
        message: 'Valid manager email required',
        messageAr: 'بريد المدير مطلوب'
      });
    }

    const token = crypto.randomUUID();
    await row.update({
      approvalStatus: 'pending',
      approvalToken: token,
      managerEmail,
      sentForApprovalAt: new Date(),
      approvedAt: null,
      rejectedAt: null,
      managerResponse: null,
      managerName: null
    });

    let archivedEmailHtml = null;
    let archivedSubject = null;
    if (!process.env.SENDGRID_API_KEY) {
      console.warn(`⚠️  psr approval: SENDGRID_API_KEY not set — manager ${managerEmail} will NOT receive the email`);
    }
    if (process.env.SENDGRID_API_KEY) {
      const mail = _buildManagerEmail({ row, token, origin: _publicOrigin() });
      archivedEmailHtml = mail.html;
      archivedSubject = mail.subject;
      const ok = await _sendMail(managerEmail, mail.subject, mail.html, mail.text);
      if (!ok) {
        // Still archive so admin can retry from the archive UI.
        if (archivedEmailHtml) {
          archiveSentApproval({
            type: 'project_support',
            sourceId: row.requestId,
            requestNumber: formatRequestNumber(row.requestNumber),
            title: row.projectTitle || `${row.firstName} ${row.lastName || ''}`.trim(),
            managerEmail,
            subject: archivedSubject,
            emailHtml: archivedEmailHtml,
            payloadSnapshot: row.toJSON(),
            sentById: req.admin?.adminId || null
          });
        }
        return res.json({
          message: 'Marked pending — email delivery failed, try resending',
          messageAr: 'تم حفظ الطلب — فشل إرسال البريد للمدير، حاول إعادة الإرسال',
          row,
          emailFailed: true
        });
      }
    }

    if (archivedEmailHtml) {
      archiveSentApproval({
        type: 'project_support',
        sourceId: row.requestId,
        requestNumber: formatRequestNumber(row.requestNumber),
        title: row.projectTitle || `${row.firstName} ${row.lastName || ''}`.trim(),
        managerEmail,
        subject: archivedSubject,
        emailHtml: archivedEmailHtml,
        payloadSnapshot: row.toJSON(),
        sentById: req.admin?.adminId || null
      });
    }

    res.json({ message: 'Sent for approval', row });
  } catch (err) {
    console.error('psr sendForApproval:', err);
    res.status(500).json({ message: 'Server error', detail: err.message });
  }
};

// ─────────────── Manager dashboard: pending queue + decide ───────────────

exports.listPending = async (req, res) => {
  try {
    // With a consultation engineer, the manager's queue is what he has
    // reviewed (waiting for confirmation).
    const engineer = await _engineer();
    const rows = await ProjectSupportRequest.findAll({
      where: { approvalStatus: { [Op.in]: engineer ? ['review'] : ['draft', 'pending', 'review'] } },
      order: [['withCode', 'DESC'], ['createdAt', 'DESC']],
      attributes: { exclude: ['files'] }
    });
    res.json(rows);
  } catch (err) {
    console.error('psr listPending:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

const DEFAULT_MANAGER_NAME = 'أ. زكي اللويم';

exports.managerApprove = async (req, res) => {
  try {
    const row = await ProjectSupportRequest.findByPk(req.params.id);
    if (!row) return res.status(404).json({ message: 'Not found' });
    if (row.approvalStatus === 'approved') return res.status(409).json({ message: 'Already approved' });
    const engineer = await _engineer();
    if (engineer && ['draft', 'pending', 'review'].includes(row.approvalStatus)) return res.status(409).json(_waitingForEngineer(engineer));

    const response = req.body?.response ? String(req.body.response).trim() : null;
    const managerName = req.body?.managerName
      ? String(req.body.managerName).trim()
      : (row.managerName || DEFAULT_MANAGER_NAME);

    await row.update({
      approvalStatus: 'approved',
      approvedAt: new Date(),
      rejectedAt: null,
      managerResponse: response,
      managerName,
      approvalToken: null
    });

    // Auto-email the user with the manager's response.
    _sendUserDecisionEmail(row, { accepted: true, response }).catch(() => {});
    markArchiveDecided({
      type: 'project_support',
      sourceId: row.requestId,
      status: 'approved',
      managerName
    });

    res.json({ message: 'Approved', row });
  } catch (err) {
    console.error('psr managerApprove:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// The manager decides directly from the platform — same effect as
// managerApprove/Reject. The final accept / reject is the manager's only
// (manager-role logins); other admin accounts and the project manager can
// only follow the requests. managerName is stamped with the manager's own
// fullName so the audit trail shows who acted.
const MANAGER_ONLY = { code: 'MANAGER_ONLY', message: 'The manager decides', messageAr: 'القبول والرفض النهائي لطلبات دعم المشاريع من صفحة المدير فقط — يمكنك الاطلاع على الطلب ومتابعته' };
exports.adminRespond = (req, res) => {
  if (!['manager', 'admin'].includes(req.admin?.role)) return res.status(403).json(MANAGER_ONLY);
  return decide(req, res, { actorName: req.admin?.fullName || 'الإدارة', role: 'manager' });
};

// The project manager follows the requests from her board (read only).
exports.pmRespond = (req, res) => res.status(403).json(MANAGER_ONLY);

// Accept / reject with notes — the notes are emailed to the requester.
const decide = async (req, res, { actorName, role }) => {
  try {
    const row = await ProjectSupportRequest.findByPk(req.params.id);
    if (!row) return res.status(404).json({ message: 'Not found' });

    const decision = String(req.body?.decision || '').toLowerCase();
    if (!['approved', 'rejected'].includes(decision)) {
      return res.status(400).json({ message: 'decision must be approved or rejected', messageAr: 'القرار يجب أن يكون approved أو rejected' });
    }
    const response = req.body?.response ? String(req.body.response).trim() : null;
    if (!response) {
      return res.status(400).json({
        message: 'A response is required (it will be emailed to the user)',
        messageAr: 'يرجى كتابة الرد (سيتم إرساله للمستفيد بالبريد)'
      });
    }
    if (decision === 'approved' && row.approvalStatus === 'approved') {
      return res.status(409).json({ message: 'Already approved', messageAr: 'الطلب معتمد مسبقاً' });
    }
    // With an engineer: he decides first, the manager confirms (and only
    // the manager may change a final decision afterwards).
    const engineer = await _engineer();
    if (engineer) {
      if (ENGINEER_OPEN.includes(row.approvalStatus)) return res.status(409).json(_waitingForEngineer(engineer));
      if (row.approvalStatus === 'review') {
        return res.status(409).json({ message: 'Use confirm', messageAr: 'الطلب بانتظار تأكيد المدير لقرار المهندس' });
      }
      if (role !== 'manager') {
        return res.status(403).json({ message: 'Manager only', messageAr: 'تغيير القرار النهائي للمدير فقط' });
      }
    }

    await row.update({
      approvalStatus: decision,
      approvedAt:  decision === 'approved' ? new Date() : null,
      rejectedAt:  decision === 'rejected' ? new Date() : null,
      managerResponse: response,
      managerName: actorName,
      decidedByRole: role,
      approvalToken: null // once decided from the admin panel, invalidate any pending email link
    });

    _sendUserDecisionEmail(row, { accepted: decision === 'approved', response }).catch(() => {});
    markArchiveDecided({
      type: 'project_support',
      sourceId: row.requestId,
      status: decision,
      managerName: actorName
    });

    res.json({
      message: decision === 'approved' ? 'Approved' : 'Rejected',
      messageAr: decision === 'approved' ? 'تم الاعتماد وإرسال الرد للمستفيد' : 'تم الرفض وإرسال الرد للمستفيد',
      row
    });
  } catch (err) {
    console.error('psr adminRespond:', err);
    res.status(500).json({ message: 'Server error', detail: err.message });
  }
};

exports.managerReject = async (req, res) => {
  try {
    const row = await ProjectSupportRequest.findByPk(req.params.id);
    if (!row) return res.status(404).json({ message: 'Not found' });
    const engineer = await _engineer();
    if (engineer && ['draft', 'pending', 'review'].includes(row.approvalStatus)) return res.status(409).json(_waitingForEngineer(engineer));

    const response = req.body?.response ? String(req.body.response).trim() : null;
    const managerName = req.body?.managerName
      ? String(req.body.managerName).trim()
      : (row.managerName || DEFAULT_MANAGER_NAME);

    await row.update({
      approvalStatus: 'rejected',
      rejectedAt: new Date(),
      approvedAt: null,
      managerResponse: response,
      managerName,
      approvalToken: null
    });

    _sendUserDecisionEmail(row, { accepted: false, response }).catch(() => {});
    markArchiveDecided({
      type: 'project_support',
      sourceId: row.requestId,
      status: 'rejected',
      managerName
    });

    res.json({ message: 'Rejected', row });
  } catch (err) {
    console.error('psr managerReject:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// ─────────────── The consultation engineer, then the manager ───────────────

// GET /project-support/flow (admin) · /pm/flow · /engineer/flow
exports.flowInfo = async (req, res) => {
  try {
    const e = await _engineer();
    res.json({ engineer: e ? { employeeId: e.employeeId, name: e.name } : null });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /project-support/engineer/requests/:id/respond { decision, response }
// The engineer accepts / rejects (or changes his answer before the
// manager confirms). The requester is emailed at once; the request
// then waits for the manager's confirmation.
exports.engineerRespond = async (req, res) => {
  try {
    const row = await ProjectSupportRequest.findByPk(req.params.id);
    if (!row) return res.status(404).json({ message: 'Not found' });
    const decision = String(req.body?.decision || '').toLowerCase();
    if (!['approved', 'rejected'].includes(decision)) {
      return res.status(400).json({ message: 'decision must be approved or rejected', messageAr: 'اختر القبول أو الرفض' });
    }
    const response = String(req.body?.response || '').trim().slice(0, 5000);
    if (response.length < 3) {
      return res.status(400).json({ message: 'A response is required', messageAr: decision === 'approved' ? 'اكتب ملاحظاتك — تصل لمقدم الطلب بالبريد' : 'اكتب سبب الرفض — يصل لمقدم الطلب بالبريد' });
    }
    if (![...ENGINEER_OPEN, 'review'].includes(row.approvalStatus)) {
      return res.status(409).json({ message: 'Already decided by the manager', messageAr: 'أكّد المدير القرار النهائي لهذا الطلب' });
    }
    if (row.source === 'consultation') {
      return res.status(409).json({ message: 'Converted from a consultation', messageAr: 'هذا المشروع حوّلته من استشارة — القرار الآن للمدير' });
    }
    // Saving the same answer again does not email the requester twice.
    const unchanged = row.approvalStatus === 'review' && row.engineerDecision === decision && row.engineerResponse === response;
    await row.update({
      approvalStatus: 'review',
      engineerDecision: decision,
      engineerResponse: response,
      engineerName: req.employee.name,
      engineerEmployeeId: req.employee.employeeId,
      engineerDecidedAt: new Date(),
      approvalToken: null
    });
    let emailed = false;
    if (!unchanged && row.email) {
      const m = _buildEngineerDecisionEmail({ row, accepted: decision === 'approved', response, engineerName: req.employee.name });
      emailed = canMail(row.email) ? await _sendMail(row.email, m.subject, m.html, m.text) : false;
      if (emailed) await row.update({ engineerEmailAt: new Date() });
    }
    Notification.create({
      audience: 'manager',
      type: 'psr_review',
      tone: decision === 'approved' ? 'good' : 'bad',
      actorName: req.employee.name,
      title: `${req.employee.name} ${decision === 'approved' ? 'قبل' : 'رفض'} طلب الدعم ${formatRequestNumber(row.requestNumber)}: ${row.projectTitle || _fullName(row)}`,
      body: 'بانتظار تأكيدك من «طلبات دعم المشاريع».'
    }).catch(() => {});
    const j = row.toJSON(); delete j.files;
    res.json({
      messageAr: `${decision === 'approved' ? 'قُبل الطلب' : 'رُفض الطلب'} وأُحيل للمدير للتأكيد${unchanged || emailed ? '' : ' — تعذّر إرسال البريد لمقدم الطلب'}`,
      emailed,
      row: j
    });
  } catch (err) {
    console.error('psr engineerRespond:', err);
    res.status(500).json({ message: 'Server error', messageAr: 'تعذّر حفظ القرار' });
  }
};

// POST /project-support/:id/confirm { decision, response } — the manager
// confirms the engineer's decision or reverses it. A confirmed acceptance
// sends the final approval email; a confirmed rejection sends nothing more
// (the requester already has the reason); a reversal must carry a reply,
// which is emailed.
exports.managerConfirm = async (req, res) => {
  try {
    const row = await ProjectSupportRequest.findByPk(req.params.id);
    if (!row) return res.status(404).json({ message: 'Not found' });
    if (row.approvalStatus !== 'review') {
      return res.status(409).json({ message: 'Nothing to confirm', messageAr: ENGINEER_OPEN.includes(row.approvalStatus) ? 'لم يراجع المهندس الطلب بعد' : 'تم تأكيد هذا الطلب مسبقًا' });
    }
    const decision = String(req.body?.decision || '').toLowerCase();
    if (!['approved', 'rejected'].includes(decision)) {
      return res.status(400).json({ message: 'decision must be approved or rejected', messageAr: 'اختر القبول أو الرفض' });
    }
    const response = String(req.body?.response || '').trim().slice(0, 5000) || null;
    const reversed = decision !== row.engineerDecision;
    if (reversed && !response) {
      return res.status(400).json({ message: 'A reply is required when reversing', messageAr: 'قرارك يخالف قرار المهندس — اكتب الرد الذي يصل لمقدم الطلب' });
    }
    const managerName = req.admin?.fullName || req.admin?.username || DEFAULT_MANAGER_NAME;
    await row.update({
      approvalStatus: decision,
      approvedAt: decision === 'approved' ? new Date() : null,
      rejectedAt: decision === 'rejected' ? new Date() : null,
      managerResponse: response,
      managerName,
      decidedByRole: 'manager'
    });
    let emailed = false;
    if (decision === 'approved' || reversed) {
      emailed = canMail(row.email) ? await _sendUserDecisionEmail(row, { accepted: decision === 'approved', response }) : false;
    }
    markArchiveDecided({ type: 'project_support', sourceId: row.requestId, status: decision, managerName });
    const j = row.toJSON(); delete j.files;
    const noMail = ' — تعذّر إرسال البريد لمقدم الطلب';
    res.json({
      messageAr: reversed
        ? `غُيّر القرار إلى ${decision === 'approved' ? 'القبول' : 'الرفض'}${emailed ? ' وأُبلغ مقدم الطلب' : noMail}`
        : decision === 'approved' ? `أُكّد القبول${emailed ? ' وأُرسل الاعتماد النهائي لمقدم الطلب' : noMail}` : 'أُكّد الرفض (أُبلغ مقدم الطلب بالسبب سابقًا)',
      reversed,
      emailed,
      row: j
    });
  } catch (err) {
    console.error('psr managerConfirm:', err);
    res.status(500).json({ message: 'Server error', messageAr: 'تعذّر حفظ التأكيد' });
  }
};

// ─────────────── A patent consultation turned into a project ───────────────

// After a consultation the engineer turns the idea into a project to
// execute. It becomes a support request already accepted by him (stage
// 'review'), so it goes straight to the manager: he confirms it (the
// beneficiary gets the approval email) and assigns it to an employee, then
// the usual steps follow (plan, follow-up, handover). Called by
// consultationController.toProject inside its checks.
exports.createFromConsultation = async ({ c, engineer, projectTitle, description, supportTypes, note, ref }) => {
  const parts = String(c.name || '').trim().split(/\s+/);
  const q = await quota.quotaFor({ nationalId: c.nationalId, phoneNumber: c.phone }).catch(() => null);
  const requestNumber = await _assignNextNumber();
  const row = await ProjectSupportRequest.create({
    requestNumber,
    firstName: parts[0] || c.name,
    lastName: parts.slice(1).join(' ') || null,
    nationalId: quota.digits(c.nationalId) || String(c.nationalId || '').trim(),
    phoneNumber: String(c.phone || '').trim(),
    email: String(c.email || '').trim(),
    projectTitle,
    supportTypes: _normSupportTypes(supportTypes).length ? _normSupportTypes(supportTypes) : ['tech'],
    description,
    files: [],
    withCode: false,
    participationAck: false,
    source: 'consultation',
    sourceConsultationId: c.consultationId,
    sourceRef: ref,
    approvalStatus: 'review',
    engineerDecision: 'approved',
    engineerResponse: note,
    engineerName: engineer.name,
    engineerEmployeeId: engineer.employeeId,
    engineerDecidedAt: new Date()
  });
  const no = formatRequestNumber(row.requestNumber);
  Notification.bulkCreate([
    { audience: 'manager', tone: 'good', title: `💡 ${engineer.name} حوّل فكرة الاستشارة ${ref} إلى التنفيذ — ${no}: ${projectTitle}`, body: 'راجع ملاحظاته وأكّد القبول، ثم أسند المشروع لموظف من «طلبات دعم المشاريع».' },
    { audience: 'pm', tone: 'info', title: `💡 فكرة من استشارة براءات الاختراع ${ref} حُوّلت للتنفيذ — ${no}: ${projectTitle}`, body: 'بانتظار تأكيد المدير وإسنادها لموظف.' }
  ].map(n => ({ ...n, type: 'psr_review', actorName: engineer.name }))).catch(() => {});
  return { row, no, overQuota: !!(q && q.left <= 0) };
};

// ─────────────── Public token flow (manager email link) ───────────────

exports.publicGetByToken = async (req, res) => {
  try {
    const token = req.params.token;
    if (!token || !_UUID_RE.test(token)) return res.status(404).json({ message: 'Not found' });
    const row = await ProjectSupportRequest.findOne({ where: { approvalToken: token } });
    if (!row) return res.status(404).json({ message: 'Not found' });
    // Return metadata WITHOUT the full file blobs — the manager page
    // shows file name / size / type and offers per-file download via
    // /public/project-support/:token/file/:index.
    const j = row.toJSON();
    j.files = (j.files || []).map((f, i) => ({
      index: i,
      fileName: f.fileName,
      fileType: f.fileType,
      fileSize: f.fileSize
    }));
    res.json(j);
  } catch (err) {
    console.error('psr publicGetByToken:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.publicDownloadFile = async (req, res) => {
  try {
    const token = req.params.token;
    if (!token || !_UUID_RE.test(token)) return res.status(404).json({ message: 'Not found' });
    const row = await ProjectSupportRequest.findOne({ where: { approvalToken: token } });
    if (!row) return res.status(404).json({ message: 'Not found' });
    const idx = parseInt(req.params.index, 10);
    const file = Array.isArray(row.files) ? row.files[idx] : null;
    if (!file || !file.fileData) return res.status(404).json({ message: 'File not found' });
    res.json({
      fileName: file.fileName,
      fileType: file.fileType,
      fileSize: file.fileSize,
      fileData: file.fileData
    });
  } catch (err) {
    console.error('psr publicDownloadFile:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.publicDecide = async (req, res) => {
  try {
    const token = req.params.token;
    if (!token || !_UUID_RE.test(token)) return res.status(404).json({ message: 'Not found' });
    const row = await ProjectSupportRequest.findOne({ where: { approvalToken: token } });
    if (!row) return res.status(404).json({ message: 'Not found' });

    const decision = String(req.body?.decision || '').trim();
    if (decision !== 'approve' && decision !== 'reject') {
      return res.status(400).json({ message: 'decision must be approve or reject' });
    }
    const response = req.body?.response ? String(req.body.response).trim() : null;
    const managerName = req.body?.managerName
      ? String(req.body.managerName).trim()
      : (row.managerName || DEFAULT_MANAGER_NAME);

    if (decision === 'approve') {
      if (row.approvalStatus === 'approved') return res.json({ message: 'Already approved', row });
      await row.update({
        approvalStatus: 'approved',
        approvedAt: new Date(),
        rejectedAt: null,
        managerResponse: response,
        managerName
      });
    } else {
      await row.update({
        approvalStatus: 'rejected',
        rejectedAt: new Date(),
        approvedAt: null,
        managerResponse: response,
        managerName
      });
    }
    await row.update({ approvalToken: null });

    _sendUserDecisionEmail(row, { accepted: decision === 'approve', response }).catch(() => {});
    markArchiveDecided({
      type: 'project_support',
      sourceId: row.requestId,
      status: decision === 'approve' ? 'approved' : 'rejected',
      managerName
    });

    res.json({ message: decision === 'approve' ? 'Approved' : 'Rejected', row });
  } catch (err) {
    console.error('psr publicDecide:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// ─────────────── Project manager (employee login) ───────────────
// Same list / detail / file as the admin panel (exports.list / get /
// downloadFile), behind employeeAuth + requirePM in the routes.

// ─────────────── Admin: manual re-notify ───────────────

// POST /project-support/:id/notify-user — admin sends the user a
// follow-up email with their own message. Only allowed after the
// manager has decided.
exports.notifyUser = async (req, res) => {
  try {
    const row = await ProjectSupportRequest.findByPk(req.params.id);
    if (!row) return res.status(404).json({ message: 'Not found' });
    if (row.approvalStatus !== 'approved' && row.approvalStatus !== 'rejected') {
      return res.status(409).json({
        message: 'Manager decision required first',
        messageAr: 'يجب الحصول على قرار المدير أولاً'
      });
    }
    const response = req.body?.response ? String(req.body.response).trim() : row.managerResponse;
    const ok = await _sendUserDecisionEmail(row, {
      accepted: row.approvalStatus === 'approved',
      response
    });
    res.json({ message: ok ? 'User notified' : 'Send failed', emailSent: ok });
  } catch (err) {
    console.error('psr notifyUser:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

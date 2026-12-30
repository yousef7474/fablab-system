// The 3-day review window («مهلة 3 أيام»): a registration that reaches a
// section, and a patent consultation that reaches the consultant, wait for
// their decision; left pending, the platform accepts them on its own —
// after a reminder that gives them a last chance to review it first.
//
//   deadline   3 days after the booking, and at least 3 hours before the
//              appointment (a booking made at short notice gets a short
//              window, never under 2 hours unless the time itself is
//              nearer — then 30 minutes before it). Never accepted once
//              the appointment's time has come: left for the employee.
//   reminder   once, at most 24 hours before the deadline (halfway through
//              a shorter window): an email to the section's employees /
//              the consultant.
//   accepted   the same as a manual acceptance (status, the beneficiary's
//              email, the online meeting), recorded as «قبول تلقائي», with
//              an email to the section and the manager's feed.
//
// Runs every 15 minutes. AUTO_ACCEPT=off turns it off (local tests).
const { Op } = require('sequelize');
const sgMail = require('@sendgrid/mail');

const H = 3600e3;
const WINDOW = 72 * H;
const BY_NAME = 'قبول تلقائي (لم يُراجع خلال 3 أيام)';
const lazy = () => require('../models');

// Riyadh wall time "YYYY-MM-DD" + "HH:MM" → Date.
const riyadh = (date, time) => {
  if (!date) return null;
  const t = /^(\d{1,2}):(\d{2})/.exec(String(time || '')) ? String(time).slice(0, 5).padStart(5, '0') : '00:00';
  const d = new Date(`${String(date).slice(0, 10)}T${t}:00+03:00`);
  return Number.isNaN(d.getTime()) ? null : d;
};

// When a pending request is accepted on its own, and when the reminder goes.
const windowOf = (createdAt, startsAt) => {
  const created = new Date(createdAt).getTime();
  const start = startsAt ? new Date(startsAt).getTime() : null;
  let deadline = created + WINDOW;
  if (start != null) {
    deadline = Math.min(deadline, start - 3 * H);
    if (deadline < created + 2 * H) deadline = Math.min(created + 2 * H, start - 0.5 * H);
  }
  const remindAt = deadline - Math.min(24 * H, Math.max(0, (deadline - created) / 2));
  return { deadline: new Date(deadline), remindAt: new Date(remindAt), start: start != null ? new Date(start) : null };
};

const regStart = (r) => riyadh(r.appointmentDate, r.appointmentTime)
  || riyadh(r.visitDate, r.visitStartTime) || riyadh(r.startDate, r.startTime);

const fmtWhen = (d) => (d ? new Date(d).toLocaleString('ar-SA-u-nu-latn', { timeZone: 'Asia/Riyadh', weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }) : '—');
const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const site = () => String(process.env.CLIENT_URL || 'https://fablabsahsa.com').replace(/\/+$/, '');

const send = async (to, subject, title, bodyHtml, link, linkText) => {
  const { canMail } = require('./onlineMeetingEmail');
  const list = [...new Set((to || []).filter(canMail))];
  if (!list.length || !process.env.SENDGRID_API_KEY || !process.env.SENDGRID_FROM_EMAIL) return false;
  try {
    sgMail.setApiKey(process.env.SENDGRID_API_KEY);
    await sgMail.send({
      to: list, isMultiple: list.length > 1,
      from: { email: process.env.SENDGRID_FROM_EMAIL, name: process.env.SENDGRID_FROM_NAME || 'FABLAB Al-Ahsa' },
      subject,
      html: `<div dir="rtl" style="font-family:'Segoe UI',Tahoma,Arial,sans-serif;background:#f4f6fb;padding:24px;color:#0f172a"><div style="max-width:620px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden">
        <div style="background:linear-gradient(135deg,#b45309,#1c1917);color:#fff;padding:18px 22px"><div style="font-size:12px;opacity:.85">FABLAB الأحساء · مهلة المراجعة</div><div style="font-size:18px;font-weight:800;margin-top:4px">${esc(title)}</div></div>
        <div style="padding:18px 22px;font-size:14px;line-height:1.85">${bodyHtml}
          <p style="margin:18px 0 4px"><a href="${link}" style="display:inline-block;background:#b45309;color:#fff;text-decoration:none;padding:10px 20px;border-radius:10px;font-weight:700">${esc(linkText)}</a></p>
        </div></div></div>`
    });
    return true;
  } catch (e) {
    console.error('auto-accept email failed:', e?.response?.body?.errors?.[0]?.message || e.message);
    return false;
  }
};

const notifyManager = async (title, body) => {
  try { await lazy().Notification.create({ audience: 'manager', type: 'auto_accepted', tone: 'warn', title: String(title).slice(0, 300), body: body || null, actorName: 'المنصة' }); } catch { /* feed only */ }
};

// ─────────────── Registrations (by section) ───────────────

const sectionStaffEmails = async (section) => {
  const { Employee } = lazy();
  const all = await Employee.findAll({ where: { isActive: true }, attributes: ['email', 'section', 'sections'], raw: true });
  return all.filter(e => e.section === section || (Array.isArray(e.sections) && e.sections.includes(section))).map(e => e.email);
};
const regWho = (r) => r.user?.name || [r.user?.firstName, r.user?.lastName].filter(Boolean).join(' ') || 'مستفيد';
const regWhat = (r) => (Array.isArray(r.requiredServices) ? r.requiredServices.join('، ') : '') || r.serviceType || 'تسجيل';

const remindRegistration = async (r, w) => {
  const { sectionAr } = require('./borrowingFlowMail');
  await r.update({ autoReminderAt: new Date() });
  await send(await sectionStaffEmails(r.fablabSection),
    `⏳ تذكير: طلب ${r.registrationId} يُقبل تلقائيًا ${fmtWhen(w.deadline)}`,
    'طلب تسجيل بانتظار مراجعتك',
    `<p>طلب التسجيل <b>${esc(r.registrationId)}</b> من <b>${esc(regWho(r))}</b> في قسم ${esc(sectionAr(r.fablabSection))} (${esc(regWhat(r))}) ما زال قيد المعالجة.</p>
     <p>الموعد المطلوب: <b>${esc(fmtWhen(w.start))}</b></p>
     <p>إن لم يُتخذ عليه إجراء يقبله النظام تلقائيًا <b>${esc(fmtWhen(w.deadline))}</b> — راجعه قبلها واقبله أو ارفضه مع ذكر السبب.</p>`,
    `${site()}/employee/dashboard`, 'افتح طلبات التسجيل');
};

const acceptRegistration = async (r) => {
  const { sectionAr } = require('./borrowingFlowMail');
  const now = new Date();
  // Only if still pending (an employee may have just decided it).
  const [n] = await lazy().Registration.update(
    { status: 'approved', approvedBy: BY_NAME, approvedAt: now, decidedBy: BY_NAME, decidedAt: now, autoAccepted: true,
      approvalReason: 'قبلته المنصة تلقائيًا لانقضاء مهلة المراجعة (3 أيام) دون قرار من القسم.' },
    { where: { registrationId: r.registrationId, status: 'pending' } }
  );
  if (!n) return false;
  await r.reload({ include: [{ model: lazy().User, as: 'user' }] });
  require('./registrationMeeting').syncStatus(r).catch(e => console.error('auto-accept meeting sync:', e.message));
  if (r.user?.email) {
    try {
      const { sendStatusUpdateEmail } = require('./emailService');
      await sendStatusUpdateEmail(r.user.email, regWho(r), r.registrationId, 'approved', {
        appointmentDate: r.appointmentDate || r.visitDate || r.startDate,
        appointmentTime: r.appointmentTime || r.visitStartTime || r.startTime,
        appointmentDuration: r.appointmentDuration, fablabSection: r.fablabSection,
        isStatusChange: true, previousStatus: 'pending',
        requiredServices: r.requiredServices, otherServiceDetails: r.otherServiceDetails
      });
    } catch (e) { console.error('auto-accept beneficiary email failed:', e.message); }
  }
  await send(await sectionStaffEmails(r.fablabSection),
    `✅ قُبل طلب ${r.registrationId} تلقائيًا`,
    'قبلت المنصة طلب تسجيل تلقائيًا',
    `<p>لم يُراجع طلب التسجيل <b>${esc(r.registrationId)}</b> من <b>${esc(regWho(r))}</b> في قسم ${esc(sectionAr(r.fablabSection))} خلال مهلة المراجعة، فقبلته المنصة وأُبلغ المستفيد.</p>
     <p>الموعد: <b>${esc(fmtWhen(regStart(r)))}</b></p>`,
    `${site()}/employee/dashboard`, 'افتح طلبات التسجيل');
  await notifyManager(`قُبل تلقائيًا: ${r.registrationId} — ${regWho(r)} (${sectionAr(r.fablabSection)})`, 'لم يُراجعه القسم خلال مهلة 3 أيام');
  return true;
};

// ─────────────── Patent consultations (the consultant) ───────────────

const remindConsultation = async (c, w) => {
  const { Employee } = lazy();
  const { fmtNo } = require('./consultationEmail');
  await c.update({ autoReminderAt: new Date() });
  const emp = c.consultantEmployeeId ? await Employee.findByPk(c.consultantEmployeeId, { attributes: ['email'] }) : null;
  await send([emp?.email],
    `⏳ تذكير: الاستشارة ${fmtNo(c.consultationNumber)} تُقبل تلقائيًا ${fmtWhen(w.deadline)}`,
    'طلب استشارة بانتظار مراجعتك',
    `<p>طلب الاستشارة <b>${esc(fmtNo(c.consultationNumber))}</b> من <b>${esc(c.name)}</b> — «${esc(c.ideaTitle)}» ما زال قيد المعالجة.</p>
     <p>الموعد: <b>${esc(fmtWhen(c.startsAt))}</b> (${c.requestedMode === 'remote' ? 'عن بُعد' : 'حضوري'})</p>
     <p>إن لم يُتخذ عليه إجراء يقبله النظام تلقائيًا <b>${esc(fmtWhen(w.deadline))}</b> — راجعه قبلها.</p>`,
    `${site()}/employee/dashboard`, 'افتح الاستشارات');
};

const acceptConsultationAuto = async (c) => {
  const { Consultation, Employee } = lazy();
  const { fmtNo } = require('./consultationEmail');
  const fresh = await Consultation.findByPk(c.consultationId);
  if (!fresh || fresh.status !== 'pending' || new Date(fresh.startsAt).getTime() <= Date.now()) return false;
  await require('../controllers/consultationController').acceptConsultation(fresh, {
    mode: fresh.requestedMode, by: { type: 'system', id: null, name: BY_NAME }, extra: { autoAccepted: true }
  });
  const emp = fresh.consultantEmployeeId ? await Employee.findByPk(fresh.consultantEmployeeId, { attributes: ['email'] }) : null;
  await send([emp?.email],
    `✅ قُبلت الاستشارة ${fmtNo(fresh.consultationNumber)} تلقائيًا`,
    'قبلت المنصة طلب استشارة تلقائيًا',
    `<p>لم يُراجع طلب الاستشارة <b>${esc(fmtNo(fresh.consultationNumber))}</b> من <b>${esc(fresh.name)}</b> خلال مهلة المراجعة، فقبلته المنصة وأُبلغ المستفيد${fresh.requestedMode === 'remote' ? ' وجُدول الاجتماع عن بُعد' : ''}.</p>
     <p>الموعد: <b>${esc(fmtWhen(fresh.startsAt))}</b></p>`,
    `${site()}/employee/dashboard`, 'افتح الاستشارات');
  await notifyManager(`قُبلت تلقائيًا: الاستشارة ${fmtNo(fresh.consultationNumber)} — ${fresh.name}`, 'لم يُراجعها المستشار خلال مهلة 3 أيام');
  return true;
};

// ─────────────── The run ───────────────

let running = false;
// `only` ({ registrationIds, consultationIds }) limits a run (tests).
const runAutoAccept = async (now = new Date(), only = null) => {
  if (running) return { skipped: true };
  running = true;
  const out = { reminded: 0, accepted: 0 };
  try {
    const { Registration, User, Consultation } = lazy();
    const regs = await Registration.findAll({
      where: { status: 'pending', fablabSection: { [Op.ne]: null }, ...(only ? { registrationId: only.registrationIds || [] } : {}) },
      include: [{ model: User, as: 'user', attributes: ['userId', 'name', 'firstName', 'lastName', 'email', 'applicationType'] }]
    });
    for (const r of regs) {
      try {
        const w = windowOf(r.createdAt, regStart(r));
        if (w.start && w.start <= now) continue; // its time came: the employee decides
        if (now >= w.deadline) { if (await acceptRegistration(r)) out.accepted++; }
        else if (now >= w.remindAt && !r.autoReminderAt) { await remindRegistration(r, w); out.reminded++; }
      } catch (e) { console.error(`auto-accept ${r.registrationId}:`, e.message); }
    }
    const cons = await Consultation.findAll({ where: { status: 'pending', startsAt: { [Op.gt]: now }, ...(only ? { consultationId: only.consultationIds || [] } : {}) } });
    for (const c of cons) {
      try {
        const w = windowOf(c.createdAt, c.startsAt);
        if (now >= w.deadline) { if (await acceptConsultationAuto(c)) out.accepted++; }
        else if (now >= w.remindAt && !c.autoReminderAt) { await remindConsultation(c, w); out.reminded++; }
      } catch (e) { console.error(`auto-accept consultation ${c.consultationNumber}:`, e.message); }
    }
    if (out.reminded || out.accepted) console.log(`⏳ Review window: ${out.reminded} reminder(s), ${out.accepted} auto-accepted`);
  } catch (e) {
    console.error('auto-accept run failed:', e.message);
  } finally {
    running = false;
  }
  return out;
};

const startAutoAcceptScheduler = () => {
  if (String(process.env.AUTO_ACCEPT || '').toLowerCase() === 'off') return;
  setTimeout(() => runAutoAccept(), 2 * 60e3);
  setInterval(() => runAutoAccept(), 15 * 60e3);
};

module.exports = { startAutoAcceptScheduler, runAutoAccept, windowOf, regStart, BY_NAME };

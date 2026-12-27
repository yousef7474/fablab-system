const { Op } = require('sequelize');
const { Registration, User, Consultation } = require('../models');
const { fmtNo } = require('../utils/consultationEmail');

// «سجل طلبات المستفيدين والاستشارات» — read-only, for the manager (المدير)
// and the project manager (إدارة المشاريع): every beneficiary registration
// and patent consultation with its decision — who decided, when, and the
// rejection reason the employee wrote (until now only on the employee's own
// page). The admin has the same in its registrations / consultations tabs.
const PAGE = 40;
const REG_STATUS = ['pending', 'approved', 'rejected', 'on-hold'];
const CON_STATUS = ['pending', 'accepted', 'rejected', 'cancelled'];
const like = (q) => ({ [Op.iLike]: `%${String(q).replace(/[%_\\]/g, '\\$&')}%` });
const fullName = (u) => (u ? (u.firstName && u.lastName ? `${u.firstName} ${u.lastName}` : (u.name || '')).trim() : '');

const counts = async (Model, col, statuses, where) => {
  const rows = await Model.findAll({ where, attributes: [col, [Model.sequelize.fn('COUNT', '*'), 'n']], group: [col], raw: true });
  const out = { all: 0 };
  statuses.forEach(s => { out[s] = 0; });
  rows.forEach(r => { out[r[col]] = Number(r.n) || 0; out.all += Number(r.n) || 0; });
  return out;
};

const registrations = async ({ status, q, page }) => {
  const base = {};
  if (q) {
    const users = await User.findAll({
      where: { [Op.or]: [{ name: like(q) }, { firstName: like(q) }, { lastName: like(q) }, { userId: like(q) }] },
      attributes: ['userId'], limit: 500, raw: true
    });
    base[Op.or] = [{ registrationId: like(q) }, { userId: { [Op.in]: users.map(u => u.userId) } }];
  }
  const where = { ...base, ...(REG_STATUS.includes(status) ? { status } : {}) };
  const rows = await Registration.findAll({
    where,
    attributes: ['registrationId', 'userId', 'fablabSection', 'requiredServices', 'otherServiceDetails', 'appointmentDate', 'appointmentTime',
      'visitDate', 'startDate', 'status', 'rejectionReason', 'adminNotes', 'approvedBy', 'approvedAt', 'decidedBy', 'decidedAt', 'onlineMeetingId', 'createdAt', 'updatedAt'],
    include: [{ model: User, as: 'user', attributes: ['firstName', 'lastName', 'name', 'applicationType'] }],
    order: [['updatedAt', 'DESC']],
    limit: PAGE + 1,
    offset: page * PAGE
  });
  return {
    counts: await counts(Registration, 'status', REG_STATUS, base),
    more: rows.length > PAGE,
    rows: rows.slice(0, PAGE).map(r => ({
      id: r.registrationId,
      no: r.registrationId,
      userId: r.userId,
      name: fullName(r.user) || '—',
      applicationType: r.user?.applicationType || null,
      section: r.fablabSection,
      services: Array.isArray(r.requiredServices) ? r.requiredServices : [],
      date: r.appointmentDate || r.visitDate || r.startDate || null,
      time: r.appointmentTime ? String(r.appointmentTime).slice(0, 5) : null,
      status: r.status,
      reason: r.rejectionReason || null,
      note: r.adminNotes || null,
      decidedBy: r.decidedBy || (r.status === 'approved' ? r.approvedBy : null) || null,
      decidedAt: r.decidedAt || (r.status === 'approved' ? r.approvedAt : null) || null,
      meeting: !!r.onlineMeetingId,
      createdAt: r.createdAt
    }))
  };
};

const consultations = async ({ status, q, page }) => {
  const base = {};
  if (q) {
    const n = parseInt(String(q).replace(/\D/g, ''), 10);
    base[Op.or] = [{ name: like(q) }, { ideaTitle: like(q) }, { consultantName: like(q) }, { userId: like(q) }, ...(n ? [{ consultationNumber: n }] : [])];
  }
  const where = { ...base, ...(CON_STATUS.includes(status) ? { status } : {}) };
  const rows = await Consultation.findAll({
    where,
    attributes: ['consultationId', 'consultationNumber', 'consultantName', 'userId', 'name', 'topic', 'ideaTitle', 'requestedMode', 'mode',
      'date', 'startTime', 'status', 'note', 'reason', 'decidedAt', 'decidedByType', 'decidedByName', 'checkInAt', 'createdAt', 'updatedAt'],
    order: [['updatedAt', 'DESC']],
    limit: PAGE + 1,
    offset: page * PAGE
  });
  return {
    counts: await counts(Consultation, 'status', CON_STATUS, base),
    more: rows.length > PAGE,
    rows: rows.slice(0, PAGE).map(c => ({
      id: c.consultationId,
      no: c.consultationNumber ? fmtNo(c.consultationNumber) : '—',
      userId: c.userId,
      name: c.name,
      consultant: c.consultantName,
      topic: c.topic,
      idea: c.ideaTitle,
      mode: c.mode,
      requestedMode: c.requestedMode,
      date: c.date,
      time: c.startTime,
      status: c.status,
      reason: c.reason || null,
      note: c.note || null,
      decidedBy: c.decidedByName || null,
      decidedByAdmin: c.decidedByType === 'admin',
      decidedAt: c.decidedAt,
      attended: !!c.checkInAt,
      createdAt: c.createdAt
    }))
  };
};

exports.list = async (req, res) => {
  try {
    const kind = req.query.kind === 'consultations' ? 'consultations' : 'registrations';
    const opts = {
      status: String(req.query.status || ''),
      q: String(req.query.q || '').trim().slice(0, 80),
      page: Math.max(0, Math.min(500, parseInt(req.query.page, 10) || 0))
    };
    res.json({ kind, ...(kind === 'consultations' ? await consultations(opts) : await registrations(opts)) });
  } catch (err) {
    console.error('decision log:', err);
    res.status(500).json({ message: 'Server error', messageAr: 'تعذّر تحميل السجل' });
  }
};

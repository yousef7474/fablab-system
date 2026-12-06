// Beneficiary attendance at the unified attendance station.
//
// A beneficiary's printed FabLab card carries their member ID (U#00001)
// in its QR. Scanning it here:
//   - finds the user,
//   - finds their APPROVED appointment for TODAY (Registration.appointmentDate
//     or visitDate = today; the one closest to now if several),
//   - checks them in (or out on a later scan), same lifecycle as the
//     workshop students: check-in → 15 min cooldown → check-out → done.
// Entry is strict: with no approved appointment today the scan is refused
// (403) and nothing is recorded. Someone already checked in can always
// check out.

const { Op } = require('sequelize');
const { User, Registration, BeneficiaryAttendance } = require('../models');
const { requireRole } = require('../utils/qrPayload');

const CHECKOUT_COOLDOWN_MS = 15 * 60 * 1000;

const _riyadhParts = (d = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Riyadh', hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit'
  }).formatToParts(d);
  const get = (t) => parts.find(p => p.type === t)?.value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, minutes: (Number(get('hour')) % 24) * 60 + Number(get('minute')) };
};

const _todayStrRiyadh = () => _riyadhParts().date;

const _timeToMinutes = (t) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t || ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

const _userName = (u) => {
  if (!u) return '';
  const full = `${u.firstName || ''} ${u.lastName || ''}`.trim();
  return full || u.name || u.entityName || u.visitingEntity || '';
};

// Card codes we accept (after the FL:BEN: prefix, if any, is stripped):
//   U#00001 / u#00001   member ID as printed on the card
//   10-digit national ID
//   00001 / 1           bare member number (scanner dropped the "U#")
const _resolveUserByCode = async (id) => {
  const code = String(id || '').trim();
  if (!code) return null;

  const memberMatch = /^u#?(\d{1,7})$/i.exec(code);
  if (memberMatch) {
    const userId = `U#${memberMatch[1].padStart(5, '0')}`;
    const u = await User.findByPk(userId);
    if (u) return u;
  }

  const byNationalId = await User.findOne({ where: { nationalId: code } });
  if (byNationalId) return byNationalId;

  if (/^\d{1,6}$/.test(code)) {
    return User.findByPk(`U#${code.padStart(5, '0')}`);
  }
  return null;
};

// Today's APPROVED appointment for a user, or null. Entry is strict: only
// an approved registration for today lets a beneficiary in.
const _todaysAppointment = async (userId, date) => {
  const regs = await Registration.findAll({
    where: {
      userId,
      status: 'approved',
      [Op.or]: [{ appointmentDate: date }, { visitDate: date }]
    }
  });
  if (regs.length === 0) return null;
  const nowMin = _riyadhParts().minutes;
  const startMin = (r) => _timeToMinutes(r.appointmentTime || r.visitStartTime);
  regs.sort((a, b) => {
    const aa = a.status === 'approved' ? 0 : 1;
    const bb = b.status === 'approved' ? 0 : 1;
    if (aa !== bb) return aa - bb;
    const da = startMin(a) == null ? 1e6 : Math.abs(startMin(a) - nowMin);
    const db = startMin(b) == null ? 1e6 : Math.abs(startMin(b) - nowMin);
    return da - db;
  });
  return regs[0];
};

const _appointmentJson = (reg, record) => {
  if (reg) {
    return {
      registrationId: reg.registrationId,
      section: reg.fablabSection,
      date: reg.appointmentDate || reg.visitDate,
      time: reg.appointmentTime || reg.visitStartTime || null,
      endTime: reg.visitEndTime || null,
      duration: reg.appointmentDuration || null,
      status: reg.status,
      services: Array.isArray(reg.requiredServices) ? reg.requiredServices : []
    };
  }
  // Fall back to the snapshot on the attendance row (registration may have
  // been deleted since check-in).
  if (record?.registrationId) {
    return {
      registrationId: record.registrationId,
      section: record.section,
      date: record.date,
      time: record.appointmentTime,
      endTime: null,
      duration: record.appointmentDuration,
      status: null,
      services: []
    };
  }
  return null;
};

const _beneficiaryJson = (u) => ({
  userId: u.userId,
  name: _userName(u),
  phone: u.phoneNumber || '',
  nationalId: u.nationalId || '',
  applicationType: u.applicationType
});

const _recordJson = (r) => r
  ? { date: r.date, checkInAt: r.checkInAt, checkOutAt: r.checkOutAt || null }
  : null;

// POST /api/beneficiaries/attendance/scan — body { code }
exports.scanAttendance = async (req, res) => {
  try {
    const check = requireRole(req.body?.code, 'BEN');
    if (!check.ok) return res.status(check.status).json(check.response);

    const user = await _resolveUserByCode(check.id);
    if (!user) {
      return res.status(404).json({
        message: 'No beneficiary matches this card',
        messageAr: 'لم يتم العثور على مستفيد بهذه البطاقة'
      });
    }

    const date = _todayStrRiyadh();
    const now = new Date();
    let record = await BeneficiaryAttendance.findOne({ where: { userId: user.userId, date } });
    let action;
    let reg = null;

    if (!record) {
      reg = await _todaysAppointment(user.userId, date);
      if (!reg) {
        // Strict entry: no approved appointment today → not let in, nothing
        // recorded. Say why (not approved yet vs. nothing booked today).
        const pending = await Registration.findOne({
          where: {
            userId: user.userId,
            status: { [Op.in]: ['pending', 'on-hold'] },
            [Op.or]: [{ appointmentDate: date }, { visitDate: date }]
          }
        });
        return res.status(403).json({
          error: pending ? 'appointment_not_approved' : 'no_appointment_today',
          message: pending
            ? "Today's appointment is not approved yet — entry not allowed"
            : 'No appointment today — entry not allowed',
          messageAr: pending
            ? 'موعد اليوم لم تتم الموافقة عليه بعد'
            : 'لا يوجد موعد لهذا المستفيد اليوم',
          name: _userName(user),
          userId: user.userId,
          registrationId: pending?.registrationId || null
        });
      }
      record = await BeneficiaryAttendance.create({
        userId: user.userId,
        registrationId: reg?.registrationId || null,
        section: reg?.fablabSection || null,
        appointmentTime: reg ? (reg.appointmentTime || reg.visitStartTime || null) : null,
        appointmentDuration: reg?.appointmentDuration || null,
        date,
        checkInAt: now,
        checkOutAt: null
      });
      action = 'checkin';
    } else {
      if (record.registrationId) reg = await Registration.findByPk(record.registrationId);
      if (!record.checkOutAt) {
        if (now.getTime() - new Date(record.checkInAt).getTime() < CHECKOUT_COOLDOWN_MS) {
          action = 'duplicate';
        } else {
          record.checkOutAt = now;
          await record.save();
          action = 'checkout';
        }
      } else {
        action = 'already_done';
      }
    }

    res.json({
      action,
      beneficiary: _beneficiaryJson(user),
      appointment: _appointmentJson(reg, record),
      record: _recordJson(record),
      ...(action === 'duplicate' ? { message: 'Just checked in — wait 15 minutes before checking out' } : {})
    });
  } catch (err) {
    console.error('beneficiary scanAttendance error:', err);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// GET /api/beneficiaries/attendance/today — grouped by appointment section
exports.todayAttendance = async (req, res) => {
  try {
    const date = _todayStrRiyadh();
    const records = await BeneficiaryAttendance.findAll({
      where: { date },
      include: [{ model: User, as: 'user', required: false }],
      order: [['checkInAt', 'ASC']]
    });

    const groupMap = new Map();
    let checkins = 0;
    let checkouts = 0;
    for (const r of records) {
      const key = r.section || '';
      if (!groupMap.has(key)) groupMap.set(key, { section: r.section || null, students: [] });
      if (r.checkInAt) checkins++;
      if (r.checkOutAt) checkouts++;
      groupMap.get(key).students.push({
        attendanceId: r.attendanceId,
        userId: r.userId,
        name: _userName(r.user) || r.userId,
        phone: r.user?.phoneNumber || '',
        registrationId: r.registrationId,
        appointmentTime: r.appointmentTime,
        checkInAt: r.checkInAt,
        checkOutAt: r.checkOutAt,
        status: r.checkOutAt ? 'checked_out' : 'checked_in'
      });
    }
    // Sections with an appointment first, the "no appointment" group last.
    const groups = Array.from(groupMap.values()).sort((a, b) => (a.section ? 0 : 1) - (b.section ? 0 : 1));
    res.json({ date, groups, stats: { checkins, checkouts } });
  } catch (err) {
    console.error('beneficiary todayAttendance error:', err);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// DELETE /api/beneficiaries/attendance/today — shared "Clear today" button
exports.clearTodayAttendance = async (req, res) => {
  try {
    const date = _todayStrRiyadh();
    const count = await BeneficiaryAttendance.destroy({ where: { date } });
    res.json({ message: 'Today cleared', date, count });
  } catch (err) {
    console.error('beneficiary clearTodayAttendance error:', err);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

exports._userName = _userName;

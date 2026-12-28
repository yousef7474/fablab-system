const { SectionAvailability, Admin } = require('../models');
const { Op } = require('sequelize');

// All FABLAB sections
const ALL_SECTIONS = [
  'Electronics and Programming',
  'CNC Laser',
  'CNC Wood',
  'CNC Metal',
  '3D',
  'Robotic and AI',
  "Kid's Club",
  'Vinyl Cutting',
  'UV Printing and Sticker Making'
];

// Helper: Auto-expire deactivations that have passed their end date
const processExpiredDeactivations = async () => {
  // Get all active deactivations
  const activeDeactivations = await SectionAvailability.findAll({
    where: { isActive: true }
  });

  // Check each one and expire if end date has passed
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  for (const d of activeDeactivations) {
    const endDate = new Date(d.endDate);
    endDate.setHours(23, 59, 59, 999);

    if (endDate < today) {
      await d.update({ isActive: false });
    }
  }
};

// GET /api/sections/availability - Public endpoint for checking all sections status
exports.getAllSectionsStatus = async (req, res) => {
  try {
    // Auto-expire old deactivations
    await processExpiredDeactivations();

    // Get all active deactivations (includes future ones for calendar blocking)
    const allActiveDeactivations = await SectionAvailability.findAll({
      where: {
        isActive: true
      },
      include: [
        { model: Admin, as: 'creator', attributes: ['adminId', 'fullName'] }
      ]
    });

    // Get today's date for determining current availability
    // Riyadh date (the server runs in UTC).
    const todayStr = require('../utils/platformYear').riyadhToday();

    // Filter to only deactivations currently in effect (for isAvailable flag)
    const currentDeactivations = allActiveDeactivations.filter(d => {
      const startStr = String(d.startDate).substring(0, 10);
      const endStr = String(d.endDate).substring(0, 10);
      return startStr <= todayStr && endStr >= todayStr;
    });

    // Create map of current deactivations (for isAvailable)
    const currentDeactivationMap = {};
    currentDeactivations.forEach(d => {
      currentDeactivationMap[d.section] = true;
    });

    // Create map of ALL deactivations by section (for calendar blocking)
    const allDeactivationsMap = {};
    allActiveDeactivations.forEach(d => {
      if (!allDeactivationsMap[d.section]) {
        allDeactivationsMap[d.section] = [];
      }
      allDeactivationsMap[d.section].push({
        availabilityId: d.availabilityId,
        startDate: d.startDate,
        endDate: d.endDate,
        reasonEn: d.reasonEn,
        reasonAr: d.reasonAr,
        createdBy: d.creator?.fullName || d.createdByName
      });
    });

    // Build response with all sections
    const sectionsStatus = ALL_SECTIONS.map(section => {
      const isCurrentlyDeactivated = currentDeactivationMap[section] || false;
      const deactivationPeriods = allDeactivationsMap[section] || [];

      // Get current deactivation info if exists
      const currentDeactivation = deactivationPeriods.find(d => {
        const startStr = String(d.startDate).substring(0, 10);
        const endStr = String(d.endDate).substring(0, 10);
        return startStr <= todayStr && endStr >= todayStr;
      });

      return {
        section,
        isAvailable: !isCurrentlyDeactivated,
        // Include all deactivation periods for calendar blocking
        deactivationPeriods: deactivationPeriods,
        // Include current deactivation details if section is currently unavailable
        ...(currentDeactivation && {
          availabilityId: currentDeactivation.availabilityId,
          reasonEn: currentDeactivation.reasonEn,
          reasonAr: currentDeactivation.reasonAr,
          startDate: currentDeactivation.startDate,
          endDate: currentDeactivation.endDate,
          createdBy: currentDeactivation.createdBy
        })
      };
    });

    res.json(sectionsStatus);
  } catch (error) {
    console.error('Error getting sections status:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// GET /api/sections/availability/history - Admin: Get deactivation history
exports.getDeactivationHistory = async (req, res) => {
  try {
    const { section, includeInactive } = req.query;

    const whereClause = {};
    if (section) whereClause.section = section;
    if (!includeInactive) whereClause.isActive = true;

    const deactivations = await SectionAvailability.findAll({
      where: whereClause,
      include: [
        { model: Admin, as: 'creator', attributes: ['adminId', 'fullName'] },
        { model: Admin, as: 'reactivatedBy', attributes: ['adminId', 'fullName'] }
      ],
      order: [['createdAt', 'DESC']]
    });

    res.json(deactivations);
  } catch (error) {
    console.error('Error getting deactivation history:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// POST /api/sections/availability - Admin: Deactivate a section
exports.deactivateSection = async (req, res) => {
  try {
    const { section, startDate, endDate, reasonEn, reasonAr } = req.body;

    // Validation
    if (!section || !ALL_SECTIONS.includes(section)) {
      return res.status(400).json({
        message: 'Invalid section',
        messageAr: 'قسم غير صالح'
      });
    }

    if (!startDate || !endDate) {
      return res.status(400).json({
        message: 'Start date and end date are required',
        messageAr: 'تاريخ البدء وتاريخ الانتهاء مطلوبان'
      });
    }

    if (new Date(startDate) > new Date(endDate)) {
      return res.status(400).json({
        message: 'End date must be after start date',
        messageAr: 'يجب أن يكون تاريخ الانتهاء بعد تاريخ البدء'
      });
    }

    if (!reasonEn) {
      return res.status(400).json({
        message: 'Reason is required',
        messageAr: 'السبب مطلوب'
      });
    }

    // Check for overlapping active deactivations
    const overlapping = await SectionAvailability.findOne({
      where: {
        section,
        isActive: true,
        [Op.or]: [
          {
            startDate: { [Op.lte]: endDate },
            endDate: { [Op.gte]: startDate }
          }
        ]
      }
    });

    if (overlapping) {
      return res.status(409).json({
        message: 'There is already an active deactivation for this section that overlaps with the specified dates',
        messageAr: 'يوجد بالفعل تعطيل نشط لهذا القسم يتداخل مع التواريخ المحددة'
      });
    }

    // Always set isActive to true when creating a new deactivation
    // The getAllSectionsStatus query will filter by date range to determine actual availability
    // isActive becomes false only when manually reactivated or when auto-expired
    const deactivation = await SectionAvailability.create({
      section,
      startDate,
      endDate,
      reasonEn,
      reasonAr: reasonAr || null,
      isActive: true,
      createdById: req.admin.adminId
    });

    // Fetch with creator info
    const result = await SectionAvailability.findByPk(deactivation.availabilityId, {
      include: [
        { model: Admin, as: 'creator', attributes: ['adminId', 'fullName'] }
      ]
    });

    res.status(201).json({
      message: 'Section deactivated successfully',
      messageAr: 'تم تعطيل القسم بنجاح',
      deactivation: result
    });
  } catch (error) {
    console.error('Error deactivating section:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// PATCH /api/sections/availability/:id/reactivate - Admin: Manually reactivate
exports.reactivateSection = async (req, res) => {
  try {
    const { id } = req.params;

    const deactivation = await SectionAvailability.findByPk(id);

    if (!deactivation) {
      return res.status(404).json({
        message: 'Deactivation record not found',
        messageAr: 'سجل التعطيل غير موجود'
      });
    }

    if (!deactivation.isActive) {
      return res.status(400).json({
        message: 'This deactivation is already inactive',
        messageAr: 'هذا التعطيل غير نشط بالفعل'
      });
    }

    await deactivation.update({
      isActive: false,
      reactivatedAt: new Date(),
      reactivatedById: req.admin.adminId
    });

    // Fetch with relations
    const result = await SectionAvailability.findByPk(id, {
      include: [
        { model: Admin, as: 'creator', attributes: ['adminId', 'fullName'] },
        { model: Admin, as: 'reactivatedBy', attributes: ['adminId', 'fullName'] }
      ]
    });

    res.json({
      message: 'Section reactivated successfully',
      messageAr: 'تم إعادة تفعيل القسم بنجاح',
      deactivation: result
    });
  } catch (error) {
    console.error('Error reactivating section:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// PUT /api/sections/availability/:id - Admin: Update deactivation details
exports.updateDeactivation = async (req, res) => {
  try {
    const { id } = req.params;
    const { startDate, endDate, reasonEn, reasonAr } = req.body;

    const deactivation = await SectionAvailability.findByPk(id);

    if (!deactivation) {
      return res.status(404).json({
        message: 'Deactivation record not found',
        messageAr: 'سجل التعطيل غير موجود'
      });
    }

    // Validate dates if provided
    const newStartDate = startDate || deactivation.startDate;
    const newEndDate = endDate || deactivation.endDate;

    if (new Date(newStartDate) > new Date(newEndDate)) {
      return res.status(400).json({
        message: 'End date must be after start date',
        messageAr: 'يجب أن يكون تاريخ الانتهاء بعد تاريخ البدء'
      });
    }

    // Keep isActive as true unless it was manually reactivated
    // The date range check in getAllSectionsStatus handles actual availability
    const shouldBeActive = !deactivation.reactivatedAt;

    await deactivation.update({
      startDate: startDate !== undefined ? startDate : deactivation.startDate,
      endDate: endDate !== undefined ? endDate : deactivation.endDate,
      reasonEn: reasonEn !== undefined ? reasonEn : deactivation.reasonEn,
      reasonAr: reasonAr !== undefined ? reasonAr : deactivation.reasonAr,
      isActive: shouldBeActive
    });

    // Fetch with relations
    const result = await SectionAvailability.findByPk(id, {
      include: [
        { model: Admin, as: 'creator', attributes: ['adminId', 'fullName'] },
        { model: Admin, as: 'reactivatedBy', attributes: ['adminId', 'fullName'] }
      ]
    });

    res.json({
      message: 'Deactivation updated successfully',
      messageAr: 'تم تحديث التعطيل بنجاح',
      deactivation: result
    });
  } catch (error) {
    console.error('Error updating deactivation:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// DELETE /api/sections/availability/:id - Admin: Delete deactivation record
exports.deleteDeactivation = async (req, res) => {
  try {
    const { id } = req.params;

    const deactivation = await SectionAvailability.findByPk(id);

    if (!deactivation) {
      return res.status(404).json({
        message: 'Deactivation record not found',
        messageAr: 'سجل التعطيل غير موجود'
      });
    }

    await deactivation.destroy();

    res.json({
      message: 'Deactivation deleted successfully',
      messageAr: 'تم حذف التعطيل بنجاح'
    });
  } catch (error) {
    console.error('Error deleting deactivation:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// ─────────────── The section's employees ───────────────
//
// «فترات تعطيل القسم» are managed from the employee dashboard, by the
// employees of each section (the admin settings show them read-only).
//   GET   /api/sections/mine                  my sections' closures
//   POST  /api/sections/mine                  { section, startDate, endDate, reason }
//   PUT   /api/sections/mine/:id              { startDate?, endDate?, reason? }
//   PATCH /api/sections/mine/:id/end          end it now (reopen the section)

const riyadhToday = () => require('../utils/platformYear').riyadhToday();
const mySections = (emp) => (Array.isArray(emp?.sections) && emp.sections.length ? emp.sections : emp?.section ? [emp.section] : [])
  .filter(x => ALL_SECTIONS.includes(x));
const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '').slice(0, 10)) ? String(v).slice(0, 10) : null);
const bad = (res, status, message, messageAr) => res.status(status).json({ message, messageAr });
const sectionAr = (x) => { try { return require('../utils/borrowingFlowMail').sectionAr(x); } catch { return x; } };

const closureView = (d, me) => {
  const today = riyadhToday();
  const from = String(d.startDate).slice(0, 10);
  const to = String(d.endDate).slice(0, 10);
  const state = !d.isActive ? (d.reactivatedAt ? 'cancelled' : 'ended') : from > today ? 'upcoming' : to < today ? 'ended' : 'current';
  return {
    id: d.availabilityId, section: d.section, sectionAr: sectionAr(d.section), startDate: from, endDate: to,
    reason: d.reasonAr || d.reasonEn || '', isActive: d.isActive, state,
    createdBy: d.creator?.fullName || d.createdByName || null, createdAt: d.createdAt,
    mine: !!me && d.createdByEmployeeId === me,
    reactivatedAt: d.reactivatedAt, reactivatedBy: d.reactivatedBy?.fullName || d.reactivatedByName || null
  };
};

// The bookings already made in those days — so the employee can tell them.
const bookingsIn = async (section, from, to) => {
  const { Registration, User } = require('../models');
  const rows = await Registration.findAll({
    where: {
      fablabSection: section,
      status: { [Op.in]: ['pending', 'approved', 'on-hold'] },
      [Op.or]: [
        { appointmentDate: { [Op.between]: [from, to] } },
        { visitDate: { [Op.between]: [from, to] } },
        { startDate: { [Op.lte]: to }, endDate: { [Op.gte]: from } }
      ]
    },
    include: [{ model: User, as: 'user', attributes: ['name', 'firstName', 'lastName', 'phoneNumber'] }],
    attributes: ['registrationId', 'status', 'appointmentDate', 'visitDate', 'startDate', 'appointmentTime'],
    order: [['appointmentDate', 'ASC']],
    limit: 50
  });
  return rows.map(r => ({
    id: r.registrationId, status: r.status, date: String(r.appointmentDate || r.visitDate || r.startDate || '').slice(0, 10), time: r.appointmentTime || null,
    name: r.user?.name || [r.user?.firstName, r.user?.lastName].filter(Boolean).join(' ') || '—', phone: r.user?.phoneNumber || null
  }));
};

const readRange = (body, current = {}) => {
  const from = body.startDate !== undefined ? day(body.startDate) : current.from;
  const to = body.endDate !== undefined ? day(body.endDate) : current.to;
  if (!from || !to) return { error: ['Start and end dates are required', 'حدد تاريخ البداية وتاريخ النهاية'] };
  if (from > to) return { error: ['The end date must be on or after the start date', 'تاريخ النهاية يجب أن يكون في يوم البداية أو بعده'] };
  if ((new Date(to) - new Date(from)) / 864e5 > 366) return { error: ['A closure is at most a year long', 'أقصى مدة للتعطيل سنة واحدة'] };
  return { from, to };
};

const loadMine = async (req, res) => {
  const d = await SectionAvailability.findByPk(req.params.id, {
    include: [{ model: Admin, as: 'creator', attributes: ['adminId', 'fullName'] }, { model: Admin, as: 'reactivatedBy', attributes: ['adminId', 'fullName'] }]
  }).catch(() => null);
  if (!d) { bad(res, 404, 'Closure not found', 'فترة التعطيل غير موجودة'); return null; }
  if (!mySections(req.employee).includes(d.section)) { bad(res, 403, 'Not one of your sections', 'هذا القسم ليس من أقسامك'); return null; }
  return d;
};

const tellManager = (title, body) => {
  require('../models').Notification.create({ audience: 'manager', type: 'section_closed', tone: 'warn', title: String(title).slice(0, 300), body: body || null })
    .catch(() => {});
};

exports.myClosures = async (req, res) => {
  try {
    await processExpiredDeactivations();
    const sections = mySections(req.employee);
    if (!sections.length) return res.json({ sections: [], items: [] });
    const since = new Date(Date.now() - 90 * 864e5);
    const rows = await SectionAvailability.findAll({
      where: { section: { [Op.in]: sections }, [Op.or]: [{ isActive: true }, { updatedAt: { [Op.gte]: since } }] },
      include: [{ model: Admin, as: 'creator', attributes: ['adminId', 'fullName'] }, { model: Admin, as: 'reactivatedBy', attributes: ['adminId', 'fullName'] }],
      order: [['startDate', 'DESC']]
    });
    const items = rows.map(d => closureView(d, req.employee.employeeId));
    // what's coming / in effect: the bookings inside it
    for (const it of items) if (['current', 'upcoming'].includes(it.state)) it.bookings = await bookingsIn(it.section, it.startDate > riyadhToday() ? it.startDate : riyadhToday(), it.endDate);
    res.json({ sections: sections.map(x => ({ value: x, ar: sectionAr(x) })), items });
  } catch (error) {
    console.error('myClosures:', error);
    bad(res, 500, 'Server error', 'تعذّر تحميل فترات التعطيل');
  }
};

exports.myCreate = async (req, res) => {
  try {
    const b = req.body || {};
    const section = String(b.section || '');
    if (!mySections(req.employee).includes(section)) return bad(res, 403, 'Not one of your sections', 'اختر قسمًا من أقسامك');
    const r = readRange(b);
    if (r.error) return bad(res, 400, ...r.error);
    if (r.from < riyadhToday()) return bad(res, 400, 'The start date has passed', 'تاريخ البداية مضى — ابدأ من اليوم أو بعده');
    const reason = String(b.reason || '').trim().slice(0, 500);
    if (reason.length < 3) return bad(res, 400, 'Write the reason', 'اكتب سبب التعطيل (يظهر للمستفيد)');
    const overlap = await SectionAvailability.findOne({ where: { section, isActive: true, startDate: { [Op.lte]: r.to }, endDate: { [Op.gte]: r.from } } });
    if (overlap) return bad(res, 409, 'It overlaps another closure of this section', `يتداخل مع فترة تعطيل أخرى للقسم (${String(overlap.startDate).slice(0, 10)} → ${String(overlap.endDate).slice(0, 10)}) — عدّلها بدلًا من ذلك`);
    const d = await SectionAvailability.create({
      section, startDate: r.from, endDate: r.to, reasonEn: reason, reasonAr: reason, isActive: true,
      createdById: null, createdByEmployeeId: req.employee.employeeId, createdByName: req.employee.name
    });
    tellManager(`${req.employee.name} عطّل قسم ${sectionAr(section)} من ${r.from} إلى ${r.to}`, reason);
    const view = closureView(d, req.employee.employeeId);
    view.bookings = await bookingsIn(section, r.from, r.to);
    res.status(201).json(view);
  } catch (error) {
    console.error('myCreate closure:', error);
    bad(res, 500, 'Server error', 'تعذّر حفظ فترة التعطيل');
  }
};

exports.myUpdate = async (req, res) => {
  try {
    const d = await loadMine(req, res);
    if (!d) return;
    if (!d.isActive) return bad(res, 409, 'This closure has ended', 'انتهت فترة التعطيل هذه — أضف فترة جديدة');
    const b = req.body || {};
    const r = readRange(b, { from: String(d.startDate).slice(0, 10), to: String(d.endDate).slice(0, 10) });
    if (r.error) return bad(res, 400, ...r.error);
    const today = riyadhToday();
    if (r.to < today) return bad(res, 400, 'The end date has passed', 'تاريخ النهاية مضى');
    if (b.startDate !== undefined && r.from !== String(d.startDate).slice(0, 10) && r.from < today) return bad(res, 400, 'The start date has passed', 'تاريخ البداية مضى');
    const overlap = await SectionAvailability.findOne({ where: { section: d.section, isActive: true, availabilityId: { [Op.ne]: d.availabilityId }, startDate: { [Op.lte]: r.to }, endDate: { [Op.gte]: r.from } } });
    if (overlap) return bad(res, 409, 'It overlaps another closure of this section', 'يتداخل مع فترة تعطيل أخرى للقسم');
    const patch = { startDate: r.from, endDate: r.to };
    if (b.reason !== undefined) {
      const reason = String(b.reason || '').trim().slice(0, 500);
      if (reason.length < 3) return bad(res, 400, 'Write the reason', 'اكتب سبب التعطيل');
      patch.reasonEn = reason; patch.reasonAr = reason;
    }
    await d.update(patch);
    const view = closureView(d, req.employee.employeeId);
    view.bookings = await bookingsIn(d.section, r.from > today ? r.from : today, r.to);
    res.json(view);
  } catch (error) {
    console.error('myUpdate closure:', error);
    bad(res, 500, 'Server error', 'تعذّر حفظ التعديل');
  }
};

exports.myEnd = async (req, res) => {
  try {
    const d = await loadMine(req, res);
    if (!d) return;
    if (!d.isActive) return bad(res, 409, 'Already ended', 'انتهت فترة التعطيل مسبقًا');
    await d.update({ isActive: false, reactivatedAt: new Date(), reactivatedById: null, reactivatedByName: req.employee.name });
    tellManager(`${req.employee.name} أعاد فتح قسم ${sectionAr(d.section)} (ألغى التعطيل ${String(d.startDate).slice(0, 10)} → ${String(d.endDate).slice(0, 10)})`);
    res.json(closureView(d, req.employee.employeeId));
  } catch (error) {
    console.error('myEnd closure:', error);
    bad(res, 500, 'Server error', 'تعذّر إلغاء التعطيل');
  }
};

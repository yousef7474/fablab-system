const { Workshop, WorkshopStudent, WorkshopCoupon, WorkshopTeacher, Employee, Admin, Settings } = require('../models');
const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const { sendWorkshopRegistrationEmail, sendAttendanceIdEmail, sendWorkshopCustomEmail, generateAttendanceIdHtml, sendCertificateEmail, sendWorkshopPaymentInstructions, sendWorkshopPaymentConfirmed, sendWorkshopSurveyEmail, sendEducationTeacherConfirmation } = require('../utils/emailService');
const { requireRole } = require('../utils/qrPayload');
const { readIdDocument, verifyIdToken } = require('../utils/idDocumentReader');
const survey = require('../utils/workshopSurvey');
const { EDU_ROOMS, roomById, roomByName, workshopsOverlap, eduDeadline } = require('../utils/eduRooms');

// ─────────────── Invoice numbering (sequential WSK-####) ───────────────
// Auto-assigns the next number under a transaction so two concurrent
// registrations never race to the same invoice.
async function _assignNextInvoiceNumber(t) {
  const [rows] = await sequelize.query(
    `SELECT "invoiceNumber" FROM workshop_students WHERE "invoiceNumber" ~ '^WSK-[0-9]+$' ORDER BY "invoiceNumber" DESC LIMIT 1`,
    { transaction: t }
  );
  const last = rows?.[0]?.invoiceNumber || 'WSK-0000';
  const n = parseInt(String(last).replace('WSK-', ''), 10) + 1;
  return `WSK-${String(n).padStart(4, '0')}`;
}

// Payment proof: reject anything that isn't a real image/pdf, cap
// the base64 payload at ~10 MB so we don't fill the JSON column with
// enormous scans.
const MAX_PROOF_BYTES = 10 * 1024 * 1024;
function _sanitizeProof(input) {
  if (!input || typeof input !== 'object') return null;
  const name = String(input.fileName || '').slice(0, 250);
  const type = String(input.fileType || '').toLowerCase().replace(/^\./, '').slice(0, 8);
  const data = input.fileData ? String(input.fileData) : '';
  if (!name || !data) return null;
  const ok = ['png', 'jpg', 'jpeg', 'webp', 'pdf'].includes(type);
  if (!ok) return null;
  if (data.length > MAX_PROOF_BYTES * 1.4) return null;
  return {
    fileName: name,
    fileType: type,
    fileSize: Math.max(0, Number(input.fileSize) || 0),
    fileData: data
  };
}

async function _getBankAccount() {
  const row = await Settings.findByPk('workshop_bank_account');
  return row?.value || null;
}
async function _getMadaInfo() {
  const row = await Settings.findByPk('workshop_mada_info');
  return row?.value || null;
}
async function _getTerms() {
  const row = await Settings.findByPk('workshop_terms');
  return Array.isArray(row?.value) ? row.value : [];
}
async function _getApprovers() {
  const row = await Settings.findByPk('workshop_approvers');
  return Array.isArray(row?.value) ? row.value : [];
}

// Create a new workshop (admin)
exports.createWorkshop = async (req, res) => {
  try {
    const {
      title, description, presenter, assignedEmployeeId,
      startDate, endDate, startTime, endTime, totalHours,
      content, objectives, photo, maxParticipants, price,
      status, isActive, isPublic, notes, color, minAge, maxAge,
      isEducation, room, registrationEnabled, registrationForceOpen
    } = req.body;

    if (!title || !presenter || !startDate) {
      return res.status(400).json({
        message: 'Title, presenter, and start date are required',
        messageAr: 'العنوان والمقدم وتاريخ البداية مطلوبة'
      });
    }

    const eduFlag = !!isEducation;
    const workshop = await Workshop.create({
      title, description, presenter, assignedEmployeeId,
      startDate, endDate, startTime, endTime, totalHours,
      content, objectives, photo, maxParticipants, price,
      status: status || 'upcoming',
      isActive: isActive !== undefined ? isActive : true,
      // Education workshops are ALWAYS hidden from the public picker.
      // Only the shareable URL /workshop/:id opens them.
      isPublic: eduFlag ? false : (isPublic !== undefined ? !!isPublic : true),
      isEducation: eduFlag,
      room: room || null,
      registrationEnabled: registrationEnabled !== undefined ? !!registrationEnabled : true,
      registrationForceOpen: !!registrationForceOpen && registrationEnabled !== false,
      notes,
      color: color || '#1a56db',
      minAge: minAge || null,
      maxAge: maxAge || null,
      createdById: req.admin.adminId
    });

    res.status(201).json(workshop);
  } catch (error) {
    console.error('Error creating workshop:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// Get all workshops (admin)
// Cover photo: a data: URL (base64) in workshops.photo.
const HAS_PHOTO = (table) => sequelize.literal(`("${table}"."photo" IS NOT NULL AND "${table}"."photo" <> '')`);
const photoPath = (w) => (w.hasPhoto ? `/workshops/${w.workshopId}/photo?v=${new Date(w.updatedAt).getTime() || 0}` : null);

// GET /:id/photo — the cover photo as an image. Public like the photo on
// the site; the ?v= (last update) lets the browser keep it for a year.
exports.workshopPhoto = async (req, res) => {
  try {
    const w = await Workshop.findByPk(String(req.params.id), { attributes: ['workshopId', 'photo'] });
    const src = String(w?.photo || '');
    if (/^https?:\/\//i.test(src)) return res.redirect(src);
    const m = /^data:([\w.+/-]+);base64,(.+)$/s.exec(src);
    if (!m) return res.status(404).json({ message: 'No photo', messageAr: 'لا توجد صورة' });
    res.set('Content-Type', m[1]);
    res.set('Cache-Control', req.query.v ? 'public, max-age=31536000, immutable' : 'public, max-age=300');
    res.send(Buffer.from(m[2], 'base64'));
  } catch (error) {
    if (error?.name === 'SequelizeDatabaseError') return res.status(404).json({ message: 'No photo', messageAr: 'لا توجد صورة' });
    console.error('Error sending workshop photo:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

exports.getAllWorkshops = async (req, res) => {
  try {
    // Auto-update workshop statuses based on dates
    const today = new Date().toISOString().split('T')[0];
    await Workshop.update(
      { status: 'completed' },
      { where: { status: { [Op.in]: ['upcoming', 'in_progress'] }, endDate: { [Op.and]: [{ [Op.not]: null }, { [Op.lt]: today }] } } }
    );
    await Workshop.update(
      { status: 'in_progress' },
      { where: { status: 'upcoming', startDate: { [Op.lte]: today }, [Op.or]: [{ endDate: { [Op.gte]: today } }, { endDate: null }] } }
    );
    // Reset wrongly completed future workshops back to upcoming
    await Workshop.update(
      { status: 'upcoming' },
      { where: { status: 'completed', startDate: { [Op.gt]: today } } }
    );

    // The cover photo is a base64 blob (~500 KB each): the list carries
    // only its address (photoPath → GET /:id/photo, cached by the browser),
    // so the admin's workshops tab no longer downloads every photo on
    // every visit (45 workshops were ~20 MB).
    const workshops = await Workshop.findAll({
      attributes: { exclude: ['photo'], include: [[HAS_PHOTO('Workshop'), 'hasPhoto']] },
      include: [
        {
          model: Employee,
          as: 'assignedEmployee',
          attributes: ['employeeId', 'name', 'email']
        },
        {
          model: Admin,
          as: 'creator',
          attributes: ['adminId', 'username', 'fullName']
        },
        {
          model: WorkshopStudent,
          as: 'students',
          attributes: ['studentId']
        }
      ],
      order: [['createdAt', 'DESC']]
    });

    // Teachers registered through education links, per workshop.
    const teacherRows = await WorkshopTeacher.findAll({
      attributes: ['workshopId', [sequelize.fn('COUNT', sequelize.col('teacherId')), 'n']],
      group: ['workshopId'],
      raw: true
    });
    const teacherCounts = new Map(teacherRows.map(r => [r.workshopId, Number(r.n) || 0]));

    const result = workshops.map(w => {
      const plain = w.toJSON();
      plain.studentCount = plain.students ? plain.students.length : 0;
      plain.teacherCount = teacherCounts.get(plain.workshopId) || 0;
      plain.closedReason = _closedReason(plain, plain.studentCount);
      plain.registrationDeadline = eduDeadline(plain)?.toISOString() || null;
      plain.photoPath = photoPath(plain);
      delete plain.students;
      delete plain.hasPhoto;
      return plain;
    });

    res.json(result);
  } catch (error) {
    console.error('Error fetching workshops:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// Get workshop by ID with all students (admin)
exports.getWorkshopById = async (req, res) => {
  try {
    const { id } = req.params;

    // Without the cover photo, and the students' transfer receipts without
    // their bytes (the page only needs to know one exists — «الإثبات»
    // opens it from /students/:id/payment-proof).
    const workshop = await Workshop.findByPk(id, {
      attributes: { exclude: ['photo'], include: [[HAS_PHOTO('Workshop'), 'hasPhoto']] },
      include: [
        {
          model: Employee,
          as: 'assignedEmployee',
          attributes: ['employeeId', 'name', 'email']
        },
        {
          model: Admin,
          as: 'creator',
          attributes: ['adminId', 'username', 'fullName']
        },
        {
          model: WorkshopStudent,
          as: 'students',
          attributes: {
            exclude: ['paymentProof'],
            include: [[sequelize.literal(`CASE WHEN "students"."paymentProof" IS NULL THEN NULL ELSE ("students"."paymentProof"::jsonb - 'fileData') END`), 'paymentProof']]
          }
        }
      ],
      order: [[{ model: WorkshopStudent, as: 'students' }, 'createdAt', 'ASC']]
    });

    if (!workshop) {
      return res.status(404).json({
        message: 'Workshop not found',
        messageAr: 'الورشة غير موجودة'
      });
    }

    const out = workshop.toJSON();
    out.students = (out.students || []).map(st => ({ ...st, surveyUrl: survey.surveyUrl(st.studentId) }));
    out.teachers = (await WorkshopTeacher.findAll({ where: { workshopId: id }, order: [['createdAt', 'ASC']] }))
      .map(t => ({ ...t.toJSON(), roomLabel: roomById(t.room)?.ar || t.room }));
    out.closedReason = _closedReason(out, out.students.length);
    out.registrationDeadline = eduDeadline(out)?.toISOString() || null;
    out.photoPath = photoPath(out);
    delete out.hasPhoto;
    res.json(out);
  } catch (error) {
    console.error('Error fetching workshop:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// Update workshop (admin)
exports.updateWorkshop = async (req, res) => {
  try {
    const { id } = req.params;

    const workshop = await Workshop.findByPk(id);
    if (!workshop) {
      return res.status(404).json({
        message: 'Workshop not found',
        messageAr: 'الورشة غير موجودة'
      });
    }

    const {
      title, description, presenter, assignedEmployeeId,
      startDate, endDate, startTime, endTime, totalHours,
      content, objectives, maxParticipants, price,
      status, isActive, isPublic, notes, color, minAge, maxAge,
      isEducation, room, registrationEnabled, registrationForceOpen
    } = req.body;
    // The edit form shows the photo from its address (GET /:id/photo):
    // sent back unchanged, it means «keep the current photo».
    let { photo } = req.body;
    if (typeof photo === 'string' && /\/workshops\/[^/]+\/photo/.test(photo)) photo = undefined;

    // Education workshops never appear in the public picker.
    const nextIsEdu = isEducation !== undefined ? !!isEducation : workshop.isEducation;
    const nextIsPublic = nextIsEdu ? false : (isPublic !== undefined ? !!isPublic : workshop.isPublic);

    await workshop.update({
      title: title !== undefined ? title : workshop.title,
      description: description !== undefined ? description : workshop.description,
      presenter: presenter !== undefined ? presenter : workshop.presenter,
      assignedEmployeeId: assignedEmployeeId !== undefined ? assignedEmployeeId : workshop.assignedEmployeeId,
      startDate: startDate !== undefined ? startDate : workshop.startDate,
      endDate: endDate !== undefined ? endDate : workshop.endDate,
      startTime: startTime !== undefined ? startTime : workshop.startTime,
      endTime: endTime !== undefined ? endTime : workshop.endTime,
      totalHours: totalHours !== undefined ? totalHours : workshop.totalHours,
      content: content !== undefined ? content : workshop.content,
      objectives: objectives !== undefined ? objectives : workshop.objectives,
      photo: photo !== undefined ? photo : workshop.photo,
      maxParticipants: maxParticipants !== undefined ? maxParticipants : workshop.maxParticipants,
      price: price !== undefined ? price : workshop.price,
      status: status !== undefined ? status : workshop.status,
      isActive: isActive !== undefined ? isActive : workshop.isActive,
      isPublic: nextIsPublic,
      isEducation: nextIsEdu,
      room: room !== undefined ? (room || null) : workshop.room,
      registrationEnabled: registrationEnabled !== undefined ? !!registrationEnabled : workshop.registrationEnabled,
      registrationForceOpen: registrationForceOpen !== undefined
        ? (!!registrationForceOpen && registrationEnabled !== false)
        : (registrationEnabled === false ? false : workshop.registrationForceOpen),
      notes: notes !== undefined ? notes : workshop.notes,
      color: color !== undefined ? color : workshop.color,
      minAge: minAge !== undefined ? (minAge || null) : workshop.minAge,
      maxAge: maxAge !== undefined ? (maxAge || null) : workshop.maxAge
    });

    const updated = await Workshop.findByPk(id, {
      include: [
        {
          model: Employee,
          as: 'assignedEmployee',
          attributes: ['employeeId', 'name', 'email']
        },
        {
          model: Admin,
          as: 'creator',
          attributes: ['adminId', 'username', 'fullName']
        }
      ]
    });

    res.json(updated);
  } catch (error) {
    console.error('Error updating workshop:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// Delete workshop (admin)
exports.deleteWorkshop = async (req, res) => {
  try {
    const { id } = req.params;

    const workshop = await Workshop.findByPk(id);
    if (!workshop) {
      return res.status(404).json({
        message: 'Workshop not found',
        messageAr: 'الورشة غير موجودة'
      });
    }

    // Delete all students (and registered teachers) first
    await WorkshopStudent.destroy({ where: { workshopId: id } });
    await WorkshopTeacher.destroy({ where: { workshopId: id } });
    await workshop.destroy();

    res.json({ message: 'Workshop deleted successfully', messageAr: 'تم حذف الورشة بنجاح' });
  } catch (error) {
    console.error('Error deleting workshop:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// Why a workshop is not taking public registrations right now, or null
// when it is open. Registration closes automatically 24 hours before the
// start (date + time, Riyadh) — every workshop, education or not — unless
// the admin opened it as an exception (registrationForceOpen). The admin
// can also close it by hand (registrationEnabled). Teachers don't count
// toward capacity. Admin manual adds bypass all of this except capacity.
const _closedReason = (w, studentCount, { forTeacher = false } = {}) => {
  if (!w.isActive) return 'inactive';
  if (w.status === 'cancelled') return 'cancelled';
  if (w.status === 'completed') return 'completed';
  if (w.registrationEnabled === false) return 'disabled';
  if (!w.registrationForceOpen) {
    const deadline = eduDeadline(w);
    if (deadline && Date.now() >= deadline.getTime()) return 'deadline';
  }
  if (!forTeacher && w.maxParticipants && studentCount >= w.maxParticipants) return 'full';
  return null;
};

const _CLOSED_MESSAGES = {
  inactive:  ['This workshop is not accepting registrations', 'هذه الورشة لا تقبل التسجيل حالياً'],
  cancelled: ['This workshop is not accepting registrations', 'هذه الورشة لا تقبل التسجيل حالياً'],
  completed: ['This workshop has ended', 'انتهت هذه الورشة'],
  disabled:  ['Registration for this workshop is closed', 'التسجيل في هذه الورشة مغلق'],
  started:   ['Registration closed — the workshop has already started', 'أُغلق التسجيل — بدأت الورشة'],
  deadline:  ['Registration closed — it closes 24 hours before the workshop starts', 'أُغلق التسجيل — يُغلق التسجيل قبل بدء الورشة بـ 24 ساعة'],
  full:      ['This workshop is full', 'هذه الورشة ممتلئة']
};

// Get active workshops (public, for registration form)
exports.getActiveWorkshops = async (req, res) => {
  try {
    const today = _todayStrRiyadh();
    const workshops = await Workshop.findAll({
      where: {
        isActive: true,
        isPublic: true,
        status: { [Op.notIn]: ['cancelled', 'completed'] },
        // Drop workshops that have fully ended; ones that started but
        // are still running stay listed (shown as closed).
        [Op.or]: [
          { endDate: { [Op.gte]: today } },
          { endDate: null, startDate: { [Op.gte]: today } }
        ]
      },
      attributes: [
        'workshopId', 'title', 'description', 'presenter',
        'startDate', 'endDate', 'startTime', 'endTime',
        'totalHours', 'content', 'objectives', 'photo',
        'maxParticipants', 'price', 'status', 'color', 'minAge', 'maxAge',
        'isActive', 'registrationEnabled', 'registrationForceOpen', 'isEducation'
      ],
      include: [
        {
          model: WorkshopStudent,
          as: 'students',
          attributes: ['studentId']
        }
      ],
      order: [['startDate', 'ASC']]
    });

    const result = workshops.map(w => {
      const plain = w.toJSON();
      plain.studentCount = plain.students ? plain.students.length : 0;
      plain.spotsRemaining = plain.maxParticipants
        ? plain.maxParticipants - plain.studentCount
        : null;
      plain.closedReason = _closedReason(plain, plain.studentCount);
      plain.isOpen = !plain.closedReason;
      plain.registrationDeadline = eduDeadline(plain)?.toISOString() || null;
      delete plain.students;
      return plain;
    });

    res.json(result);
  } catch (error) {
    console.error('Error fetching active workshops:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// Lookup student by phone or nationalId (public)
exports.lookupStudent = async (req, res) => {
  try {
    const { identifier } = req.query;
    if (!identifier) return res.json({ found: false });

    const student = await WorkshopStudent.findOne({
      where: {
        [Op.or]: [
          { phone: identifier },
          { nationalId: identifier }
        ]
      },
      order: [['createdAt', 'DESC']]
    });

    if (student) {
      res.json({
        found: true,
        student: {
          firstName: student.firstName,
          lastName: student.lastName,
          phone: student.phone,
          email: student.email,
          nationalId: student.nationalId,
          gender: student.gender,
          age: student.age,
          city: student.city
        }
      });
    } else {
      res.json({ found: false });
    }
  } catch (error) {
    console.error('Lookup error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// ---------- ID photo → birth date → age (public) ----------
// POST /workshops/public/read-id  body: { idPhoto: { fileName, fileType, fileSize, fileData }, idVariants?: [same shape] }
// idVariants: the browser's turned (90/180/270°) and contrast-boosted
// copies, read only when the photo alone can't be.
// Reads the birth date off a National ID / Iqama photo and returns it
// with the computed age and a signed token that registerStudent
// verifies against the same photo. Each call costs a Gemini request,
// so attempts are capped per client.
const _readIdHits = new Map(); // ip → recent attempt timestamps
const READ_ID_LIMIT = 8;
const READ_ID_WINDOW_MS = 10 * 60 * 1000;
const _clientIp = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip || 'unknown';

exports.readIdPublic = async (req, res) => {
  try {
    const ip = _clientIp(req);
    const now = Date.now();
    const hits = (_readIdHits.get(ip) || []).filter(t => now - t < READ_ID_WINDOW_MS);
    if (hits.length >= READ_ID_LIMIT) {
      return res.status(429).json({
        message: 'Too many attempts — please try again in a few minutes',
        messageAr: 'محاولات كثيرة — يرجى المحاولة مرة أخرى بعد دقائق'
      });
    }
    hits.push(now);
    _readIdHits.set(ip, hits);
    if (_readIdHits.size > 5000) {
      for (const [k, v] of _readIdHits) if (!v.some(t => now - t < READ_ID_WINDOW_MS)) _readIdHits.delete(k);
    }

    const result = await readIdDocument(req.body?.idPhoto, req.body?.idVariants);
    if (!result.ok) {
      const msgs = {
        invalid_photo: ['Please upload a JPG, PNG or WEBP photo of the ID (max 5 MB)', 'يرجى رفع صورة للهوية بصيغة JPG أو PNG أو WEBP (حتى 5 ميجابايت)'],
        not_id: ['This does not look like a National ID or Iqama — photograph the front of the card', 'لا تبدو الصورة بطاقة هوية وطنية أو إقامة — صوّر الوجه الأمامي للبطاقة'],
        unreadable: ['Could not read the date of birth — retake the photo close up, in good light and without glare (any angle is fine), or upload a screenshot of your digital ID from Absher / Tawakkalna', 'تعذّرت قراءة تاريخ الميلاد — أعد تصوير البطاقة عن قرب بإضاءة جيدة وبدون انعكاس (أي اتجاه مقبول)، أو ارفع لقطة شاشة للهوية الرقمية من أبشر أو توكلنا']
      };
      const [message, messageAr] = msgs[result.reason] || msgs.unreadable;
      return res.status(422).json({ reason: result.reason, message, messageAr });
    }
    res.json(result);
  } catch (error) {
    if (error && error.code === 'NO_KEY') {
      return res.status(503).json({ message: 'ID reading is not configured', messageAr: 'خدمة قراءة الهوية غير مهيأة حالياً — يرجى التواصل مع فاب لاب' });
    }
    console.error('readIdPublic:', error?.message || error);
    res.status(502).json({ message: 'Could not read the ID right now — please try again', messageAr: 'تعذّرت قراءة الهوية حالياً — يرجى المحاولة مرة أخرى' });
  }
};

// GET /workshops/students/:id/id-photo (admin) — the stored ID photo.
exports.downloadIdPhoto = async (req, res) => {
  try {
    const student = await WorkshopStudent.unscoped().findByPk(req.params.id, {
      attributes: ['studentId', 'idPhoto']
    });
    const p = student?.idPhoto;
    if (!p?.fileData) return res.status(404).send('No ID photo');
    const mime = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg' }[p.fileType] || 'application/octet-stream';
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `inline; filename="id-${student.studentId}.${p.fileType || 'jpg'}"`);
    res.send(Buffer.from(String(p.fileData), 'base64'));
  } catch (error) {
    console.error('downloadIdPhoto:', error);
    res.status(500).send('Server error');
  }
};

// Register student for workshop (public)
// Check if student is already registered for a workshop (by national ID only).
exports.checkDuplicate = async (req, res) => {
  try {
    const { workshopId, nationalId } = req.query;
    if (!workshopId || !nationalId) return res.json({ duplicate: false });

    const existing = await WorkshopStudent.findOne({
      where: { workshopId, nationalId }
    });

    res.json({ duplicate: !!existing });
  } catch (error) {
    res.json({ duplicate: false });
  }
};

exports.registerStudent = async (req, res) => {
  try {
    const {
      workshopId, firstName, lastName, phone, email,
      nationalId, gender, age, city, notes,
      paymentMethod, paymentProof,
      couponCode, termsAccepted,
      idPhoto, idToken
    } = req.body;

    // invoiceNumber is now auto-assigned server-side (WSK-####) so the
    // customer never has to type or invent one. Also stops collisions.
    if (!workshopId || !firstName || !lastName || !phone || !email || !nationalId || !gender || !age || !city) {
      return res.status(400).json({
        message: 'All fields are required',
        messageAr: 'جميع الحقول مطلوبة'
      });
    }

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({
        message: 'Invalid email address',
        messageAr: 'البريد الإلكتروني غير صحيح'
      });
    }

    // Concurrency note: capacity + duplicate checks MUST happen under a row
    // lock on the workshop. Without the lock, N concurrent requests can each
    // observe `count < maxParticipants` before any of them inserts, then all
    // insert — producing overbooked workshops (e.g. 30 students in 25 seats).
    const result = await sequelize.transaction(async (t) => {
      const workshop = await Workshop.findByPk(workshopId, {
        transaction: t,
        lock: t.LOCK.UPDATE
      });

      if (!workshop) {
        throw { status: 404, message: 'Workshop not found', messageAr: 'الورشة غير موجودة' };
      }

      if (!workshop.isActive || workshop.status === 'cancelled') {
        throw { status: 400, message: 'This workshop is not accepting registrations', messageAr: 'هذه الورشة لا تقبل التسجيل حالياً' };
      }

      // Admin-only workshops are hidden from the public listing and cannot
      // be registered for via the public form.
      // EXCEPTION: education workshops opt into public-URL registration.
      // They stay hidden from the picker (isPublic=false) but accept
      // registrations from anyone with the shareable URL.
      if (workshop.isPublic === false && !workshop.isEducation) {
        throw { status: 403, message: 'This workshop is not open for public registration', messageAr: 'هذه الورشة غير متاحة للتسجيل العام' };
      }

      // Closed by the admin, or auto-closed 24 hours before the start.
      // (Capacity is checked below under the lock.)
      const closed = _closedReason(workshop, 0);
      if (closed) {
        const [message, messageAr] = _CLOSED_MESSAGES[closed];
        throw { status: ['disabled', 'started', 'deadline'].includes(closed) ? 403 : 400, message, messageAr, closedReason: closed };
      }

      // Duplicate check is by student national ID only. Repeated emails,
      // phones, and names are allowed (e.g. a parent registering multiple
      // children from the same contact info).
      if (nationalId) {
        const existing = await WorkshopStudent.findOne({
          where: { workshopId, nationalId },
          transaction: t
        });
        if (existing) {
          throw { status: 400, message: 'This student is already registered for this workshop', messageAr: 'هذا الطالب مسجل بالفعل في هذه الورشة' };
        }
      }

      // Every workshop except Education requires the ID photo: the age
      // comes from the birth date read off the card (signed token from
      // /public/read-id, bound to this exact photo), not a typed number.
      let idCheck = null;
      if (!workshop.isEducation) {
        idCheck = verifyIdToken(idToken, idPhoto);
      }

      const studentAge = idCheck ? idCheck.age : parseInt(age);
      if (!isNaN(studentAge) && (workshop.minAge || workshop.maxAge)) {
        if (workshop.minAge && studentAge < workshop.minAge) {
          throw { status: 400, message: `Age must be between ${workshop.minAge}-${workshop.maxAge || '∞'} years. Your age: ${studentAge}`, messageAr: `العمر يجب أن يكون بين ${workshop.minAge} و ${workshop.maxAge || '∞'} سنة. عمرك: ${studentAge}` };
        }
        if (workshop.maxAge && studentAge > workshop.maxAge) {
          throw { status: 400, message: `Age must be between ${workshop.minAge || 0}-${workshop.maxAge} years. Your age: ${studentAge}`, messageAr: `العمر يجب أن يكون بين ${workshop.minAge || 0} و ${workshop.maxAge} سنة. عمرك: ${studentAge}` };
        }
      }

      if (workshop.maxParticipants) {
        const currentCount = await WorkshopStudent.count({
          where: { workshopId },
          transaction: t
        });
        if (currentCount >= workshop.maxParticipants) {
          throw { status: 400, message: 'This workshop is full', messageAr: 'هذه الورشة ممتلئة' };
        }
      }

      // Auto-assign invoice + normalise payment fields.
      const invoiceNumber = await _assignNextInvoiceNumber(t);
      const price = Number(workshop.price) || 0;
      let method = String(paymentMethod || '').toLowerCase();
      // Free workshops override the picker — nothing to pay.
      if (price <= 0) method = 'free';
      const allowed = ['free', 'bank_transfer', 'mada'];
      if (!allowed.includes(method)) {
        throw { status: 400, message: 'Invalid payment method', messageAr: 'طريقة الدفع غير صالحة' };
      }

      // Terms & conditions — paid workshops REQUIRE explicit consent.
      // Free workshops record consent when provided but don't gate on it.
      if (price > 0 && !termsAccepted) {
        throw {
          status: 400,
          message: 'You must accept the terms and conditions to register',
          messageAr: 'يجب الموافقة على الشروط والأحكام قبل التسجيل'
        };
      }

      // Coupon — validate and apply BEFORE totals are locked in.
      let couponRow = null;
      let couponPercent = null;
      let discountAmount = 0;
      const normalizedCoupon = String(couponCode || '').trim().toUpperCase();
      if (normalizedCoupon && price > 0) {
        couponRow = await WorkshopCoupon.findByPk(normalizedCoupon, { transaction: t });
        if (!couponRow || !couponRow.isActive) {
          throw {
            status: 400,
            message: 'Invalid or inactive coupon',
            messageAr: 'كود الخصم غير صالح أو غير مفعّل'
          };
        }
        if (couponRow.maxUses != null && couponRow.usageCount >= couponRow.maxUses) {
          throw {
            status: 400,
            message: 'Coupon usage limit reached',
            messageAr: 'تم استنفاد عدد مرات استخدام كود الخصم'
          };
        }
        couponPercent = couponRow.percent;
        discountAmount = +(price * (couponPercent / 100)).toFixed(2);
      }
      const netAmount = +Math.max(0, price - discountAmount).toFixed(2);

      const cleanProof = method === 'bank_transfer' ? _sanitizeProof(paymentProof) : null;
      if (method === 'bank_transfer' && !cleanProof) {
        throw {
          status: 400,
          message: 'Payment proof upload required for bank transfer',
          messageAr: 'يرجى رفع إثبات التحويل البنكي (صورة أو PDF)'
        };
      }
      // Payment status: free (price=0 OR coupon zeroed it) = verified
      // immediately; mada + bank start pending until admin reviews.
      const isFreeAfterDiscount = netAmount <= 0;
      const paymentStatus = method === 'free' || isFreeAfterDiscount ? 'verified' : 'pending';
      const student = await WorkshopStudent.create({
        workshopId, firstName, lastName, phone, email,
        nationalId, gender, city, invoiceNumber, notes,
        age: idCheck ? String(idCheck.age) : age,
        birthDate: idCheck ? idCheck.birthDate : null,
        birthDateHijri: idCheck ? idCheck.birthDateHijri : null,
        idPhoto: idCheck ? idCheck.photo : null,
        paymentMethod: isFreeAfterDiscount ? 'free' : method,
        paymentAmount: netAmount,
        couponCode: couponRow ? couponRow.code : null,
        couponPercent,
        discountAmount,
        paymentProof: cleanProof,
        paymentStatus,
        paidAt: paymentStatus === 'verified' ? new Date() : null,
        termsAcceptedAt: termsAccepted ? new Date() : null
      }, { transaction: t });

      if (couponRow) {
        couponRow.usageCount = (couponRow.usageCount || 0) + 1;
        await couponRow.save({ transaction: t });
      }

      return { student, workshop, invoiceNumber, method: student.paymentMethod, netAmount, discountAmount, couponPercent };
    });

    const { student, workshop, invoiceNumber, method, netAmount, discountAmount, couponPercent } = result;

    if (email) {
      const fullName = `${firstName || ''} ${lastName || ''}`.trim();
      if (method === 'free') {
        // Free workshops: keep the historical UX — registration email + attendance ID.
        sendWorkshopRegistrationEmail(email, fullName, workshop, invoiceNumber).catch(err => {
          console.error('Workshop email error (non-blocking):', err.message);
        });
        sendAttendanceIdEmail(email, student, workshop).catch(err => {
          console.error('Attendance ID email error (non-blocking):', err.message);
        });
      } else {
        // Paid: send payment instructions email including bank details
        // or mada instructions. When admin verifies later, they get
        // the confirmation + attendance ID.
        (async () => {
          try {
            const bank = method === 'bank_transfer' ? await _getBankAccount() : null;
            const mada = method === 'mada' ? await _getMadaInfo() : null;
            await sendWorkshopPaymentInstructions(email, fullName, workshop, student, { method, bank, mada });
          } catch (e) {
            console.error('Payment instructions email failed:', e.message);
          }
        })();
      }
    }

    // Don't echo the uploaded files (ID photo, transfer proof) back.
    const { idPhoto: _omitId, paymentProof: _omitProof, ...studentOut } = student.toJSON();
    res.status(201).json({
      message: 'Registration successful',
      messageAr: 'تم التسجيل بنجاح',
      student: studentOut,
      invoiceNumber,
      paymentMethod: method,
      paymentAmount: netAmount,
      discountAmount,
      couponPercent,
      couponCode: student.couponCode,
      originalPrice: Number(workshop.price) || 0,
      paymentStatus: student.paymentStatus,
      workshop: { title: workshop.title, startDate: workshop.startDate, endDate: workshop.endDate }
    });
  } catch (error) {
    if (error && error.status) {
      return res.status(error.status).json({ message: error.message, messageAr: error.messageAr, closedReason: error.closedReason });
    }
    console.error('Error registering student:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// Admin: manually add a student to a workshop.
// Same lock-protected capacity + duplicate-by-nationalId check as the
// public registerStudent endpoint, but more permissive: invoice number,
// email, gender, age, and city are all optional. Only first name and
// phone are required so the admin can record a walk-in quickly.
exports.adminAddStudent = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      firstName, lastName, phone, email, nationalId,
      gender, age, city, invoiceNumber, notes, allowAgeOverride
    } = req.body || {};

    if (!firstName || !phone) {
      return res.status(400).json({
        message: 'First name and phone are required',
        messageAr: 'الاسم الأول ورقم الهاتف مطلوبان'
      });
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({
        message: 'Invalid email address',
        messageAr: 'البريد الإلكتروني غير صحيح'
      });
    }

    const result = await sequelize.transaction(async (t) => {
      const workshop = await Workshop.findByPk(id, {
        transaction: t,
        lock: t.LOCK.UPDATE
      });

      if (!workshop) {
        throw { status: 404, message: 'Workshop not found', messageAr: 'الورشة غير موجودة' };
      }

      if (nationalId) {
        const existing = await WorkshopStudent.findOne({
          where: { workshopId: id, nationalId },
          transaction: t
        });
        if (existing) {
          throw { status: 400, message: 'This student is already registered for this workshop', messageAr: 'هذا الطالب مسجل بالفعل في هذه الورشة' };
        }
      }

      if (workshop.maxParticipants) {
        const currentCount = await WorkshopStudent.count({
          where: { workshopId: id },
          transaction: t
        });
        if (currentCount >= workshop.maxParticipants) {
          throw { status: 400, message: 'This workshop is full', messageAr: 'هذه الورشة ممتلئة' };
        }
      }

      // The admin may add a student outside the workshop's age range,
      // but only on purpose: the request must say so, and the exception
      // is written into the student's notes. Closed / already-started
      // registration doesn't apply to manual adds.
      let ageNote = '';
      const ageNum = parseInt(age, 10);
      if (!isNaN(ageNum) && ((workshop.minAge && ageNum < workshop.minAge) || (workshop.maxAge && ageNum > workshop.maxAge))) {
        const range = `${workshop.minAge || 0}-${workshop.maxAge || '∞'}`;
        if (!allowAgeOverride) {
          throw {
            status: 400,
            code: 'AGE_OUT_OF_RANGE',
            message: `Age ${ageNum} is outside this workshop's range (${range}) — confirm the exception to add anyway`,
            messageAr: `العمر ${ageNum} خارج الفئة العمرية للورشة (${range}) — أكّد الاستثناء للإضافة`
          };
        }
        ageNote = `استثناء من حد العمر (${range}) — العمر ${ageNum}`;
      }

      const student = await WorkshopStudent.create({
        workshopId: id,
        firstName,
        lastName: lastName || '',
        phone,
        email: email || '',
        nationalId: nationalId || '',
        gender: gender || '',
        age: age || '',
        city: city || '',
        invoiceNumber: invoiceNumber || '',
        notes: [ageNote, notes].filter(Boolean).join(' · ')
      }, { transaction: t });

      return { student, workshop };
    });

    res.status(201).json({
      message: 'Student added',
      messageAr: 'تم إضافة الطالب',
      student: result.student
    });
  } catch (error) {
    if (error && error.status) {
      return res.status(error.status).json({ message: error.message, messageAr: error.messageAr, code: error.code });
    }
    console.error('Admin add student error:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// Update student (admin)
exports.updateStudent = async (req, res) => {
  try {
    const { id } = req.params;

    const student = await WorkshopStudent.findByPk(id);
    if (!student) {
      return res.status(404).json({
        message: 'Student not found',
        messageAr: 'الطالب غير موجود'
      });
    }

    const {
      firstName, lastName, phone, email, nationalId,
      gender, age, city, invoiceNumber, paymentStatus,
      attended, performanceRating, performanceNotes,
      certificatePrinted, notes
    } = req.body;

    await student.update({
      firstName: firstName !== undefined ? firstName : student.firstName,
      lastName: lastName !== undefined ? lastName : student.lastName,
      phone: phone !== undefined ? phone : student.phone,
      email: email !== undefined ? email : student.email,
      nationalId: nationalId !== undefined ? nationalId : student.nationalId,
      gender: gender !== undefined ? gender : student.gender,
      age: age !== undefined ? age : student.age,
      city: city !== undefined ? city : student.city,
      invoiceNumber: invoiceNumber !== undefined ? invoiceNumber : student.invoiceNumber,
      paymentStatus: paymentStatus !== undefined ? paymentStatus : student.paymentStatus,
      attended: attended !== undefined ? attended : student.attended,
      performanceRating: performanceRating !== undefined ? performanceRating : student.performanceRating,
      performanceNotes: performanceNotes !== undefined ? performanceNotes : student.performanceNotes,
      certificatePrinted: certificatePrinted !== undefined ? certificatePrinted : student.certificatePrinted,
      notes: notes !== undefined ? notes : student.notes
    });

    res.json(student);
  } catch (error) {
    console.error('Error updating student:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// Delete student (admin)
exports.deleteStudent = async (req, res) => {
  try {
    const { id } = req.params;

    const student = await WorkshopStudent.findByPk(id);
    if (!student) {
      return res.status(404).json({
        message: 'Student not found',
        messageAr: 'الطالب غير موجود'
      });
    }

    await student.destroy();

    res.json({ message: 'Student deleted successfully', messageAr: 'تم حذف الطالب بنجاح' });
  } catch (error) {
    console.error('Error deleting student:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// Mark attendance (admin)
exports.markAttendance = async (req, res) => {
  try {
    const { id } = req.params;
    const { date, present } = req.body;
    const today = date || new Date().toISOString().split('T')[0];

    const student = await WorkshopStudent.findByPk(id);
    if (!student) {
      return res.status(404).json({ message: 'Student not found', messageAr: 'الطالب غير موجود' });
    }

    let dates = Array.isArray(student.attendanceDates) ? [...student.attendanceDates] : [];
    if (present) {
      if (!dates.includes(today)) dates.push(today);
    } else {
      dates = dates.filter(d => d !== today);
    }

    await student.update({ attendanceDates: dates, attended: dates.length > 0 });
    res.json(student);
  } catch (error) {
    console.error('Error marking attendance:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// Rate student (admin)
exports.rateStudent = async (req, res) => {
  try {
    const { id } = req.params;
    const { performanceRating, performanceNotes } = req.body;

    const student = await WorkshopStudent.findByPk(id);
    if (!student) {
      return res.status(404).json({
        message: 'Student not found',
        messageAr: 'الطالب غير موجود'
      });
    }

    if (performanceRating !== undefined && (performanceRating < 1 || performanceRating > 5)) {
      return res.status(400).json({
        message: 'Rating must be between 1 and 5',
        messageAr: 'التقييم يجب أن يكون بين 1 و 5'
      });
    }

    await student.update({
      performanceRating: performanceRating !== undefined ? performanceRating : student.performanceRating,
      performanceNotes: performanceNotes !== undefined ? performanceNotes : student.performanceNotes
    });

    res.json(student);
  } catch (error) {
    console.error('Error rating student:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// Verify payment (admin). Records who reviewed + when, dispatches a
// confirmation or rejection email to the student. Free workshops are
// verified at registration time so this endpoint is only useful for
// bank_transfer + mada.
exports.verifyPayment = async (req, res) => {
  try {
    const { id } = req.params;
    const { paymentStatus, note } = req.body;

    const student = await WorkshopStudent.findByPk(id, {
      include: [{ model: Workshop, as: 'workshop' }]
    });
    if (!student) {
      return res.status(404).json({
        message: 'Student not found',
        messageAr: 'الطالب غير موجود'
      });
    }

    if (!['pending', 'verified', 'rejected'].includes(paymentStatus)) {
      return res.status(400).json({
        message: 'Invalid payment status',
        messageAr: 'حالة الدفع غير صالحة'
      });
    }

    const previousStatus = student.paymentStatus;
    await student.update({
      paymentStatus,
      paymentReviewedBy: req.admin?.fullName || 'Admin',
      paymentReviewedAt: new Date(),
      paymentReviewNote: note || null,
      paidAt: paymentStatus === 'verified' ? (student.paidAt || new Date()) : null
    });

    // Emails — fire and forget. On verified, also fire the classic
    // registration email + attendance ID (same UX as free workshops).
    if (student.email && previousStatus !== paymentStatus) {
      if (paymentStatus === 'verified') {
        const fullName = `${student.firstName || ''} ${student.lastName || ''}`.trim();
        sendWorkshopPaymentConfirmed(student.email, fullName, student.workshop, student).catch(err => {
          console.error('Payment confirmed email failed:', err.message);
        });
        sendWorkshopRegistrationEmail(student.email, fullName, student.workshop, student.invoiceNumber).catch(err => {
          console.error('Post-verify registration email failed:', err.message);
        });
        sendAttendanceIdEmail(student.email, student, student.workshop).catch(err => {
          console.error('Post-verify attendance ID email failed:', err.message);
        });
      }
      // For rejection we intentionally don't email until the admin
      // has a chance to fill a reason via a second edit — otherwise
      // a fat-fingered click would confuse the customer.
    }

    res.json(student);
  } catch (error) {
    console.error('Error verifying payment:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// GET /workshops/students/:id/proof — stream the uploaded proof as
// its native mime so admin can preview inline in the review UI.
exports.downloadPaymentProof = async (req, res) => {
  try {
    const student = await WorkshopStudent.findByPk(req.params.id);
    if (!student) return res.status(404).send('Not found');
    const p = student.paymentProof;
    if (!p?.fileData) return res.status(404).send('No proof uploaded');
    const type = String(p.fileType || '').toLowerCase();
    const mime = type === 'pdf' ? 'application/pdf'
      : type === 'png' ? 'image/png'
      : type === 'webp' ? 'image/webp'
      : type === 'jpg' || type === 'jpeg' ? 'image/jpeg'
      : 'application/octet-stream';
    const buf = Buffer.from(String(p.fileData), 'base64');
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', `inline; filename="${(p.fileName || 'proof').replace(/[^\w.\-]/g, '_')}"`);
    res.send(buf);
  } catch (error) {
    console.error('downloadPaymentProof:', error);
    res.status(500).send('Server error');
  }
};

// GET /public/workshops/:id/payment-settings — bank + mada info for
// the public registration flow. No auth: the details are meant to
// be shared with paying customers.
exports.getPublicPaymentSettings = async (req, res) => {
  try {
    const workshop = await Workshop.findByPk(req.params.id, {
      attributes: ['workshopId', 'title', 'price']
    });
    if (!workshop) return res.status(404).json({ message: 'Workshop not found' });
    const bank = await _getBankAccount();
    const mada = await _getMadaInfo();
    const terms = await _getTerms();
    res.json({
      workshopId: workshop.workshopId,
      title: workshop.title,
      price: Number(workshop.price) || 0,
      bank, mada, terms
    });
  } catch (error) {
    console.error('getPublicPaymentSettings:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// GET / PUT /workshops/payment-settings — admin edits the bank
// account + mada instructions.
exports.getAdminPaymentSettings = async (req, res) => {
  try {
    const bank = await _getBankAccount();
    const mada = await _getMadaInfo();
    res.json({ bank, mada });
  } catch (error) {
    console.error('getAdminPaymentSettings:', error);
    res.status(500).json({ message: 'Server error' });
  }
};
exports.updateAdminPaymentSettings = async (req, res) => {
  try {
    const { bank, mada } = req.body || {};
    if (bank) {
      await Settings.upsert({ key: 'workshop_bank_account', value: bank });
    }
    if (mada) {
      await Settings.upsert({ key: 'workshop_mada_info', value: mada });
    }
    res.json({ message: 'Saved', bank: await _getBankAccount(), mada: await _getMadaInfo() });
  } catch (error) {
    console.error('updateAdminPaymentSettings:', error);
    res.status(500).json({ message: 'Server error', detail: error.message });
  }
};

// GET /workshops/students/:id/invoice — printable A4 HTML invoice
// mirroring the store's invoice look. Works for verified rows only
// (unpaid students see a "not yet paid" placeholder). Publicly
// accessible so the customer can hit their emailed link.
exports.getInvoiceHtml = async (req, res) => {
  try {
    const student = await WorkshopStudent.findByPk(req.params.id, {
      include: [{ model: Workshop, as: 'workshop' }]
    });
    if (!student) return res.status(404).send('Not found');
    const w = student.workshop;
    const SAR = (n) => `${Number(n || 0).toFixed(2)} ر.س`;
    const esc = (v) => String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const fmtDate = (d) => {
      if (!d) return '—';
      try {
        return new Date(d).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { calendar: 'gregory' });
      } catch { return String(d).slice(0, 10); }
    };
    const paid = student.paymentStatus === 'verified';
    const methodLabel = {
      free: 'مجاناً',
      bank_transfer: 'تحويل بنكي',
      mada: 'مدى — في مقر فاب لاب'
    }[student.paymentMethod] || '—';

    const auto = req.query.print === '0' ? '' : `<script>window.addEventListener('load',()=>setTimeout(()=>window.print(),400));</script>`;

    const html = `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${esc(student.invoiceNumber)} · ${esc(w?.title || 'ورشة')}</title>
<style>
@page { size: A4; margin: 15mm; }
html, body { margin: 0; padding: 0; font-family: 'Segoe UI', 'Cairo', sans-serif; color: #0f172a; background: #fff; }
.invoice { max-width:820px; margin:0 auto; background:#fff; border-radius:16px; box-shadow:0 20px 40px -20px rgba(15,23,42,0.15); padding:28px; position:relative; overflow:hidden; }
.stripe { height: 6px; background: linear-gradient(90deg, #EE2329, #b91c1c); border-radius: 4px; margin-bottom: 20px; }
h1 { font-size: 22pt; margin: 0 0 4px; color: #0f172a; }
.brand { font-size: 11pt; color: #EE2329; font-weight: 800; letter-spacing: 1.4px; text-transform: uppercase; }
.brand small { display: block; color: #475569; font-size: 8.5pt; font-weight: 600; margin-top: 2mm; }
.head { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; margin-bottom: 22px; }
.no { font-family: 'JetBrains Mono', monospace; font-size: 11pt; color: #64748b; border: 1px dashed #cbd5e1; padding: 6px 14px; border-radius: 8px; }
.status { display: inline-block; padding: 5px 12px; border-radius: 999px; font-weight: 800; font-size: 10pt; ${paid ? 'background:#dcfce7;color:#166534;' : 'background:#fef3c7;color:#92400e;'} }
.info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm 12mm; margin: 18px 0; font-size: 11pt; }
.info-grid .row { display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px dotted #e5e7eb; }
.info-grid .row .lbl { color: #64748b; font-weight: 700; }
.info-grid .row .val { font-weight: 800; color: #0f172a; }
table.totals { width: 100%; border-collapse: collapse; margin-top: 18px; }
table.totals td { padding: 10px 14px; font-size: 12pt; }
table.totals td.label { color: #64748b; font-weight: 700; text-align: start; }
table.totals td.val   { text-align: end; font-family: 'JetBrains Mono', monospace; font-weight: 800; }
table.totals tr.final td { background: linear-gradient(135deg, #EE2329, #c41e24); color: #fff; font-size: 14pt; border-radius: 8px; }
.foot { margin-top: 28px; font-size: 8.5pt; color: #94a3b8; text-align: center; border-top: 1px dashed #cbd5e1; padding-top: 10px; }
</style></head><body>
<div class="invoice">
  <div class="stripe"></div>
  <div class="head">
    <div>
      <div class="brand">FABLAB الأحساء<small>فاتورة تسجيل ورشة</small></div>
      <h1>${esc(w?.title || '—')}</h1>
      <div style="font-size:10pt;color:#64748b">${w?.startDate ? `من ${fmtDate(w.startDate)}${w.endDate ? ` إلى ${fmtDate(w.endDate)}` : ''}` : ''}</div>
    </div>
    <div style="text-align:end">
      <div class="no">${esc(student.invoiceNumber)}</div>
      <div style="margin-top:8px" class="status">${paid ? '✓ مدفوع' : 'بانتظار الدفع'}</div>
    </div>
  </div>

  <div class="info-grid">
    <div class="row"><span class="lbl">اسم المتدرب</span><span class="val">${esc(student.firstName)} ${esc(student.lastName || '')}</span></div>
    <div class="row"><span class="lbl">رقم الهوية</span><span class="val" dir="ltr">${esc(student.nationalId || '—')}</span></div>
    <div class="row"><span class="lbl">الجوال</span><span class="val" dir="ltr">${esc(student.phone || '—')}</span></div>
    <div class="row"><span class="lbl">البريد</span><span class="val" dir="ltr">${esc(student.email || '—')}</span></div>
    <div class="row"><span class="lbl">طريقة الدفع</span><span class="val">${esc(methodLabel)}</span></div>
    <div class="row"><span class="lbl">تاريخ الفاتورة</span><span class="val" dir="ltr">${fmtDate(student.createdAt)}</span></div>
    ${paid ? `<div class="row"><span class="lbl">تاريخ الدفع</span><span class="val" dir="ltr">${fmtDate(student.paidAt)}</span></div>` : ''}
    ${paid && student.paymentReviewedBy ? `<div class="row"><span class="lbl">تم التحقق بواسطة</span><span class="val">${esc(student.paymentReviewedBy)}</span></div>` : ''}
  </div>

  <table class="totals">
    <tr><td class="label">قيمة الورشة</td><td class="val">${SAR((Number(student.paymentAmount) || 0) + (Number(student.discountAmount) || 0))}</td></tr>
    ${Number(student.discountAmount) > 0 ? `<tr><td class="label" style="color:#16a34a">خصم${student.couponCode ? ` (${esc(student.couponCode)} · ${student.couponPercent || 0}%)` : ''}</td><td class="val" style="color:#16a34a">-${SAR(student.discountAmount)}</td></tr>` : ''}
    <tr class="final"><td class="label" style="color:#fff">الإجمالي المستحق</td><td class="val" style="color:#fff">${SAR(student.paymentAmount)}</td></tr>
  </table>

  <div class="foot">فاب لاب الأحساء · مؤسسة عبدالمنعم الراشد الإنسانية · ${esc(student.invoiceNumber)}</div>
</div>${auto}</body></html>`;

    res.set('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  } catch (error) {
    console.error('getInvoiceHtml:', error);
    res.status(500).send('Server error');
  }
};

// Get my workshops (employee)
// Send email to all students in a workshop
exports.emailAllStudents = async (req, res) => {
  try {
    const { id } = req.params;
    const { subject, message } = req.body;
    if (!subject || !message) return res.status(400).json({ message: 'Subject and message required' });

    const workshop = await Workshop.findByPk(id, {
      include: [{ model: WorkshopStudent, as: 'students' }]
    });
    if (!workshop) return res.status(404).json({ message: 'Workshop not found' });

    const emails = (workshop.students || []).filter(s => s.email).map(s => s.email);
    if (emails.length === 0) return res.status(400).json({ message: 'No students with email addresses' });

    await sendWorkshopCustomEmail(emails, subject, message, workshop.title);
    res.json({ message: `Email sent to ${emails.length} students`, count: emails.length });
  } catch (error) {
    console.error('Email all students error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// Send email to one student
exports.emailOneStudent = async (req, res) => {
  try {
    const { id } = req.params;
    const { subject, message } = req.body;
    if (!subject || !message) return res.status(400).json({ message: 'Subject and message required' });

    const student = await WorkshopStudent.findByPk(id, {
      include: [{ model: Workshop, as: 'workshop' }]
    });
    if (!student) return res.status(404).json({ message: 'Student not found' });
    if (!student.email) return res.status(400).json({ message: 'Student has no email' });

    await sendWorkshopCustomEmail(student.email, subject, message, student.workshop?.title || '');
    res.json({ message: 'Email sent' });
  } catch (error) {
    console.error('Email student error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// Send attendance ID email to a student
exports.sendAttendanceId = async (req, res) => {
  try {
    const { id } = req.params;
    const student = await WorkshopStudent.findByPk(id, {
      include: [{ model: Workshop, as: 'workshop' }]
    });
    if (!student) return res.status(404).json({ message: 'Student not found' });
    if (!student.email) return res.status(400).json({ message: 'Student has no email' });

    await sendAttendanceIdEmail(student.email, student, student.workshop);
    res.json({ message: 'Attendance ID sent' });
  } catch (error) {
    console.error('Send attendance ID error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// Get attendance ID HTML (for printing from admin)
// Export workshop students as CSV
exports.exportStudentsCSV = async (req, res) => {
  try {
    const { id } = req.params;
    const workshop = await Workshop.findByPk(id, {
      include: [{ model: WorkshopStudent, as: 'students' }],
      order: [[{ model: WorkshopStudent, as: 'students' }, 'createdAt', 'ASC']]
    });
    if (!workshop) return res.status(404).json({ message: 'Workshop not found' });

    // Why this exact format: a plain UTF-8 CSV either (a) opens as a
    // single column in Excel locales whose default list separator is ';'
    // instead of ',', or (b) loses the UTF-8 BOM (and mangles Arabic)
    // when we add the `sep=,` directive that forces comma splitting.
    // UTF-16 LE with a leading FF FE BOM + tab as the field separator is
    // the only encoding every Excel locale opens cleanly: the BOM forces
    // Unicode rendering (Arabic intact), and tabs split into columns
    // regardless of regional settings.
    const TAB = '\t';
    const NL = '\r\n';
    const cell = (v) => String(v == null ? '' : v).replace(/[\t\r\n]+/g, ' ');
    const rows = [];

    rows.push(`الورشة / Workshop${TAB}${cell(workshop.title)}`);
    rows.push(`المقدم / Presenter${TAB}${cell(workshop.presenter)}`);
    rows.push(`التاريخ / Date${TAB}${cell(workshop.startDate)}${workshop.endDate ? ' → ' + cell(workshop.endDate) : ''}`);
    rows.push(`الساعات / Hours${TAB}${cell(workshop.totalHours)}`);
    rows.push(`السعر / Price${TAB}${cell(workshop.price || 'Free')}`);
    rows.push(`عدد الطلاب / Students${TAB}${(workshop.students || []).length}${workshop.maxParticipants ? ' / ' + workshop.maxParticipants : ''}`);
    rows.push('');

    rows.push([
      '#', 'الاسم الكامل', 'الهاتف', 'البريد', 'الهوية',
      'الجنس', 'العمر', 'تاريخ الميلاد', 'المدينة', 'رقم الفاتورة', 'حالة الدفع',
      'الحضور (أيام)', 'التقييم', 'ملاحظات'
    ].join(TAB));

    (workshop.students || []).forEach((s, i) => {
      const attendedDays = Array.isArray(s.attendanceDates) ? s.attendanceDates.length : 0;
      const fullName = [s.firstName, s.lastName].filter(Boolean).join(' ');
      rows.push([
        i + 1,
        cell(fullName),
        cell(s.phone),
        cell(s.email),
        cell(s.nationalId),
        cell(s.gender),
        cell(s.age),
        cell(s.birthDate ? `${s.birthDate}${s.birthDateHijri ? ` (${s.birthDateHijri} هـ)` : ''}` : ''),
        cell(s.city),
        cell(s.invoiceNumber),
        cell(s.paymentStatus),
        attendedDays,
        cell(s.performanceRating),
        cell(s.performanceNotes)
      ].join(TAB));
    });

    const text = '﻿' + rows.join(NL);
    const buf = Buffer.from(text, 'utf16le');

    res.setHeader('Content-Type', 'text/csv; charset=utf-16le');
    res.setHeader('Content-Disposition', `attachment; filename="workshop_export.csv"; filename*=UTF-8''${encodeURIComponent(workshop.title)}.csv`);
    res.send(buf);
  } catch (error) {
    console.error('Export CSV error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.getAttendanceIdHtml = async (req, res) => {
  try {
    const { id } = req.params;
    const student = await WorkshopStudent.findByPk(id, {
      include: [{ model: Workshop, as: 'workshop' }]
    });
    if (!student) return res.status(404).json({ message: 'Student not found' });

    // QR scan side-effect: auto-mark payment as verified + add today's attendance
    const today = new Date().toISOString().split('T')[0];
    const dates = Array.isArray(student.attendanceDates) ? [...student.attendanceDates] : [];
    const scans = Array.isArray(student.attendanceScans) ? [...student.attendanceScans] : [];
    let updated = false;
    if (!dates.includes(today)) { dates.push(today); updated = true; }
    // Record a scan timestamp alongside the date so the attendance
    // board renders an actual time. Matches what the door-scan
    // endpoint does. Back-fills for older records too.
    const hasTodayScan = scans.some(s => s?.date === today);
    if (!hasTodayScan) {
      scans.push({ date: today, scannedAt: new Date().toISOString() });
      updated = true;
    }
    const willMarkPaid = student.paymentStatus !== 'verified';
    if (updated || willMarkPaid) {
      student.setDataValue('attendanceDates', dates);
      student.setDataValue('attendanceScans', scans);
      student.changed('attendanceDates', true);
      student.changed('attendanceScans', true);
      student.attended = dates.length > 0;
      student.paymentStatus = 'verified';
      await student.save();
    }

    const html = generateAttendanceIdHtml(student, student.workshop);
    res.json({ html, student, workshop: student.workshop, paidNow: willMarkPaid, attendedToday: updated });
  } catch (error) {
    console.error('Get attendance ID error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// ============== UNIFIED ATTENDANCE STATION ==============
// Workshop students scan at the door via the shared kiosk. Same
// shape as volunteers/staff/etc. so the client cascade + today
// hydrate can handle them uniformly.

const _todayStrRiyadh = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date());
  const y = parts.find(p => p.type === 'year').value;
  const m = parts.find(p => p.type === 'month').value;
  const d = parts.find(p => p.type === 'day').value;
  return `${y}-${m}-${d}`;
};

// The workshop QR encodes just a studentId UUID for reliability
// across USB HID scanners + non-English keyboard layouts. Older
// cards printed with a JSON payload still work via the JSON branch,
// and if a scanner mangled either format we scan the raw text for
// any UUID substring as a last resort. Also falls back to a national
// ID match if the code isn't a UUID at all.
const _UUID_ANYWHERE_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const _resolveWorkshopStudentByCode = async (code) => {
  const raw = String(code || '').trim();
  if (!raw) return null;

  const include = [{ model: Workshop, as: 'workshop' }];

  // 1) Try JSON payload (legacy cards)
  if (raw.startsWith('{')) {
    try {
      const payload = JSON.parse(raw);
      if (payload?.studentId) {
        const s = await WorkshopStudent.findByPk(payload.studentId, { include });
        if (s) return s;
      }
    } catch { /* fall through */ }
  }

  // 2) Raw UUID (new cards)
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (uuidRe.test(raw)) {
    const s = await WorkshopStudent.findByPk(raw, { include });
    if (s) return s;
  }

  // 3) UUID anywhere in the string — for scanners that dropped
  //    surrounding JSON braces / quotes but kept the ID intact
  const m = raw.match(_UUID_ANYWHERE_RE);
  if (m) {
    const s = await WorkshopStudent.findByPk(m[0], { include });
    if (s) return s;
  }

  // 4) National ID fallback
  const s = await WorkshopStudent.findOne({
    where: { nationalId: raw },
    include
  });
  return s || null;
};

// Read the check-in / check-out for a given date from the scans
// array. Handles the legacy shape (`scannedAt`) by treating it as a
// check-in with no check-out.
const _dayScanEntry = (scans, date) => {
  const idx = (scans || []).findIndex(s => s?.date === date);
  if (idx === -1) return { idx: -1, entry: null };
  const raw = scans[idx];
  const entry = {
    date,
    checkInAt: raw.checkInAt || raw.scannedAt || null,
    checkOutAt: raw.checkOutAt || null
  };
  return { idx, entry };
};

// POST /workshops/students/attendance/scan — body { code }
// Same check-in → check-out lifecycle as volunteers/staff:
//   - No entry for today → check-in
//   - Entry with check-in but no check-out (and 15+ min elapsed) → check-out
//   - Entry with check-out already → already_done
//   - Repeat scan within 15 min of check-in → duplicate (soft warning)
exports.scanWorkshopAttendance = async (req, res) => {
  try {
    // Reject cross-role QRs (e.g., a staff card scanned at the
    // workshop station). Unprefixed codes fall through and are
    // resolved by the legacy JSON/UUID paths below.
    const check = requireRole(req.body?.code, 'WORKSHOP');
    if (!check.ok) return res.status(check.status).json(check.response);

    const student = await _resolveWorkshopStudentByCode(check.id);
    if (!student) return res.status(404).json({ message: 'No workshop student matches this code' });

    const date = _todayStrRiyadh();
    const now = new Date();
    const dates = Array.isArray(student.attendanceDates) ? [...student.attendanceDates] : [];
    const scans = Array.isArray(student.attendanceScans) ? [...student.attendanceScans] : [];
    const { idx: scanIdx, entry: existing } = _dayScanEntry(scans, date);

    let action;
    let dirty = false;

    if (!existing) {
      // First scan of the day → check-in
      scans.push({ date, checkInAt: now.toISOString(), checkOutAt: null });
      if (!dates.includes(date)) dates.push(date);
      student.setDataValue('attendanceDates', dates);
      student.setDataValue('attendanceScans', scans);
      student.changed('attendanceDates', true);
      student.changed('attendanceScans', true);
      student.attended = true;
      if (student.paymentStatus !== 'verified') student.paymentStatus = 'verified';
      dirty = true;
      action = 'checkin';
    } else if (!existing.checkOutAt) {
      // Enforce a 15-minute cooldown so a repeat scan right after
      // check-in doesn't accidentally close the day.
      const since = now.getTime() - new Date(existing.checkInAt).getTime();
      if (since < 15 * 60 * 1000) {
        return res.json({
          action: 'duplicate',
          student: {
            studentId: student.studentId,
            name: `${student.firstName || ''} ${student.lastName || ''}`.trim(),
            phone: student.phone
          },
          workshop: student.workshop
            ? { workshopId: student.workshop.workshopId, title: student.workshop.title, color: student.workshop.color }
            : null,
          record: { date, checkInAt: existing.checkInAt, checkOutAt: null },
          message: 'Just checked in — wait 15 minutes before checking out'
        });
      }
      // Check-out — normalize the entry in place (upgrades legacy
      // `scannedAt` shape at the same time).
      scans[scanIdx] = {
        date,
        checkInAt: existing.checkInAt,
        checkOutAt: now.toISOString()
      };
      student.setDataValue('attendanceScans', scans);
      student.changed('attendanceScans', true);
      dirty = true;
      action = 'checkout';
    } else {
      // Already checked in AND out
      action = 'already_done';
    }

    if (dirty) await student.save();

    const finalEntry = _dayScanEntry(scans, date).entry;
    res.json({
      action,
      student: {
        studentId: student.studentId,
        name: `${student.firstName || ''} ${student.lastName || ''}`.trim(),
        phone: student.phone
      },
      workshop: student.workshop
        ? {
            workshopId: student.workshop.workshopId,
            title: student.workshop.title,
            color: student.workshop.color
          }
        : null,
      record: {
        date,
        checkInAt: finalEntry?.checkInAt || now.toISOString(),
        checkOutAt: finalEntry?.checkOutAt || null
      }
    });
  } catch (err) {
    console.error('scanWorkshopAttendance error:', err);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// GET /workshops/students/attendance/today — grouped by workshop
exports.workshopAttendanceToday = async (req, res) => {
  try {
    const date = _todayStrRiyadh();
    // Pull every student whose attendanceDates includes today. JSON
    // contains query works on Postgres via a jsonb operator, so we
    // filter in memory to stay portable.
    const students = await WorkshopStudent.findAll({
      include: [{ model: Workshop, as: 'workshop' }],
      order: [['createdAt', 'ASC']]
    });
    const todayStudents = students.filter(s =>
      Array.isArray(s.attendanceDates) && s.attendanceDates.includes(date)
    );

    // Group by workshop
    const groupMap = new Map();
    let totalCheckins = 0;
    let totalCheckouts = 0;
    for (const s of todayStudents) {
      const w = s.workshop;
      const key = w?.workshopId || 'unassigned';
      if (!groupMap.has(key)) {
        groupMap.set(key, {
          workshopId: w?.workshopId || null,
          title: w?.title || 'Workshop',
          color: w?.color || '#1a56db',
          students: []
        });
      }
      const scans = Array.isArray(s.attendanceScans) ? s.attendanceScans : [];
      const raw = scans.find(x => x?.date === date) || {};
      const checkInAt = raw.checkInAt || raw.scannedAt || null;
      const checkOutAt = raw.checkOutAt || null;
      if (checkInAt) totalCheckins++;
      if (checkOutAt) totalCheckouts++;
      groupMap.get(key).students.push({
        attendanceId: s.studentId,   // reuse shape of other today endpoints
        studentId: s.studentId,
        name: `${s.firstName || ''} ${s.lastName || ''}`.trim(),
        phone: s.phone || '',
        checkInAt,
        checkOutAt,
        status: checkOutAt ? 'checked_out' : 'checked_in'
      });
    }
    const groups = Array.from(groupMap.values());
    res.json({ date, groups, stats: { checkins: totalCheckins, checkouts: totalCheckouts } });
  } catch (err) {
    console.error('workshopAttendanceToday error:', err);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// PATCH /workshops/students/:id/attendance-checkout — admin marks
// a student out manually when they forgot to scan. Body:
//   { date?: 'YYYY-MM-DD',   // defaults to today (Riyadh)
//     checkOutAt: 'HH:MM' | 'HH:MM:SS' | ISO | null }
// null clears the check-out. Requires a matching check-in for that
// date (either from a scan or a print-card side-effect).
exports.setWorkshopCheckout = async (req, res) => {
  try {
    const student = await WorkshopStudent.findByPk(req.params.id);
    if (!student) return res.status(404).json({ message: 'Student not found' });

    const date = req.body?.date || _todayStrRiyadh();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
      return res.status(400).json({ message: 'Invalid date format' });
    }

    const raw = req.body?.checkOutAt;
    const clearing = raw === null || raw === undefined || String(raw).trim() === '';

    let newOutAt = null;
    if (!clearing) {
      const str = String(raw).trim();
      if (/^\d{2}:\d{2}(:\d{2})?$/.test(str)) {
        const timeStr = str.length === 5 ? `${str}:00` : str;
        newOutAt = new Date(`${date}T${timeStr}+03:00`);
      } else {
        newOutAt = new Date(str);
      }
      if (!newOutAt || isNaN(newOutAt.getTime())) {
        return res.status(400).json({
          message: 'Invalid time format',
          messageAr: 'صيغة الوقت غير صالحة'
        });
      }
    }

    const dates = Array.isArray(student.attendanceDates) ? [...student.attendanceDates] : [];
    const scans = Array.isArray(student.attendanceScans) ? [...student.attendanceScans] : [];
    const idx = scans.findIndex(s => s?.date === date);

    if (idx === -1) {
      return res.status(400).json({
        message: 'No check-in recorded for this date',
        messageAr: 'لا يوجد تسجيل دخول لهذا اليوم'
      });
    }

    const existing = scans[idx];
    const checkInAt = existing.checkInAt || existing.scannedAt || null;

    if (newOutAt && checkInAt && newOutAt < new Date(checkInAt)) {
      return res.status(400).json({
        message: 'Check-out cannot be before check-in',
        messageAr: 'وقت الخروج يجب أن يكون بعد وقت الدخول'
      });
    }

    scans[idx] = {
      date,
      checkInAt,
      checkOutAt: newOutAt ? newOutAt.toISOString() : null
    };
    if (!dates.includes(date)) dates.push(date);

    student.setDataValue('attendanceScans', scans);
    student.setDataValue('attendanceDates', dates);
    student.changed('attendanceScans', true);
    student.changed('attendanceDates', true);
    await student.save();

    res.json({
      message: newOutAt ? 'Check-out saved' : 'Check-out cleared',
      record: {
        date,
        checkInAt,
        checkOutAt: newOutAt ? newOutAt.toISOString() : null
      }
    });
  } catch (err) {
    console.error('setWorkshopCheckout error:', err);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// DELETE /workshops/students/attendance/today — clears today's date
// from every student that has it. Matches the shared Clear-Today
// button behaviour of the other attendance types.
exports.clearWorkshopAttendanceToday = async (req, res) => {
  try {
    const date = _todayStrRiyadh();
    const students = await WorkshopStudent.findAll();
    let count = 0;
    for (const s of students) {
      const dates = Array.isArray(s.attendanceDates) ? s.attendanceDates : [];
      if (!dates.includes(date)) continue;
      const newDates = dates.filter(d => d !== date);
      const scans = Array.isArray(s.attendanceScans) ? s.attendanceScans : [];
      const newScans = scans.filter(x => x?.date !== date);
      s.setDataValue('attendanceDates', newDates);
      s.setDataValue('attendanceScans', newScans);
      s.changed('attendanceDates', true);
      s.changed('attendanceScans', true);
      if (newDates.length === 0) s.attended = false;
      await s.save();
      count++;
    }
    res.json({ message: 'Today cleared', date, count });
  } catch (err) {
    console.error('clearWorkshopAttendanceToday error:', err);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// Download certificate as PDF
// PUT /workshops/:id/certificate-design { templateId } — the design its
// students' certificates use (print, PDF, email); '' / null = the classic one.
exports.setCertificateDesign = async (req, res) => {
  try {
    const w = await Workshop.findByPk(req.params.id);
    if (!w) return res.status(404).json({ message: 'Workshop not found', messageAr: 'الورشة غير موجودة' });
    const raw = req.body ? req.body.templateId : null;
    const id = raw == null || raw === '' ? null : String(raw).slice(0, 64);
    if (id && !(await require('./certificateController').isTemplateId(id))) {
      return res.status(400).json({ message: 'Design not found', messageAr: 'التصميم غير موجود — ربما حُذف، حدّث القائمة' });
    }
    await w.update({ certificateTemplateId: id });
    res.json({ workshopId: w.workshopId, certificateTemplateId: id });
  } catch (error) {
    console.error('Error setting the certificate design:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// GET /workshops/students/:id/certificate-html — the student's certificate
// in the workshop's design, ready to print (409 when the workshop uses the
// classic certificate, printed by the admin page itself).
exports.certificateHtml = async (req, res) => {
  try {
    const student = await WorkshopStudent.findByPk(req.params.id, { include: [{ model: Workshop, as: 'workshop' }] });
    if (!student) return res.status(404).json({ message: 'Student not found', messageAr: 'الطالب غير موجود' });
    const blocked = survey.certificateBlock(student, student.workshop);
    if (blocked) return res.status(400).json(blocked);
    const designed = await require('./certificateController').workshopCertificate(student, student.workshop, { autoPrint: req.query.print !== '0' });
    if (!designed) return res.status(409).json({ message: 'Classic certificate', messageAr: 'الورشة تستخدم الشهادة الكلاسيكية' });
    res.set('Content-Type', 'text/html; charset=utf-8').set('Cache-Control', 'no-store').send(designed.html);
  } catch (error) {
    console.error('Error rendering the certificate:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

exports.downloadCertificatePdf = async (req, res) => {
  try {
    const { id } = req.params;
    const student = await WorkshopStudent.findByPk(id, {
      include: [{ model: Workshop, as: 'workshop' }]
    });
    if (!student) return res.status(404).json({ message: 'Student not found' });

    // Attendance (at least half the days) + the post-workshop survey.
    const blocked = survey.certificateBlock(student, student.workshop);
    if (blocked) return res.status(400).json(blocked);

    const name = `${student.firstName || ''} ${student.lastName || ''}`.trim();
    const certId = 'WS-' + (student.studentId || '').substring(0, 8).toUpperCase();
    const attendedDays = Array.isArray(student.attendanceDates) ? student.attendanceDates.length : 0;
    const startDateF = student.workshop.startDate ? student.workshop.startDate.split('-').reverse().join('/') : '';
    const workshop = student.workshop;

    // The design chosen for the workshop («تصميم الشهادة»), unless plain.
    if (!(req.query.plain === '1' || req.query.plain === 'true')) {
      const designed = await require('./certificateController').workshopCertificate(student, workshop);
      if (designed) {
        const { generatePdfFromHtml } = require('../utils/pdfGenerator');
        const pdf = await generatePdfFromHtml(designed.html, { landscape: designed.landscape });
        res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="certificate.pdf"; filename*=UTF-8''${encodeURIComponent(`شهادة - ${name}.pdf`)}`, 'Content-Length': pdf.length });
        return res.end(pdf);
      }
    }

    // "Plain" mode = content-only, meant to be printed on top of a
    // preprinted A4 landscape shell that already has the letterhead,
    // colorful outline, and logos. Uses the exact margins the admin
    // measured on the printed sheet (top 5, right 2, bottom 4, left 5
    // — in cm) so the text lands inside the empty area.
    if (req.query.plain === '1' || req.query.plain === 'true') {
      const printDate = new Date().toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', {
        year: 'numeric', month: '2-digit', day: '2-digit'
      });
      const plainHtml = `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8"><title>شهادة - ${name}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Amiri:wght@700&family=Cairo:wght@400;600;700;800&family=Aref+Ruqaa:wght@700&display=swap" rel="stylesheet">
<style>
  /* Margins tuned to compensate for the printer's over-margining
     observed on the physical print (left was landing 2.5cm past the
     target, bottom needed shrinking to 2cm). Actual printable area:
     297 - 2.5 - 2 = 252mm wide, 210 - 5 - 2 = 140mm tall. */
  @page { size: A4 landscape; margin: 5cm 2cm 2cm 2.5cm; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body {
    font-family: 'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif;
    color: #1e293b;
    background: #fff;
  }
  body { line-height: 1.45; -webkit-print-color-adjust: exact; print-color-adjust: exact; }

  .wrap {
    /* Hard-cap the printable area + hide overflow so nothing spills
       onto page 2. Sized to fill the new 252×140mm printable box. */
    width: 252mm; height: 140mm;
    text-align: center;
    display: flex; flex-direction: column;
    justify-content: space-between;
    position: relative;
    overflow: hidden;
    padding: 2mm 0;
  }

  .top    { display: flex; flex-direction: column; gap: 2.5mm; }
  .middle { display: flex; flex-direction: column; gap: 3mm; }

  /* Kicker with delicate side-flourishes */
  .kicker {
    font-size: 12pt;
    font-weight: 600;
    color: #667eea;
    letter-spacing: 0.5px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8mm;
    margin: 0 auto;
  }
  .kicker::before, .kicker::after {
    content: '';
    display: inline-block;
    width: 20mm; height: 1.2pt;
    background: linear-gradient(90deg, transparent, #667eea 40%, #e02529 100%);
    border-radius: 1pt;
  }
  .kicker::after {
    background: linear-gradient(90deg, #e02529 0%, #667eea 60%, transparent);
  }

  /* Name — the star of the certificate */
  .name-wrap { margin: 0; }
  .name {
    font-family: 'Aref Ruqaa', 'Amiri', 'Cairo', serif;
    font-size: 34pt;
    font-weight: 700;
    background: linear-gradient(135deg, #e02529 0%, #b91c1c 40%, #667eea 100%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    display: inline-block;
    padding: 0 10mm 3mm;
    position: relative;
    line-height: 1.15;
  }
  .name::after {
    content: '';
    position: absolute;
    left: 12%; right: 12%; bottom: 0;
    height: 1.6pt;
    background: linear-gradient(90deg, transparent, #eab308 15%, #e02529 50%, #eab308 85%, transparent);
    border-radius: 2pt;
  }

  /* Body paragraph */
  .body-text {
    font-size: 12pt;
    line-height: 1.7;
    color: #334155;
    max-width: 220mm;
    margin: 0 auto;
  }
  .body-text .hl {
    font-weight: 800;
    color: #e02529;
    background: linear-gradient(180deg, transparent 60%, rgba(224, 37, 41, 0.15) 60%);
    padding: 0 2mm;
  }
  .body-text .presenter {
    color: #667eea;
    font-weight: 700;
  }

  /* Colorful stat pills */
  .stats {
    display: flex;
    justify-content: center;
    gap: 8mm;
    flex-wrap: nowrap;
  }
  .stat {
    padding: 2.5mm 8mm;
    border-radius: 4mm;
    color: #fff;
    min-width: 36mm;
    text-align: center;
    box-shadow: 0 1pt 2pt rgba(0,0,0,0.06);
  }
  .stat .lbl { font-size: 9pt; opacity: 0.92; letter-spacing: 0.3px; }
  .stat .val { font-size: 16pt; font-weight: 800; line-height: 1.15; margin-top: 0.6mm; }
  .stat.hours { background: linear-gradient(135deg, #e02529 0%, #ff6b6b 100%); }
  .stat.days  { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); }
  .stat.date  { background: linear-gradient(135deg, #f59e0b 0%, #eab308 100%); }

  /* Poem */
  .poem {
    font-family: 'Amiri', 'Cairo', serif;
    font-size: 12pt;
    font-style: italic;
    font-weight: 700;
    color: #b45309;
    letter-spacing: 0.3px;
  }
  .poem::before, .poem::after {
    color: #eab308;
    font-weight: 800;
    margin: 0 3mm;
    opacity: 0.85;
  }
  .poem::before { content: '❋'; }
  .poem::after  { content: '❋'; }

  /* Signature + stamp row */
  .sig-row {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    padding: 0 8mm;
    margin-top: 2mm;
  }
  .signature {
    text-align: center;
    min-width: 80mm;
  }
  .sig-line {
    height: 1pt;
    background: linear-gradient(90deg, transparent, #334155 20%, #334155 80%, transparent);
    margin-bottom: 2mm;
    width: 70mm;
    margin-left: auto;
    margin-right: auto;
  }
  .sig-title {
    font-size: 10pt;
    color: #64748b;
    font-weight: 600;
    letter-spacing: 0.3px;
  }
  .sig-name {
    font-size: 12.5pt;
    color: #0f172a;
    font-weight: 800;
    margin-top: 1mm;
  }

  /* Ink stamp — SVG circular, slightly rotated for realism */
  .stamp {
    width: 38mm; height: 38mm;
    transform: rotate(-8deg);
    opacity: 0.88;
    filter: contrast(0.95) saturate(1.1);
  }
  .stamp svg { width: 100%; height: 100%; display: block; }

  /* Footer strip */
  .foot {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 9pt;
    color: #94a3b8;
    padding-top: 2mm;
    border-top: 0.5pt solid #e2e8f0;
    letter-spacing: 0.3px;
  }
  .foot .id {
    font-family: 'Consolas', 'Courier New', monospace;
    background: linear-gradient(135deg, #f1f5f9, #e2e8f0);
    color: #475569;
    padding: 1mm 3mm;
    border-radius: 2mm;
    font-weight: 600;
  }
  .foot .date-badge {
    color: #667eea;
    font-weight: 700;
  }
</style></head><body>
  <div class="wrap">
    <div class="top">
      <div class="kicker">تشهد إدارة فاب لاب الأحساء بأن</div>
      <div class="name-wrap"><span class="name">${name}</span></div>
    </div>

    <div class="middle">
      <div class="body-text">
        قد أتم بنجاح الورشة التدريبية <span class="hl">"${workshop.title}"</span>${workshop.presenter ? `<br/>التي قدمها <span class="presenter">${workshop.presenter}</span>` : ''}<br/>
        ${workshop.objectives || 'واكتسب المعارف والمهارات المطلوبة'}
      </div>
      <div class="stats">
        ${workshop.totalHours ? `<div class="stat hours"><div class="lbl">ساعة تدريبية</div><div class="val">${workshop.totalHours}</div></div>` : ''}
        ${attendedDays > 0 ? `<div class="stat days"><div class="lbl">يوم حضور</div><div class="val">${attendedDays}</div></div>` : ''}
        ${startDateF ? `<div class="stat date"><div class="lbl">تاريخ البداية</div><div class="val">${startDateF}</div></div>` : ''}
      </div>
      <div class="poem">ومن سلك طريقاً يلتمس فيه علماً سهّل الله له به طريقاً إلى الجنة</div>
    </div>

    <div class="sig-row">
      <div class="signature">
        <div class="sig-line"></div>
        <div class="sig-title">المسؤول التنفيذي لفاب لاب الأحساء</div>
        <div class="sig-name">أ. زكي اللويم</div>
      </div>
      <div class="stamp">
        <svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <path id="arcTop" d="M 30 100 A 70 70 0 0 1 170 100" fill="none"/>
            <path id="arcBot" d="M 34 108 A 66 66 0 0 0 166 108" fill="none"/>
          </defs>
          <!-- outer ring -->
          <circle cx="100" cy="100" r="88" fill="none" stroke="#b91c1c" stroke-width="4"/>
          <!-- inner ring -->
          <circle cx="100" cy="100" r="72" fill="none" stroke="#b91c1c" stroke-width="1.8"/>
          <!-- decorative dots between rings -->
          <circle cx="100" cy="20"  r="1.8" fill="#b91c1c"/>
          <circle cx="100" cy="180" r="1.8" fill="#b91c1c"/>
          <circle cx="20"  cy="100" r="1.8" fill="#b91c1c"/>
          <circle cx="180" cy="100" r="1.8" fill="#b91c1c"/>
          <!-- Arabic label on top arc -->
          <text font-family="'Cairo', Tahoma, Arial, sans-serif" font-size="15" font-weight="800" fill="#b91c1c" letter-spacing="1">
            <textPath href="#arcTop" startOffset="50%" text-anchor="middle">
              فاب لاب الأحساء
            </textPath>
          </text>
          <!-- English label on bottom arc -->
          <text font-family="'Cairo', Tahoma, Arial, sans-serif" font-size="10" font-weight="700" fill="#b91c1c" letter-spacing="2">
            <textPath href="#arcBot" startOffset="50%" text-anchor="middle">
              FABLAB AL-AHSA
            </textPath>
          </text>
          <!-- center emblem: gear-ish star -->
          <g transform="translate(100,105)">
            <polygon fill="#b91c1c" opacity="0.85"
              points="0,-22 5,-7 21,-7 8,3 13,18 0,9 -13,18 -8,3 -21,-7 -5,-7"/>
            <circle r="4" fill="#fff"/>
          </g>
          <!-- small side stars between the two rings -->
          <text x="60" y="105" font-size="10" fill="#b91c1c" text-anchor="middle" font-weight="800">★</text>
          <text x="140" y="105" font-size="10" fill="#b91c1c" text-anchor="middle" font-weight="800">★</text>
        </svg>
      </div>
    </div>

    <div class="foot">
      <div class="id">${certId}</div>
      <div class="date-badge">تاريخ الإصدار: ${printDate}</div>
    </div>
  </div>
</body></html>`;

      const { generatePdfFromHtml } = require('../utils/pdfGenerator');
      const pdfBuffer = await generatePdfFromHtml(plainHtml, { landscape: true });
      // Content-Disposition header values must be ASCII. Use a fixed
      // ASCII fallback filename plus an RFC 5987 UTF-8 filename* so
      // browsers still save the Arabic name.
      const asciiFallback = `certificate_plain_${(student.studentId || 'student').slice(0, 8)}.pdf`;
      const utf8Name = encodeURIComponent(`شهادة_${name || 'الطالب'}.pdf`);
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${asciiFallback}"; filename*=UTF-8''${utf8Name}`,
        'Content-Length': pdfBuffer.length
      });
      return res.end(pdfBuffer);
    }

    const certHtml = `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8"><title>شهادة - ${name}</title>
<style>@page{size:A4 landscape;margin:0;}*{margin:0;padding:0;box-sizing:border-box;}html,body{width:297mm;height:210mm;overflow:hidden;}
body{font-family:'Segoe UI',Tahoma,Arial,sans-serif;background:linear-gradient(135deg,#667eea 0%,#764ba2 50%,#f093fb 100%);display:flex;align-items:center;justify-content:center;padding:10mm;}
.cert{width:277mm;height:190mm;background:linear-gradient(145deg,#fff,#f8fafc);border-radius:16px;position:relative;overflow:hidden;}
.cert::before{content:'';position:absolute;inset:0;border:6px solid transparent;border-image:linear-gradient(135deg,#e02529,#ff6b6b,#feca57,#48dbfb,#e02529) 1;pointer-events:none;}
.dc{position:absolute;border-radius:50%;opacity:0.1;}.d1{width:200px;height:200px;background:#e02529;top:-50px;right:-50px;}.d2{width:150px;height:150px;background:#667eea;bottom:-30px;left:-30px;}.d3{width:100px;height:100px;background:#feca57;top:50%;left:20px;transform:translateY(-50%);}
.inner{padding:20mm 25mm;height:100%;display:flex;flex-direction:column;position:relative;z-index:1;}
.hdr{display:flex;justify-content:space-between;align-items:center;margin-bottom:12mm;}.logo{height:85px;}
.hc{text-align:center;flex:1;padding:0 20px;}.on{font-size:11px;color:#64748b;letter-spacing:2px;margin-bottom:5px;}
.ct{font-size:44px;font-weight:800;color:#e02529;margin-bottom:4px;}
.cs{font-size:16px;color:#475569;font-weight:500;letter-spacing:3px;}
.div{height:4px;background:linear-gradient(90deg,#e02529,#ff6b6b,#feca57,#48dbfb,#667eea,#764ba2);border-radius:2px;margin-bottom:10mm;}
.mc{text-align:center;flex:1;display:flex;flex-direction:column;justify-content:center;}
.pt{font-size:14px;color:#64748b;margin-bottom:8px;}
.vn{font-size:42px;font-weight:700;color:#1e293b;margin-bottom:12px;border-bottom:4px solid #e02529;display:inline-block;padding-bottom:6px;}
.at{font-size:15px;line-height:1.8;color:#475569;max-width:600px;margin:15px auto;}.hl{color:#e02529;font-weight:700;font-size:17px;}
.sc{display:flex;justify-content:center;gap:30px;margin:12px 0;}
.st{background:linear-gradient(135deg,#e02529,#ff6b6b);color:#fff;padding:12px 30px;border-radius:12px;text-align:center;min-width:140px;}
.st.a{background:linear-gradient(135deg,#667eea,#764ba2);}.st.g{background:linear-gradient(135deg,#f59e0b,#fbbf24);}
.sv{font-size:22px;font-weight:700;}.sl{font-size:10px;opacity:0.9;margin-top:2px;}
.ty{font-size:13px;color:#64748b;margin-top:10px;font-style:italic;}.hd{color:#e02529;font-weight:600;}
.fs{display:flex;justify-content:space-between;align-items:flex-end;margin-top:auto;padding-top:10mm;}
.ci{font-family:monospace;font-size:10px;color:#94a3b8;background:#f1f5f9;padding:6px 14px;border-radius:20px;display:inline-block;}
.cd{font-size:10px;color:#94a3b8;margin-top:5px;}.of{text-align:center;flex:1;font-size:10px;color:#94a3b8;}
.rb{position:absolute;top:25px;left:-35px;width:150px;height:30px;background:linear-gradient(135deg,#e02529,#c41e24);transform:rotate(-45deg);display:flex;align-items:center;justify-content:center;color:#fff;font-size:10px;font-weight:600;}
</style></head><body><div class="cert">
<div class="dc d1"></div><div class="dc d2"></div><div class="dc d3"></div>
<div class="rb">متدرب متميز</div>
<div class="inner"><div class="hdr"><div><img src="https://fablabsahsa.com/found.png" class="logo"/></div><div class="hc"><div class="on">مؤسسة عبدالمنعم الراشد الإنسانية</div><div class="ct">شهادة إتمام ورشة</div><div class="cs">WORKSHOP CERTIFICATE</div></div><div><img src="https://fablabsahsa.com/fablab.png" class="logo"/></div></div>
<div class="div"></div>
<div class="mc"><div class="pt">تشهد إدارة فاب لاب الأحساء بأن</div><div class="vn">${name}</div>
<div class="at">قد أتم بنجاح الورشة التدريبية <span class="hl">"${workshop.title}"</span>${workshop.presenter ? `<br/>التي قدمها <b>${workshop.presenter}</b>` : ''}<br/>${workshop.objectives || 'واكتسب المعارف والمهارات المطلوبة'}</div>
<div class="sc">${workshop.totalHours ? `<div class="st"><div class="sv">${workshop.totalHours}</div><div class="sl">ساعة تدريبية</div></div>` : ''}${attendedDays > 0 ? `<div class="st a"><div class="sv">${attendedDays}</div><div class="sl">يوم حضور</div></div>` : ''}${startDateF ? `<div class="st g"><div class="sv">${startDateF}</div><div class="sl">تاريخ البداية</div></div>` : ''}</div>
<div class="ty"><span class="hd">"ومن سلك طريقاً يلتمس فيه علماً سهّل الله له به طريقاً إلى الجنة"</span><br/>شكراً لحضورك وتفاعلك</div></div>
<div class="fs"><div><div class="ci">${certId}</div><div class="cd">${new Date().toLocaleDateString('ar-SA')}</div></div><div class="of">فاب لاب الأحساء — مختبر التصنيع الرقمي<br/>FABLAB Al-Ahsa</div><div style="width:140px;"></div></div>
</div></div></body></html>`;

    const { generatePdfFromHtml } = require('../utils/pdfGenerator');
    const pdfBuffer = await generatePdfFromHtml(certHtml, { landscape: true });

    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="certificate.pdf"',
      'Content-Length': pdfBuffer.length
    });
    res.end(pdfBuffer);
  } catch (error) {
    console.error('Download certificate PDF error:', error);
    res.status(500).json({ message: 'Error generating PDF. Make sure Chromium is installed on the server.' });
  }
};

// Download formal invoice PDF (Arabic)
exports.downloadInvoicePdf = async (req, res) => {
  try {
    const { id } = req.params;
    const discountInput = parseFloat(req.query.discount);
    const discount = !isNaN(discountInput) && discountInput > 0 ? discountInput : 0;
    const discountType = (req.query.discountType === 'percent') ? 'percent' : 'amount'; // amount = SAR, percent = %
    const approverRaw = (req.query.approver || '').toString().trim().slice(0, 80);
    const approver = approverRaw.replace(/[<>]/g, ''); // basic sanitization (HTML rendered later)

    const student = await WorkshopStudent.findByPk(id, {
      include: [{ model: Workshop, as: 'workshop' }]
    });
    if (!student) return res.status(404).json({ message: 'Student not found', messageAr: 'الطالب غير موجود' });

    const ws = student.workshop || {};
    const price = Number(ws.price || 0);
    const discountValue = discountType === 'percent'
      ? (price * Math.min(discount, 100) / 100)
      : Math.min(discount, price);
    const subtotal = price;
    const total = Math.max(0, price - discountValue);

    const fmt = (n) => new Intl.NumberFormat('ar-SA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
    // The invoice number keeps the registration year (not the download year).
    const invoiceNo = 'FAB-' + (student.studentId || '').substring(0, 8).toUpperCase() + '-' + require('../utils/platformYear').yearOf(student.createdAt || Date.now());
    const issueDate = new Date().toLocaleDateString('ar-SA-u-ca-gregory', { year: 'numeric', month: 'long', day: 'numeric' });
    const issueDateG = new Date().toISOString().split('T')[0];

    const fullName = `${student.firstName || ''} ${student.lastName || ''}`.trim() || student.name || '—';
    const startDateF = ws.startDate ? ws.startDate : '';
    const endDateF = ws.endDate ? ws.endDate : '';
    const dateRange = startDateF && endDateF && startDateF !== endDateF
      ? `${startDateF} → ${endDateF}` : (startDateF || '—');

    const isPaid = student.paymentStatus === 'verified';
    const html = `<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
<meta charset="UTF-8">
<title>فاتورة - ${fullName}</title>
<style>
@page { size: A4; margin: 0; }
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: 210mm; height: 297mm; }
body {
  font-family: 'Segoe UI', Tahoma, Arial, sans-serif;
  background: #ffffff;
  color: #0f172a;
  padding: 8mm 10mm 8mm;
  position: relative;
  font-size: 9.5pt;
  line-height: 1.4;
  height: 297mm;
  overflow: hidden;
}
body::before {
  content: '';
  position: fixed;
  top: 50%; left: 50%;
  width: 110mm; height: 110mm;
  transform: translate(-50%, -50%) rotate(-18deg);
  background-image: url('https://fablabsahsa.com/fablab.png');
  background-size: contain;
  background-repeat: no-repeat;
  background-position: center;
  opacity: 0.035;
  z-index: 0;
}
.sheet { position: relative; z-index: 1; }
/* Header band */
.hdr {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 4mm;
  border-bottom: 2.5px solid #1a56db;
  margin-bottom: 5mm;
}
.hdr .logos { display: flex; align-items: center; gap: 4mm; }
.hdr img { height: 16mm; object-fit: contain; }
.hdr .institution {
  text-align: center;
  flex: 1;
  padding: 0 4mm;
}
.hdr .institution .org {
  font-size: 9pt;
  color: #475569;
  margin-bottom: 1mm;
}
.hdr .institution .name {
  font-size: 15pt;
  font-weight: 800;
  color: #0f172a;
  letter-spacing: -0.01em;
}
.hdr .institution .sub {
  font-size: 8pt;
  color: #64748b;
  letter-spacing: 0.05em;
  margin-top: 0.5mm;
}

/* Title row */
.title-row {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  margin-bottom: 5mm;
}
.title-row .invoice-title {
  font-size: 22pt;
  font-weight: 800;
  color: #1a56db;
  letter-spacing: -0.02em;
  line-height: 1;
}
.title-row .invoice-title .en {
  font-size: 8pt;
  color: #64748b;
  font-weight: 500;
  letter-spacing: 0.18em;
  display: block;
  margin-top: 1mm;
}
.title-row .invoice-meta {
  text-align: left;
  font-size: 9pt;
}
.title-row .invoice-meta .row {
  display: flex;
  justify-content: space-between;
  gap: 6mm;
  margin-bottom: 1mm;
  min-width: 70mm;
}
.title-row .invoice-meta .label { color: #64748b; font-weight: 500; }
.title-row .invoice-meta .value { color: #0f172a; font-weight: 700; }
.invoice-no-pill {
  display: inline-block;
  padding: 1mm 3mm;
  background: linear-gradient(135deg, #1a56db, #3b82f6);
  color: #fff;
  border-radius: 4px;
  font-family: 'Courier New', monospace;
  font-size: 9pt;
  font-weight: 700;
  letter-spacing: 0.05em;
}

/* PAID/UNPAID stamp — positioned absolutely */
.status-stamp {
  position: absolute;
  top: 60mm;
  left: 18mm;
  width: 50mm;
  height: 25mm;
  border: 3px solid;
  border-radius: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  font-weight: 800;
  font-family: 'Arial Black', sans-serif;
  letter-spacing: 0.08em;
  transform: rotate(-12deg);
  opacity: 0.85;
  z-index: 10;
  line-height: 1.1;
  font-size: 14pt;
}
.status-stamp.paid {
  border-color: #16a34a;
  color: #16a34a;
}
.status-stamp.unpaid {
  border-color: #dc2626;
  color: #dc2626;
}
.status-stamp .en {
  font-size: 8pt;
  font-weight: 600;
  display: block;
  margin-top: 1mm;
  letter-spacing: 0.18em;
}

/* Two-column info section */
.info-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4mm;
  margin-bottom: 5mm;
}
.info-card {
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  padding: 3.5mm;
  background: #f8fafc;
}
.info-card h3 {
  font-size: 10pt;
  font-weight: 700;
  color: #1a56db;
  margin-bottom: 2.5mm;
  padding-bottom: 1.5mm;
  border-bottom: 1px solid #cbd5e1;
  display: flex;
  align-items: center;
  gap: 2mm;
}
.info-card h3::before {
  content: '';
  width: 2.5mm;
  height: 2.5mm;
  background: #1a56db;
  border-radius: 50%;
}
.info-card .field {
  display: flex;
  margin-bottom: 1.2mm;
  font-size: 8.5pt;
  line-height: 1.35;
}
.info-card .field .k {
  color: #64748b;
  width: 28mm;
  flex-shrink: 0;
  font-weight: 500;
}
.info-card .field .v {
  color: #0f172a;
  font-weight: 600;
  flex: 1;
  word-break: break-word;
}

/* Items table */
.items-table {
  width: 100%;
  border-collapse: collapse;
  margin-bottom: 4mm;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  overflow: hidden;
}
.items-table thead {
  background: linear-gradient(135deg, #1a56db, #3b82f6);
}
.items-table th {
  color: #fff;
  font-size: 9pt;
  font-weight: 700;
  padding: 2.5mm 4mm;
  text-align: right;
  letter-spacing: 0.02em;
}
.items-table th:last-child,
.items-table td:last-child { text-align: left; }
.items-table th:first-child,
.items-table td:first-child { text-align: center; width: 10mm; }
.items-table td {
  padding: 3mm 4mm;
  font-size: 9pt;
  border-bottom: 1px solid #f1f5f9;
}
.items-table tr:last-child td { border-bottom: none; }
.items-table .desc { font-weight: 600; color: #0f172a; font-size: 9pt; }
.items-table .desc-sub { color: #64748b; font-size: 7.5pt; margin-top: 0.5mm; }
.items-table .price { font-family: 'Courier New', monospace; font-weight: 700; color: #1a56db; }

/* Totals */
.totals {
  display: flex;
  justify-content: flex-start;
  margin-bottom: 4mm;
}
.totals .box {
  width: 80mm;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  overflow: hidden;
}
.totals .row {
  display: flex;
  justify-content: space-between;
  padding: 2mm 4mm;
  font-size: 9pt;
  border-bottom: 1px solid #f1f5f9;
}
.totals .row.discount { color: #15803d; }
.totals .row .label { color: #64748b; font-weight: 500; }
.totals .row .value { font-family: 'Courier New', monospace; font-weight: 700; color: #0f172a; }
.totals .row.discount .value { color: #15803d; }
.totals .row.approver-row {
  font-size: 8pt;
  padding: 0.5mm 4mm 1.5mm;
  border-top: 0;
  margin-top: -1mm;
  color: #475569;
}
.totals .row.approver-row .label { color: #94a3b8; font-weight: 500; font-size: 7.8pt; }
.totals .row.approver-row .value { color: #1e293b; font-family: inherit; font-weight: 600; font-size: 8pt; }
.totals .grand {
  background: linear-gradient(135deg, #1a56db, #3b82f6);
  color: #fff;
  padding: 3mm 4mm;
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: none;
}
.totals .grand .label { font-weight: 700; font-size: 10pt; }
.totals .grand .value { font-family: 'Courier New', monospace; font-weight: 800; font-size: 12pt; }

/* Payment status row + notes side by side */
.bottom-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4mm;
  margin-bottom: 4mm;
}
.payment-status-card {
  border: 1.5px solid;
  border-radius: 6px;
  padding: 3mm 4mm;
  font-size: 8.5pt;
}
.payment-status-card.paid {
  background: #f0fdf4;
  border-color: #16a34a;
  color: #14532d;
}
.payment-status-card.unpaid {
  background: #fef2f2;
  border-color: #dc2626;
  color: #7f1d1d;
}
.payment-status-card .label {
  font-weight: 700;
  font-size: 9pt;
  margin-bottom: 1mm;
  display: flex;
  align-items: center;
  gap: 2mm;
}
.payment-status-card .label::before {
  content: '';
  width: 2.5mm;
  height: 2.5mm;
  border-radius: 50%;
  background: currentColor;
}
.notes {
  background: #fffbeb;
  border-right: 3px solid #f59e0b;
  padding: 3mm 4mm;
  border-radius: 4px;
  font-size: 8pt;
  color: #78350f;
  line-height: 1.5;
}
.notes b { color: #92400e; display: block; margin-bottom: 1mm; }

/* Signature & footer */
.sig-row {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  margin-bottom: 3mm;
  gap: 6mm;
}
.sig {
  flex: 1;
  text-align: center;
}
.sig .line {
  border-top: 1.5px solid #94a3b8;
  margin: 8mm 4mm 1mm;
}
.sig .label {
  font-size: 8pt;
  color: #64748b;
}
.stamp {
  width: 24mm;
  height: 24mm;
  border: 2px solid #1a56db;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  font-size: 7pt;
  color: #1a56db;
  font-weight: 700;
  transform: rotate(-12deg);
  opacity: 0.6;
  line-height: 1.3;
}

.footer {
  border-top: 1px solid #e2e8f0;
  padding-top: 2.5mm;
  display: flex;
  justify-content: space-between;
  font-size: 7pt;
  color: #94a3b8;
}
.footer .center { text-align: center; flex: 1; }
.footer .ltr { direction: ltr; }
</style>
</head>
<body>
<div class="sheet">
  <!-- Header -->
  <div class="hdr">
    <div class="logos">
      <img src="https://fablabsahsa.com/fablab.png" alt="FabLab" />
    </div>
    <div class="institution">
      <div class="org">مؤسسة عبدالمنعم الراشد الإنسانية</div>
      <div class="name">فاب لاب الأحساء</div>
      <div class="sub">FABLAB AL-AHSA · DIGITAL FABRICATION LAB</div>
    </div>
    <div class="logos">
      <img src="https://fablabsahsa.com/found.png" alt="مؤسسة الراشد" />
    </div>
  </div>

  <!-- Title + Meta -->
  <div class="title-row">
    <div class="invoice-title">فــاتـــورة<span class="en">INVOICE</span></div>
    <div class="invoice-meta">
      <div class="row"><span class="label">رقم الفاتورة</span><span class="value"><span class="invoice-no-pill">${invoiceNo}</span></span></div>
      <div class="row"><span class="label">تاريخ الإصدار</span><span class="value">${issueDate}</span></div>
      <div class="row"><span class="label">التاريخ الميلادي</span><span class="value" style="direction:ltr;">${issueDateG}</span></div>
    </div>
  </div>

  <!-- Diagonal status stamp -->
  <div class="status-stamp ${isPaid ? 'paid' : 'unpaid'}">
    ${isPaid ? 'مدفوعة<span class="en">PAID</span>' : 'غير مدفوعة<span class="en">UNPAID</span>'}
  </div>

  <!-- Customer + Workshop info -->
  <div class="info-grid">
    <div class="info-card">
      <h3>بيانات العميل</h3>
      <div class="field"><span class="k">الاسم الكامل</span><span class="v">${fullName}</span></div>
      ${student.nationalId ? `<div class="field"><span class="k">رقم الهوية</span><span class="v" style="direction:ltr;text-align:right;">${student.nationalId}</span></div>` : ''}
      ${student.phone ? `<div class="field"><span class="k">الجوال</span><span class="v" style="direction:ltr;text-align:right;">${student.phone}</span></div>` : ''}
      ${student.email ? `<div class="field"><span class="k">البريد الإلكتروني</span><span class="v" style="direction:ltr;text-align:right;font-size:9pt;">${student.email}</span></div>` : ''}
      ${student.city ? `<div class="field"><span class="k">المدينة</span><span class="v">${student.city}</span></div>` : ''}
      ${student.gender ? `<div class="field"><span class="k">الجنس</span><span class="v">${student.gender === 'male' ? 'ذكر' : 'أنثى'}</span></div>` : ''}
    </div>
    <div class="info-card">
      <h3>بيانات الورشة</h3>
      <div class="field"><span class="k">عنوان الورشة</span><span class="v">${ws.title || '—'}</span></div>
      ${ws.presenter ? `<div class="field"><span class="k">المقدّم</span><span class="v">${ws.presenter}</span></div>` : ''}
      <div class="field"><span class="k">التاريخ</span><span class="v" style="direction:ltr;text-align:right;">${dateRange}</span></div>
      ${ws.totalHours ? `<div class="field"><span class="k">الساعات</span><span class="v">${ws.totalHours} ساعة تدريبية</span></div>` : ''}
      ${ws.location ? `<div class="field"><span class="k">المكان</span><span class="v">${ws.location}</span></div>` : ''}
      ${student.invoiceNumber ? `<div class="field"><span class="k">مرجع التسجيل</span><span class="v" style="direction:ltr;text-align:right;font-family:'Courier New',monospace;font-size:9pt;">${student.invoiceNumber}</span></div>` : ''}
    </div>
  </div>

  <!-- Items table -->
  <table class="items-table">
    <thead>
      <tr>
        <th>#</th>
        <th>الوصف</th>
        <th>الكمية</th>
        <th>السعر (ر.س)</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>1</td>
        <td>
          <div class="desc">رسوم التسجيل في ورشة "${ws.title || ''}"</div>
          <div class="desc-sub">${ws.totalHours ? `${ws.totalHours} ساعة تدريبية · ` : ''}${dateRange}</div>
        </td>
        <td style="text-align:center;">1</td>
        <td><span class="price">${fmt(price)}</span></td>
      </tr>
    </tbody>
  </table>

  <!-- Totals -->
  <div class="totals">
    <div class="box">
      <div class="row">
        <span class="label">المجموع الفرعي</span>
        <span class="value">${fmt(subtotal)} ر.س</span>
      </div>
      ${discountValue > 0 ? `
        <div class="row discount">
          <span class="label">الخصم${discountType === 'percent' ? ` (${discount}%)` : ''}</span>
          <span class="value">- ${fmt(discountValue)} ر.س</span>
        </div>
        ${approver ? `
        <div class="row approver-row">
          <span class="label">اعتمد الخصم</span>
          <span class="value approver-name">${approver}</span>
        </div>
        ` : ''}
      ` : ''}
      <div class="grand">
        <span class="label">الإجمالي المستحق</span>
        <span class="value">${fmt(total)} ر.س</span>
      </div>
    </div>
  </div>

  <!-- Status + Notes side by side -->
  <div class="bottom-row">
    <div class="payment-status-card ${isPaid ? 'paid' : 'unpaid'}">
      <div class="label">حالة الدفع · Payment Status</div>
      <div>${isPaid
        ? 'تم استلام كامل المبلغ المستحق. الفاتورة مدفوعة.'
        : 'لم يتم استلام المبلغ بعد. الفاتورة غير مدفوعة.'}</div>
      <div style="margin-top:1mm;font-size:8pt;opacity:0.85;">
        ${isPaid ? 'Amount received in full.' : 'Payment is still pending.'}
      </div>
    </div>
    <div class="notes">
      <b>ملاحظات</b>
      وثيقة رسمية من فاب لاب الأحساء. الرسوم غير مستردة بعد بدء الورشة.
      يرجى الاحتفاظ بنسخة للمراجعة.
    </div>
  </div>

  <!-- Signatures + stamp -->
  <div class="sig-row">
    <div class="sig">
      <div class="line"></div>
      <div class="label">توقيع المتدرب</div>
    </div>
    <div class="stamp">ختم<br>فاب لاب الأحساء<br>FABLAB AHSA</div>
    <div class="sig">
      <div class="line"></div>
      <div class="label">توقيع المسؤول</div>
    </div>
  </div>

  <!-- Footer -->
  <div class="footer">
    <div>fablabsahsa.com</div>
    <div class="center">شكراً لاختياركم فاب لاب الأحساء</div>
    <div class="ltr">FABLAB Al-Ahsa · ${require('../utils/platformYear').yearOf(student.createdAt || Date.now())}</div>
  </div>
</div>
</body>
</html>`;

    const { generatePdfFromHtml } = require('../utils/pdfGenerator');
    const pdfBuffer = await generatePdfFromHtml(html, { landscape: false, format: 'A4' });

    const safeName = fullName.replace(/[^؀-ۿa-zA-Z0-9]+/g, '_').substring(0, 40) || 'student';
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename*=UTF-8''invoice_${invoiceNo}_${encodeURIComponent(safeName)}.pdf`,
      'Content-Length': pdfBuffer.length
    });
    res.end(pdfBuffer);
  } catch (error) {
    console.error('Download invoice PDF error:', error);
    res.status(500).json({
      message: 'Error generating invoice',
      messageAr: 'خطأ في إنشاء الفاتورة',
      detail: String(error?.message || error).slice(0, 200)
    });
  }
};

// Send certificate via email
exports.sendCertificate = async (req, res) => {
  try {
    const { id } = req.params;
    const student = await WorkshopStudent.findByPk(id, {
      include: [{ model: Workshop, as: 'workshop' }]
    });
    if (!student) return res.status(404).json({ message: 'Student not found' });
    if (!student.email) return res.status(400).json({ message: 'Student has no email', messageAr: 'الطالب ليس لديه بريد إلكتروني' });

    const blocked = survey.certificateBlock(student, student.workshop);
    if (blocked && blocked.code === 'SURVEY_REQUIRED') {
      // Send the survey instead; the certificate follows automatically
      // when the student submits it.
      try {
        await sendWorkshopSurveyEmail(student.email, student, student.workshop, survey.surveyUrl(student.studentId));
        return res.status(409).json({
          code: 'SURVEY_REQUIRED',
          surveyEmailed: true,
          message: 'The student has not filled the survey yet — the survey link was emailed; the certificate is sent automatically once it is submitted',
          messageAr: 'لم يعبّئ الطالب الاستبيان بعد — أُرسل رابط الاستبيان إلى بريده، وستُرسل الشهادة تلقائياً بعد تعبئته'
        });
      } catch (e) {
        console.error('Survey email failed:', e.message);
        return res.status(400).json(blocked);
      }
    }
    if (blocked) return res.status(400).json(blocked);

    await sendCertificateEmail(student.email, student, student.workshop);
    await student.update({ certificateSentAt: new Date() });
    res.json({ message: 'Certificate sent', messageAr: 'تم إرسال الشهادة' });
  } catch (error) {
    console.error('Send certificate error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.getMyWorkshops = async (req, res) => {
  try {
    const employeeId = req.employee.employeeId;

    const workshops = await Workshop.findAll({
      where: { assignedEmployeeId: employeeId },
      // The employee dashboard never renders the cover photo or the
      // students' payment receipts. Both are base64 blobs (one photo
      // is ~500 KB), so an employee with many workshops was pulling
      // tens of MB here and the dashboard hung on slow connections.
      attributes: { exclude: ['photo'] },
      include: [
        {
          model: WorkshopStudent,
          as: 'students',
          attributes: { exclude: ['paymentProof', 'idPhoto'] }
        }
      ],
      order: [['startDate', 'DESC']]
    });

    res.json(workshops);
  } catch (error) {
    console.error('Error fetching employee workshops:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// Mark attendance (employee) - verifies workshop assignment
exports.markAttendanceEmployee = async (req, res) => {
  try {
    const { id } = req.params;
    const { attended } = req.body;
    const employeeId = req.employee.employeeId;

    const student = await WorkshopStudent.findByPk(id, {
      include: [{
        model: Workshop,
        as: 'workshop',
        attributes: ['workshopId', 'assignedEmployeeId']
      }]
    });

    if (!student) {
      return res.status(404).json({
        message: 'Student not found',
        messageAr: 'الطالب غير موجود'
      });
    }

    if (!student.workshop || student.workshop.assignedEmployeeId !== employeeId) {
      return res.status(403).json({
        message: 'You are not assigned to this workshop',
        messageAr: 'لم يتم تعيينك لهذه الورشة'
      });
    }

    const { date, present } = req.body;
    const today = date || new Date().toISOString().split('T')[0];
    let dates = Array.isArray(student.attendanceDates) ? [...student.attendanceDates] : [];
    if (present) {
      if (!dates.includes(today)) dates.push(today);
    } else {
      dates = dates.filter(d => d !== today);
    }
    await student.update({ attendanceDates: dates, attended: dates.length > 0 });

    res.json(student);
  } catch (error) {
    console.error('Error marking attendance (employee):', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// Rate student (employee) - verifies workshop assignment
exports.rateStudentEmployee = async (req, res) => {
  try {
    const { id } = req.params;
    const { performanceRating, performanceNotes } = req.body;
    const employeeId = req.employee.employeeId;

    const student = await WorkshopStudent.findByPk(id, {
      include: [{
        model: Workshop,
        as: 'workshop',
        attributes: ['workshopId', 'assignedEmployeeId']
      }]
    });

    if (!student) {
      return res.status(404).json({
        message: 'Student not found',
        messageAr: 'الطالب غير موجود'
      });
    }

    if (!student.workshop || student.workshop.assignedEmployeeId !== employeeId) {
      return res.status(403).json({
        message: 'You are not assigned to this workshop',
        messageAr: 'لم يتم تعيينك لهذه الورشة'
      });
    }

    if (performanceRating !== undefined && (performanceRating < 1 || performanceRating > 5)) {
      return res.status(400).json({
        message: 'Rating must be between 1 and 5',
        messageAr: 'التقييم يجب أن يكون بين 1 و 5'
      });
    }

    await student.update({
      performanceRating: performanceRating !== undefined ? performanceRating : student.performanceRating,
      performanceNotes: performanceNotes !== undefined ? performanceNotes : student.performanceNotes
    });

    res.json(student);
  } catch (error) {
    console.error('Error rating student (employee):', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// ─────────────── Education workshops (unique shareable URL) ───────────────

// GET /workshops/edu/:id — public, no auth. Returns the education
// workshop's public-facing details for the /workshop/:id shareable
// registration page. 404 for non-education workshops so the URL
// isn't a discovery vector.
exports.getEducationWorkshop = async (req, res) => {
  try {
    const workshop = await Workshop.findByPk(req.params.id, {
      attributes: [
        'workshopId', 'title', 'description', 'presenter', 'startDate', 'endDate',
        'startTime', 'endTime', 'totalHours', 'content', 'objectives', 'photo',
        'maxParticipants', 'price', 'color', 'minAge', 'maxAge',
        'isEducation', 'room', 'registrationEnabled', 'registrationForceOpen', 'status', 'isActive'
      ],
      include: [{
        model: WorkshopStudent, as: 'students', attributes: ['studentId']
      }]
    });
    if (!workshop || !workshop.isEducation) {
      return res.status(404).json({
        message: 'Education workshop not found',
        messageAr: 'الورشة التعليمية غير موجودة'
      });
    }
    const studentCount = (workshop.students || []).length;
    const spotsRemaining = workshop.maxParticipants
      ? Math.max(0, workshop.maxParticipants - studentCount)
      : null;

    const { students, ...rest } = workshop.toJSON();
    const closedReason = _closedReason(workshop, studentCount);
    const teacherClosedReason = _closedReason(workshop, studentCount, { forTeacher: true });
    const rooms = await _eduRoomAvailability(workshop);
    res.json({
      ...rest,
      studentCount,
      spotsRemaining,
      // Explicit flags so the client can render the right message.
      isOpen: !closedReason,
      closedReason,
      teacherIsOpen: !teacherClosedReason,
      teacherClosedReason,
      registrationDeadline: eduDeadline(workshop)?.toISOString() || null,
      forceOpen: !!workshop.registrationForceOpen,
      // Which other workshop holds a room stays private.
      rooms: rooms.map(({ takenBy, ...r }) => r)
    });
  } catch (error) {
    console.error('getEducationWorkshop:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// PATCH /workshops/:id/registration-enabled — admin toggle. body: { enabled: bool }
exports.toggleRegistration = async (req, res) => {
  try {
    const workshop = await Workshop.findByPk(req.params.id);
    if (!workshop) return res.status(404).json({ message: 'Workshop not found' });
    const enabled = !!req.body?.enabled;
    await workshop.update({ registrationEnabled: enabled, registrationForceOpen: enabled && req.body?.forceOpen === true });
    res.json({ workshopId: workshop.workshopId, registrationEnabled: workshop.registrationEnabled, registrationForceOpen: workshop.registrationForceOpen });
  } catch (error) {
    console.error('toggleRegistration:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// PATCH /workshops/bulk/registration-enabled — admin opens/closes
// registration on several workshops at once. body: { ids: [], enabled: bool }
exports.bulkToggleRegistration = async (req, res) => {
  try {
    const ids = Array.isArray(req.body?.ids)
      ? [...new Set(req.body.ids.map(String).filter(id => /^[0-9a-f-]{36}$/i.test(id)))].slice(0, 500)
      : [];
    if (!ids.length || typeof req.body?.enabled !== 'boolean') {
      return res.status(400).json({ message: 'ids and enabled are required', messageAr: 'يرجى اختيار الورش' });
    }
    // "Open as an exception" (forceOpen) keeps registration open past the
    // automatic cut-off; plain open/close returns to the automatic rule.
    const forceOpen = req.body.enabled && req.body.forceOpen === true;
    const [updated] = await Workshop.update(
      { registrationEnabled: req.body.enabled, registrationForceOpen: forceOpen },
      { where: { workshopId: { [Op.in]: ids } } }
    );
    res.json({ updated, registrationEnabled: req.body.enabled, registrationForceOpen: forceOpen });
  } catch (error) {
    console.error('bulkToggleRegistration:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// ─────────────── Education workshops: teachers / instructors ───────────────

// Each FabLab room with whether another education workshop at an
// overlapping date + time already holds it (a teacher picked it, or the
// admin typed it as that workshop's room).
async function _eduRoomAvailability(workshop, { transaction } = {}) {
  const start = String(workshop.startDate || '').slice(0, 10);
  if (!start) return EDU_ROOMS.map(r => ({ ...r, available: true, takenBy: null }));
  const end = String(workshop.endDate || workshop.startDate).slice(0, 10);
  const candidates = await Workshop.findAll({
    where: {
      isEducation: true,
      workshopId: { [Op.ne]: workshop.workshopId },
      status: { [Op.ne]: 'cancelled' },
      startDate: { [Op.lte]: end },
      [Op.or]: [{ endDate: { [Op.gte]: start } }, { endDate: null, startDate: { [Op.gte]: start } }]
    },
    attributes: ['workshopId', 'title', 'startDate', 'endDate', 'startTime', 'endTime', 'room'],
    transaction
  });
  const overlapping = candidates.filter(o => workshopsOverlap(workshop, o));
  const teachers = overlapping.length
    ? await WorkshopTeacher.findAll({
      where: { workshopId: { [Op.in]: overlapping.map(o => o.workshopId) } },
      attributes: ['workshopId', 'room'],
      transaction
    })
    : [];
  return EDU_ROOMS.map(r => {
    const viaTeacher = teachers.find(t => t.room === r.id);
    const holder = viaTeacher
      ? overlapping.find(o => o.workshopId === viaTeacher.workshopId)
      : overlapping.find(o => roomByName(o.room)?.id === r.id);
    return { ...r, available: !holder, takenBy: holder ? { workshopId: holder.workshopId, title: holder.title } : null };
  });
}

const TEACHER_FILE_TYPES = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'txt', 'png', 'jpg', 'jpeg', 'webp'];
const MAX_TEACHER_FILE_BYTES = 10 * 1024 * 1024;
const _sanitizeTeacherFile = (input) => {
  if (!input || typeof input !== 'object') return null;
  const name = String(input.fileName || '').slice(0, 200);
  const type = String(input.fileType || name.split('.').pop() || '').toLowerCase().replace(/^\./, '').slice(0, 8);
  const data = input.fileData ? String(input.fileData).replace(/^data:[^;]+;base64,/, '') : '';
  if (!name || !data || !TEACHER_FILE_TYPES.includes(type)) return null;
  if (data.length > MAX_TEACHER_FILE_BYTES * 1.37) return null;
  return { fileName: name, fileType: type, fileSize: Math.round(data.length * 0.75), fileData: data };
};

// POST /workshops/edu/:id/teachers (public, through the school's link)
exports.registerEducationTeacher = async (req, res) => {
  try {
    const b = req.body || {};
    const fullName = String(b.fullName || '').trim().slice(0, 150);
    const phone = String(b.phone || '').trim().slice(0, 30);
    const email = String(b.email || '').trim().slice(0, 150);
    const jobTitle = String(b.jobTitle || '').trim().slice(0, 150);
    const nationalId = String(b.nationalId || '').trim().slice(0, 20);
    const requirements = String(b.requirements || '').trim().slice(0, 5000);
    const room = roomById(String(b.room || ''));

    if (!fullName || !phone || !email || !jobTitle) {
      return res.status(400).json({ message: 'Please fill in all required fields', messageAr: 'يرجى تعبئة جميع الحقول المطلوبة' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ message: 'Invalid email address', messageAr: 'البريد الإلكتروني غير صحيح' });
    }
    if (!room) {
      return res.status(400).json({ message: 'Choose one of the rooms', messageAr: 'اختر إحدى القاعات' });
    }
    let file = null;
    if (b.requirementsFile) {
      file = _sanitizeTeacherFile(b.requirementsFile);
      if (!file) {
        return res.status(400).json({ message: 'File must be PDF, Word, Excel, text or an image, up to 10 MB', messageAr: 'الملف يجب أن يكون PDF أو Word أو Excel أو نصاً أو صورة، بحجم لا يتجاوز 10 ميجابايت' });
      }
    }
    if (!requirements && !file) {
      return res.status(400).json({ code: 'REQUIREMENTS_REQUIRED', message: 'Write your requirements or upload a file with them', messageAr: 'اكتب متطلباتك أو ارفع ملفاً بها' });
    }

    const result = await sequelize.transaction(async (t) => {
      // One registration per room at a time, across workshops.
      await sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:k))', { replacements: { k: `edu-room-${room.id}` }, transaction: t });
      const workshop = await Workshop.findByPk(req.params.id, { transaction: t, lock: t.LOCK.UPDATE });
      if (!workshop || !workshop.isEducation) {
        throw { status: 404, message: 'Education workshop not found', messageAr: 'الورشة التعليمية غير موجودة' };
      }
      const closed = _closedReason(workshop, 0, { forTeacher: true });
      if (closed) {
        const [message, messageAr] = _CLOSED_MESSAGES[closed];
        throw { status: 403, message, messageAr, closedReason: closed };
      }
      const rooms = await _eduRoomAvailability(workshop, { transaction: t });
      if (!rooms.find(r => r.id === room.id)?.available) {
        throw { status: 409, code: 'ROOM_TAKEN', message: `${room.en} is booked by another workshop at the same time — choose another room`, messageAr: `${room.ar} محجوزة لورشة أخرى في نفس الوقت — اختر قاعة أخرى` };
      }
      const dup = await WorkshopTeacher.findOne({
        where: { workshopId: workshop.workshopId, [Op.or]: [{ email }, { phone }] },
        transaction: t
      });
      if (dup) {
        throw { status: 409, code: 'ALREADY_REGISTERED', message: 'You are already registered for this workshop', messageAr: 'أنت مسجل مسبقاً في هذه الورشة' };
      }
      const teacher = await WorkshopTeacher.create({
        workshopId: workshop.workshopId,
        fullName, phone, email, jobTitle,
        nationalId: nationalId || null,
        room: room.id,
        requirements: requirements || null,
        requirementsFile: file,
        requirementsFileName: file ? file.fileName : null,
        requirementsFileSize: file ? file.fileSize : null
      }, { transaction: t });
      // The workshop's own room (shown to students / on invoices) follows
      // the first teacher's pick when the admin left it empty.
      if (!workshop.room) await workshop.update({ room: room.ar }, { transaction: t });
      return { teacher, workshop };
    });

    const { teacher, workshop } = result;
    sendEducationTeacherConfirmation(teacher, workshop, room.ar)
      .then(() => teacher.update({ confirmationSentAt: new Date() }))
      .catch(e => console.error('Teacher confirmation email failed:', e.message));

    res.status(201).json({
      message: 'Registered — a confirmation was sent to your email',
      messageAr: 'تم تسجيلك — أُرسل تأكيد إلى بريدك الإلكتروني',
      teacherId: teacher.teacherId,
      room: { id: room.id, ar: room.ar, en: room.en }
    });
  } catch (error) {
    if (error && error.status) {
      return res.status(error.status).json({ code: error.code, closedReason: error.closedReason, message: error.message, messageAr: error.messageAr });
    }
    console.error('registerEducationTeacher:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// GET /workshops/admin/edu-teachers?upcoming=1 (admin) — every teacher
// across education workshops with their room and requirements.
exports.listEducationTeachers = async (req, res) => {
  try {
    const teachers = await WorkshopTeacher.findAll({ order: [['createdAt', 'ASC']] });
    const ids = [...new Set(teachers.map(t => t.workshopId))];
    const workshops = ids.length
      ? await Workshop.findAll({ where: { workshopId: { [Op.in]: ids } }, attributes: ['workshopId', 'title', 'startDate', 'endDate', 'startTime', 'endTime', 'status'] })
      : [];
    const byId = new Map(workshops.map(w => [w.workshopId, w]));
    const today = _todayStrRiyadh();
    const rows = teachers
      .map(t => ({ ...t.toJSON(), roomLabel: roomById(t.room)?.ar || t.room, workshop: byId.get(t.workshopId) || null }))
      .filter(r => r.workshop && (req.query.upcoming !== '1' || String(r.workshop.endDate || r.workshop.startDate).slice(0, 10) >= today))
      .sort((a, b) => String(a.workshop.startDate).localeCompare(String(b.workshop.startDate)) || String(a.workshop.startTime || '').localeCompare(String(b.workshop.startTime || '')));
    res.json({ rooms: EDU_ROOMS, teachers: rows });
  } catch (error) {
    console.error('listEducationTeachers:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// GET /workshops/teachers/:id/file (admin, ?token= for new tabs)
exports.downloadTeacherFile = async (req, res) => {
  try {
    const t = await WorkshopTeacher.unscoped().findByPk(req.params.id, { attributes: ['teacherId', 'requirementsFile'] });
    const f = t?.requirementsFile;
    if (!f?.fileData) return res.status(404).send('No file');
    const mime = {
      pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
      txt: 'text/plain; charset=utf-8', csv: 'text/csv; charset=utf-8',
      doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    }[f.fileType] || 'application/octet-stream';
    const inline = ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'txt'].includes(f.fileType);
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.fileName || `requirements.${f.fileType}`)}`);
    res.send(Buffer.from(String(f.fileData), 'base64'));
  } catch (error) {
    console.error('downloadTeacherFile:', error);
    res.status(500).send('Server error');
  }
};

// DELETE /workshops/teachers/:id (admin)
exports.deleteEducationTeacher = async (req, res) => {
  try {
    const t = await WorkshopTeacher.findByPk(req.params.id);
    if (!t) return res.status(404).json({ message: 'Not found', messageAr: 'غير موجود' });
    await t.destroy();
    res.json({ message: 'Removed', messageAr: 'تم حذف المعلم' });
  } catch (error) {
    console.error('deleteEducationTeacher:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// ─────────────── Post-workshop survey ───────────────

const _surveyStudent = async (token) => {
  const studentId = survey.parseSurveyToken(token);
  if (!studentId) return null;
  return WorkshopStudent.findByPk(studentId, {
    include: [{ model: Workshop, as: 'workshop', attributes: ['workshopId', 'title', 'presenter', 'startDate', 'endDate', 'totalHours', 'objectives', 'color'] }]
  });
};

// GET /workshops/public/survey/:token — the questions + who/what it's for.
// The token "preview" shows the live questions without a student (the
// admin's "preview as a student" link); nothing can be submitted there.
exports.getPublicSurvey = async (req, res) => {
  try {
    const questions = await survey.loadQuestions(Settings);
    if (req.params.token === 'preview') {
      return res.json({
        preview: true,
        questions,
        ratingLabels: survey.RATING_LABELS,
        student: { firstName: '' },
        workshop: { title: 'معاينة استبيان الورشة · Survey preview' },
        isOpen: true,
        submitted: false,
        attendance: { ok: true, attendedDays: 1, requiredDays: 1, workshopDays: 1 },
        certificateSent: false
      });
    }
    const student = await _surveyStudent(req.params.token);
    if (!student || !student.workshop) {
      return res.status(404).json({ message: 'Survey link is not valid', messageAr: 'رابط الاستبيان غير صالح' });
    }
    const w = student.workshop;
    res.json({
      questions,
      ratingLabels: survey.RATING_LABELS,
      student: { firstName: student.firstName, lastName: student.lastName },
      workshop: { title: w.title, presenter: w.presenter, startDate: w.startDate, endDate: w.endDate, totalHours: w.totalHours, color: w.color },
      opensOn: w.startDate,
      isOpen: !w.startDate || String(w.startDate).slice(0, 10) <= _todayStrRiyadh(),
      submitted: !!student.surveySubmittedAt,
      submittedAt: student.surveySubmittedAt,
      attendance: survey.attendanceStatus(student, w),
      certificateSent: !!student.certificateSentAt
    });
  } catch (error) {
    console.error('getPublicSurvey:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// POST /workshops/public/survey/:token  body: { answers }
// Saves the survey once. If attendance is already enough and the
// student has an email, the certificate is emailed right away.
exports.submitPublicSurvey = async (req, res) => {
  try {
    if (req.params.token === 'preview') {
      return res.status(400).json({ message: 'Preview only — answers are not saved', messageAr: 'هذه معاينة — لا تُحفظ الإجابات' });
    }
    const student = await _surveyStudent(req.params.token);
    if (!student || !student.workshop) {
      return res.status(404).json({ message: 'Survey link is not valid', messageAr: 'رابط الاستبيان غير صالح' });
    }
    if (student.surveySubmittedAt) {
      return res.status(409).json({ message: 'You have already submitted this survey', messageAr: 'تم إرسال الاستبيان مسبقاً — شكراً لك' });
    }
    const w = student.workshop;
    if (w.startDate && String(w.startDate).slice(0, 10) > _todayStrRiyadh()) {
      return res.status(400).json({ message: 'The survey opens when the workshop starts', messageAr: 'يُتاح الاستبيان عند بدء الورشة' });
    }
    const questions = await survey.loadQuestions(Settings);
    const { answers, missing } = survey.cleanAnswers(req.body && req.body.answers, questions);
    if (missing.length) {
      return res.status(400).json({ missing, message: 'Please answer all required questions', messageAr: 'يرجى الإجابة على جميع الأسئلة المطلوبة' });
    }
    await student.update({
      // Snapshot of the questions answered — later edits to the survey
      // don't change what these answers meant.
      surveyResponse: { v: survey.SURVEY_VERSION, answers, questions },
      surveySubmittedAt: new Date()
    });

    let certificateSent = false;
    const att = survey.attendanceStatus(student, w);
    if (att.ok && student.email && !student.certificateSentAt) {
      try {
        const full = await WorkshopStudent.findByPk(student.studentId, { include: [{ model: Workshop, as: 'workshop' }] });
        await sendCertificateEmail(full.email, full, full.workshop);
        await full.update({ certificateSentAt: new Date() });
        certificateSent = true;
      } catch (e) {
        console.error('Auto certificate after survey failed:', e.message);
      }
    }
    res.json({
      ok: true,
      certificateSent,
      certificateAlreadySent: !!student.certificateSentAt && !certificateSent,
      attendance: att,
      hasEmail: !!student.email
    });
  } catch (error) {
    console.error('submitPublicSurvey:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// GET /workshops/:id/survey-results (admin) — questions + every response.
exports.getSurveyResults = async (req, res) => {
  try {
    const workshop = await Workshop.findByPk(req.params.id, {
      attributes: ['workshopId', 'title', 'startDate', 'endDate'],
      include: [{
        model: WorkshopStudent, as: 'students',
        attributes: ['studentId', 'firstName', 'lastName', 'phone', 'email', 'attendanceDates', 'surveyResponse', 'surveySubmittedAt', 'certificateSentAt']
      }]
    });
    if (!workshop) return res.status(404).json({ message: 'Workshop not found', messageAr: 'الورشة غير موجودة' });
    const students = workshop.students || [];
    res.json({
      workshop: { workshopId: workshop.workshopId, title: workshop.title, startDate: workshop.startDate, endDate: workshop.endDate },
      questions: await survey.loadQuestions(Settings),
      ratingLabels: survey.RATING_LABELS,
      totals: {
        students: students.length,
        attended: students.filter(st => Array.isArray(st.attendanceDates) && st.attendanceDates.length > 0).length,
        responses: students.filter(st => st.surveySubmittedAt).length
      },
      responses: students
        .filter(st => st.surveySubmittedAt)
        .sort((a, b) => new Date(a.surveySubmittedAt) - new Date(b.surveySubmittedAt))
        .map(st => ({
          studentId: st.studentId,
          name: `${st.firstName || ''} ${st.lastName || ''}`.trim(),
          phone: st.phone,
          submittedAt: st.surveySubmittedAt,
          answers: (st.surveyResponse && st.surveyResponse.answers) || {},
          // Questions as the student saw them (v2+); older answers used the defaults.
          questions: (st.surveyResponse && st.surveyResponse.questions) || survey.DEFAULT_QUESTIONS
        }))
    });
  } catch (error) {
    console.error('getSurveyResults:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// GET /workshops/admin/survey — the live questions for the editor.
exports.getSurveyQuestions = async (req, res) => {
  try {
    const row = await Settings.findByPk(survey.SURVEY_SETTINGS_KEY);
    const saved = survey.validateQuestions(row && row.value);
    res.json({
      questions: saved.questions || survey.DEFAULT_QUESTIONS,
      isDefault: !saved.questions,
      defaults: survey.DEFAULT_QUESTIONS,
      ratingLabels: survey.RATING_LABELS
    });
  } catch (error) {
    console.error('getSurveyQuestions:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// PUT /workshops/admin/survey (manager) — body { questions } or { reset: true }.
// Applies to surveys submitted from now on; earlier answers keep their
// own question snapshot.
exports.updateSurveyQuestions = async (req, res) => {
  try {
    if (req.body && req.body.reset) {
      await Settings.destroy({ where: { key: survey.SURVEY_SETTINGS_KEY } });
      return res.json({ questions: survey.DEFAULT_QUESTIONS, isDefault: true });
    }
    const v = survey.validateQuestions(req.body && req.body.questions);
    if (!v.questions) return res.status(400).json(v);
    await Settings.upsert({ key: survey.SURVEY_SETTINGS_KEY, value: v.questions });
    res.json({ questions: v.questions, isDefault: false });
  } catch (error) {
    console.error('updateSurveyQuestions:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// POST /workshops/students/:id/send-survey (admin) — email one student.
exports.sendSurveyOne = async (req, res) => {
  try {
    const student = await WorkshopStudent.findByPk(req.params.id, { include: [{ model: Workshop, as: 'workshop' }] });
    if (!student) return res.status(404).json({ message: 'Student not found', messageAr: 'الطالب غير موجود' });
    if (!student.email) return res.status(400).json({ message: 'Student has no email', messageAr: 'الطالب ليس لديه بريد إلكتروني' });
    if (student.surveySubmittedAt) return res.status(409).json({ message: 'Survey already submitted', messageAr: 'عبّأ الطالب الاستبيان مسبقاً' });
    await sendWorkshopSurveyEmail(student.email, student, student.workshop, survey.surveyUrl(student.studentId));
    res.json({ message: 'Survey sent', messageAr: 'تم إرسال رابط الاستبيان' });
  } catch (error) {
    console.error('sendSurveyOne:', error);
    res.status(500).json({ message: 'Could not send the survey email', messageAr: 'تعذّر إرسال بريد الاستبيان' });
  }
};

// POST /workshops/:id/send-surveys (admin) — email every student who
// attended at least one day and hasn't answered yet.
exports.sendSurveys = async (req, res) => {
  try {
    const workshop = await Workshop.findByPk(req.params.id);
    if (!workshop) return res.status(404).json({ message: 'Workshop not found', messageAr: 'الورشة غير موجودة' });
    const students = await WorkshopStudent.findAll({ where: { workshopId: workshop.workshopId } });
    const targets = students.filter(st =>
      st.email && !st.surveySubmittedAt && Array.isArray(st.attendanceDates) && st.attendanceDates.length > 0);
    let sent = 0;
    let failed = 0;
    for (const st of targets) {
      try {
        await sendWorkshopSurveyEmail(st.email, st, workshop, survey.surveyUrl(st.studentId));
        sent++;
      } catch (e) {
        failed++;
        console.error('sendSurveys:', st.studentId, e.message);
      }
    }
    res.json({
      sent, failed,
      skipped: students.length - targets.length,
      message: `Survey sent to ${sent} student(s)`,
      messageAr: `تم إرسال الاستبيان إلى ${sent} طالب`
    });
  } catch (error) {
    console.error('sendSurveys:', error);
    res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
  }
};

// ─────────────── Terms & conditions (public + admin) ───────────────
exports.getPublicTerms = async (req, res) => {
  try {
    const terms = await _getTerms();
    res.json({ terms });
  } catch (error) {
    console.error('getPublicTerms:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.getAdminTerms = async (req, res) => {
  try {
    const terms = await _getTerms();
    const approvers = await _getApprovers();
    res.json({ terms, approvers });
  } catch (error) {
    console.error('getAdminTerms:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.updateAdminTerms = async (req, res) => {
  try {
    const { terms, approvers } = req.body || {};
    if (Array.isArray(terms)) {
      await Settings.upsert({ key: 'workshop_terms', value: terms.filter(Boolean).map(String) });
    }
    if (Array.isArray(approvers)) {
      await Settings.upsert({ key: 'workshop_approvers', value: approvers.filter(Boolean).map(String) });
    }
    res.json({
      message: 'Saved',
      terms: await _getTerms(),
      approvers: await _getApprovers()
    });
  } catch (error) {
    console.error('updateAdminTerms:', error);
    res.status(500).json({ message: 'Server error', detail: error.message });
  }
};

// ─────────────── Coupons (admin CRUD + public validate) ───────────────
exports.listCoupons = async (req, res) => {
  try {
    const rows = await WorkshopCoupon.findAll({ order: [['createdAt', 'DESC']] });
    res.json(rows);
  } catch (error) {
    console.error('listCoupons:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.createCoupon = async (req, res) => {
  try {
    const { code, percent, reason, approvedBy, maxUses, isActive } = req.body || {};
    if (!code || !percent || !approvedBy) {
      return res.status(400).json({
        message: 'code, percent, approvedBy are required',
        messageAr: 'الكود والنسبة ومعتمِد الخصم مطلوبون'
      });
    }
    const pct = Math.max(1, Math.min(100, Number(percent) || 0));
    const row = await WorkshopCoupon.create({
      code: String(code).trim().toUpperCase(),
      percent: pct,
      reason: reason ? String(reason).trim() : null,
      approvedBy: String(approvedBy).trim(),
      maxUses: maxUses ? Number(maxUses) : null,
      isActive: isActive !== false,
      createdById: req.admin?.adminId || null
    });
    res.status(201).json(row);
  } catch (error) {
    if (String(error?.name || '').includes('UniqueConstraint')) {
      return res.status(409).json({ message: 'Code already exists', messageAr: 'هذا الكود مستخدم مسبقاً' });
    }
    console.error('createCoupon:', error);
    res.status(500).json({ message: 'Server error', detail: error.message });
  }
};

exports.updateCoupon = async (req, res) => {
  try {
    const row = await WorkshopCoupon.findByPk(String(req.params.code).toUpperCase());
    if (!row) return res.status(404).json({ message: 'Coupon not found' });
    const { percent, reason, approvedBy, maxUses, isActive } = req.body || {};
    if (percent != null) row.percent = Math.max(1, Math.min(100, Number(percent) || 0));
    if (reason != null) row.reason = String(reason).trim();
    if (approvedBy != null) row.approvedBy = String(approvedBy).trim();
    if (maxUses !== undefined) row.maxUses = maxUses ? Number(maxUses) : null;
    if (isActive !== undefined) row.isActive = !!isActive;
    await row.save();
    res.json(row);
  } catch (error) {
    console.error('updateCoupon:', error);
    res.status(500).json({ message: 'Server error', detail: error.message });
  }
};

exports.deleteCoupon = async (req, res) => {
  try {
    const row = await WorkshopCoupon.findByPk(String(req.params.code).toUpperCase());
    if (!row) return res.status(404).json({ message: 'Coupon not found' });
    await row.destroy();
    res.json({ message: 'Deleted' });
  } catch (error) {
    console.error('deleteCoupon:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// Public: customer types a code + workshopId, we return the calculated
// discount so the form can show it before submit. Also enforces
// isActive + maxUses so a stale code fails obviously.
exports.validateCouponPublic = async (req, res) => {
  try {
    const code = String(req.query.code || req.params.code || '').trim().toUpperCase();
    const workshopId = req.query.workshopId || req.params.workshopId;
    if (!code || !workshopId) {
      return res.status(400).json({ ok: false, messageAr: 'الكود والورشة مطلوبان' });
    }
    const [workshop, coupon] = await Promise.all([
      Workshop.findByPk(workshopId, { attributes: ['workshopId', 'price'] }),
      WorkshopCoupon.findByPk(code)
    ]);
    if (!workshop) return res.status(404).json({ ok: false, messageAr: 'الورشة غير موجودة' });
    if (!coupon || !coupon.isActive) {
      return res.json({ ok: false, messageAr: 'كود الخصم غير صالح' });
    }
    if (coupon.maxUses != null && coupon.usageCount >= coupon.maxUses) {
      return res.json({ ok: false, messageAr: 'تم استنفاد عدد مرات استخدام الكود' });
    }
    const price = Number(workshop.price) || 0;
    const discount = +(price * (coupon.percent / 100)).toFixed(2);
    const net = +Math.max(0, price - discount).toFixed(2);
    res.json({
      ok: true,
      code: coupon.code,
      percent: coupon.percent,
      approvedBy: coupon.approvedBy,
      reason: coupon.reason,
      originalPrice: price,
      discountAmount: discount,
      netAmount: net
    });
  } catch (error) {
    console.error('validateCouponPublic:', error);
    res.status(500).json({ ok: false, message: 'Server error' });
  }
};

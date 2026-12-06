// Unified attendance history export — aggregates every attendance
// source (volunteers, staff, trainers, interns, mawhba, summer,
// workshop students) into one Excel-friendly TSV keyed by date range.
//
// Response is UTF-16 LE with BOM so Excel opens Arabic column
// headers + names correctly. Same encoding the volunteer attendance
// export uses.

const { Op } = require('sequelize');
const {
  Volunteer, VolunteerAttendance,
  FablabStaff, FablabStaffAttendance,
  TrainerAssistant, TrainerAssistantAttendance,
  Intern, InternAttendance,
  MawhbaStudent, MawhbaAttendance,
  SummerStudent, SummerStudentAttendance, SummerProgram,
  WorkshopStudent, Workshop,
  WorkspaceAttendance, WorkspaceRequest,
  BeneficiaryAttendance, User
} = require('../models');

const SECTION_AR = {
  'Electronics and Programming': 'الإلكترونيات والبرمجة',
  'CNC Laser': 'الليزر CNC',
  'CNC Wood': 'الخشب CNC',
  'CNC Metal': 'المعادن CNC',
  '3D': 'الطباعة ثلاثية الأبعاد',
  'Robotic and AI': 'الروبوتات والذكاء الاصطناعي',
  "Kid's Club": 'نادي الأطفال',
  'Vinyl Cutting': 'قطع الفينيل',
  'UV Printing and Sticker Making': 'طباعة UV والملصقات'
};

// ---- helpers ---------------------------------------------------

const _isoDate = (v) => {
  if (!v) return '';
  if (typeof v === 'string') return v.slice(0, 10);
  if (v instanceof Date && !isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  return '';
};

const _riyadhTimeFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Riyadh',
  hour12: false,
  hour: '2-digit', minute: '2-digit', second: '2-digit'
});
const _fmtTime = (d) => {
  if (!d) return '';
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return '';
  return _riyadhTimeFmt.format(dt).replace(/^24:/, '00:');
};

// Duration in minutes; empty string when either side is missing.
const _durationMin = (inAt, outAt) => {
  if (!inAt || !outAt) return '';
  const a = new Date(inAt).getTime();
  const b = new Date(outAt).getTime();
  if (isNaN(a) || isNaN(b) || b <= a) return '';
  return Math.round((b - a) / 60000);
};

const _cell = (v) => String(v ?? '').replace(/\t/g, ' ').replace(/\r?\n/g, ' ');

// Build a where clause for a plain DATEONLY column bounded by from / to
const _dateWhere = (col, from, to) => {
  const w = {};
  if (from && to) w[col] = { [Op.between]: [from, to] };
  else if (from) w[col] = { [Op.gte]: from };
  else if (to)   w[col] = { [Op.lte]: to };
  return w;
};

// ---- aggregators -----------------------------------------------

const _volunteerRows = async (from, to) => {
  const records = await VolunteerAttendance.findAll({
    where: _dateWhere('date', from, to),
    include: [{ model: Volunteer, as: 'volunteer', required: false }],
    order: [['date', 'ASC'], ['checkInAt', 'ASC']]
  });
  return records.map(r => {
    const v = r.volunteer || {};
    return {
      category: 'المتطوعون',
      group: '—',
      name: v.name || '',
      nationalId: v.nationalId || '',
      phone: v.phone || '',
      date: _isoDate(r.date),
      checkIn: _fmtTime(r.checkInAt),
      checkOut: _fmtTime(r.checkOutAt),
      durationMin: _durationMin(r.checkInAt, r.checkOutAt)
    };
  });
};

const _staffRows = async (from, to) => {
  const records = await FablabStaffAttendance.findAll({
    where: _dateWhere('date', from, to),
    include: [{ model: FablabStaff, as: 'staff', required: false }],
    order: [['date', 'ASC'], ['checkInAt', 'ASC']]
  });
  return records.map(r => {
    const st = r.staff || {};
    return {
      category: 'موظفو فاب لاب',
      group: st.position || '—',
      name: st.name || '',
      nationalId: st.nationalId || '',
      phone: st.phone || '',
      date: _isoDate(r.date),
      checkIn: _fmtTime(r.checkInAt),
      checkOut: _fmtTime(r.checkOutAt),
      durationMin: _durationMin(r.checkInAt, r.checkOutAt)
    };
  });
};

// Workspace team members (cards FL:WSM:<national ID>), grouped by booking.
const _workspaceRows = async (from, to) => {
  const records = await WorkspaceAttendance.findAll({
    where: _dateWhere('date', from, to),
    order: [['date', 'ASC'], ['checkInAt', 'ASC']]
  });
  const reqs = await WorkspaceRequest.findAll({
    where: { requestId: { [Op.in]: [...new Set(records.map(r => r.requestId))] } },
    attributes: ['requestId', 'requestNumber', 'unitCode', 'members']
  });
  const byId = Object.fromEntries(reqs.map(r => [r.requestId, r]));
  return records.map(r => {
    const q = byId[r.requestId];
    const m = (Array.isArray(q?.members) ? q.members : []).find(x => x.nationalId === r.personKey || x.userId === r.personKey) || {};
    return {
      category: 'مساحات العمل',
      group: q ? `${q.unitCode.replace('WS', 'مساحة العمل ')} · ${q.requestNumber}` : '—',
      name: r.memberName || m.name || '',
      nationalId: m.nationalId || r.personKey,
      phone: m.phoneNumber || '',
      date: _isoDate(r.date),
      checkIn: _fmtTime(r.checkInAt),
      checkOut: _fmtTime(r.checkOutAt),
      durationMin: _durationMin(r.checkInAt, r.checkOutAt)
    };
  });
};

const _trainerRows = async (from, to) => {
  const records = await TrainerAssistantAttendance.findAll({
    where: _dateWhere('date', from, to),
    include: [{ model: TrainerAssistant, as: 'trainer', required: false }],
    order: [['date', 'ASC'], ['checkInAt', 'ASC']]
  });
  return records.map(r => {
    const t = r.trainer || {};
    return {
      category: 'المدربون المعاونون',
      group: '—',
      name: t.name || '',
      nationalId: t.nationalId || '',
      phone: t.phone || '',
      date: _isoDate(r.date),
      checkIn: _fmtTime(r.checkInAt),
      checkOut: _fmtTime(r.checkOutAt),
      durationMin: _durationMin(r.checkInAt, r.checkOutAt)
    };
  });
};

const _internRows = async (from, to) => {
  try {
    const records = await InternAttendance.findAll({
      where: _dateWhere('date', from, to),
      include: [{ model: Intern, as: 'intern', required: false }],
      order: [['date', 'ASC'], ['checkInAt', 'ASC']]
    });
    return records.map(r => {
      const i = r.intern || {};
      return {
        category: 'التدريب الجامعي',
        group: i.university || '—',
        name: i.name || '',
        nationalId: i.nationalId || '',
        phone: i.phone || '',
        date: _isoDate(r.date),
        checkIn: _fmtTime(r.checkInAt),
        checkOut: _fmtTime(r.checkOutAt),
        durationMin: _durationMin(r.checkInAt, r.checkOutAt)
      };
    });
  } catch (e) {
    // Association missing / model mismatch → skip silently rather
    // than fail the whole export.
    console.warn('intern attendance export skipped:', e.message);
    return [];
  }
};

const _mawhbaRows = async (from, to) => {
  try {
    const records = await MawhbaAttendance.findAll({
      where: _dateWhere('date', from, to),
      include: [{ model: MawhbaStudent, as: 'student', required: false }],
      order: [['date', 'ASC'], ['checkInAt', 'ASC']]
    });
    return records.map(r => {
      const st = r.student || {};
      return {
        category: 'موهبة',
        group: st.courseName || st.course || '—',
        name: st.fullName || st.name || '',
        nationalId: st.nationalId || '',
        phone: st.phoneNumber || st.phone || '',
        date: _isoDate(r.date),
        checkIn: _fmtTime(r.checkInAt),
        checkOut: _fmtTime(r.checkOutAt),
        durationMin: _durationMin(r.checkInAt, r.checkOutAt)
      };
    });
  } catch (e) {
    console.warn('mawhba attendance export skipped:', e.message);
    return [];
  }
};

const _summerRows = async (from, to) => {
  try {
    const records = await SummerStudentAttendance.findAll({
      where: _dateWhere('date', from, to),
      include: [{
        model: SummerStudent,
        as: 'student',
        required: false,
        include: [{ model: SummerProgram, as: 'program', required: false }]
      }],
      order: [['date', 'ASC'], ['checkInAt', 'ASC']]
    });
    return records.map(r => {
      const st = r.student || {};
      const prog = st.program;
      return {
        category: 'صيف فاب لاب',
        group: prog?.name || '—',
        name: st.name || '',
        nationalId: st.nationalId || '',
        phone: st.phone || '',
        date: _isoDate(r.date),
        checkIn: _fmtTime(r.checkInAt),
        checkOut: _fmtTime(r.checkOutAt),
        durationMin: _durationMin(r.checkInAt, r.checkOutAt)
      };
    });
  } catch (e) {
    console.warn('summer attendance export skipped:', e.message);
    return [];
  }
};

// Workshop students store scans as a JSON array inside the student
// row. Filter each student's scans by the date range and shape.
const _workshopRows = async (from, to) => {
  const students = await WorkshopStudent.findAll({
    include: [{ model: Workshop, as: 'workshop', required: false }]
  });
  const out = [];
  for (const s of students) {
    const scans = Array.isArray(s.attendanceScans) ? s.attendanceScans : [];
    for (const scan of scans) {
      const d = _isoDate(scan?.date);
      if (!d) continue;
      if (from && d < from) continue;
      if (to && d > to) continue;
      const inAt = scan.checkInAt || scan.scannedAt || null;
      const outAt = scan.checkOutAt || null;
      out.push({
        category: 'طلاب الورش',
        group: s.workshop?.title || '—',
        name: `${s.firstName || ''} ${s.lastName || ''}`.trim(),
        nationalId: s.nationalId || '',
        phone: s.phone || '',
        date: d,
        checkIn: _fmtTime(inAt),
        checkOut: _fmtTime(outAt),
        durationMin: _durationMin(inAt, outAt)
      });
    }
  }
  return out;
};

// Beneficiaries (card QR = member ID U#00001), grouped by the section of
// the appointment they came for.
const _beneficiaryRows = async (from, to) => {
  try {
    const records = await BeneficiaryAttendance.findAll({
      where: _dateWhere('date', from, to),
      include: [{ model: User, as: 'user', required: false }],
      order: [['date', 'ASC'], ['checkInAt', 'ASC']]
    });
    return records.map(r => {
      const u = r.user || {};
      const name = `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.name || r.userId;
      const section = r.section ? (SECTION_AR[r.section] || r.section) : 'بدون موعد';
      const time = r.appointmentTime ? String(r.appointmentTime).slice(0, 5) : '';
      return {
        category: 'المستفيدون',
        group: time ? `${section} · موعد ${time}` : section,
        name,
        nationalId: u.nationalId || '',
        phone: u.phoneNumber || '',
        date: _isoDate(r.date),
        checkIn: _fmtTime(r.checkInAt),
        checkOut: _fmtTime(r.checkOutAt),
        durationMin: _durationMin(r.checkInAt, r.checkOutAt)
      };
    });
  } catch (e) {
    console.warn('beneficiary attendance export skipped:', e.message);
    return [];
  }
};

// ---- endpoint ---------------------------------------------------

// GET /api/attendance/report?from=YYYY-MM-DD&to=YYYY-MM-DD
//                         &categories=volunteer,staff,workshop,...
// Streams a UTF-16 LE + BOM TSV that Excel opens directly.
exports.exportUnifiedAttendance = async (req, res) => {
  try {
    const { from, to } = req.query;
    if (!from && !to) {
      return res.status(400).json({ message: 'from and/or to required' });
    }
    if (from && !/^\d{4}-\d{2}-\d{2}$/.test(String(from))) {
      return res.status(400).json({ message: 'invalid from date' });
    }
    if (to && !/^\d{4}-\d{2}-\d{2}$/.test(String(to))) {
      return res.status(400).json({ message: 'invalid to date' });
    }

    const wanted = (String(req.query.categories || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean));
    const pick = (name) => wanted.length === 0 || wanted.includes(name);

    const tasks = [];
    if (pick('volunteer')) tasks.push(_volunteerRows(from, to));
    if (pick('staff'))     tasks.push(_staffRows(from, to));
    if (pick('trainer'))   tasks.push(_trainerRows(from, to));
    if (pick('intern'))    tasks.push(_internRows(from, to));
    if (pick('mawhba'))    tasks.push(_mawhbaRows(from, to));
    if (pick('summer'))    tasks.push(_summerRows(from, to));
    if (pick('workshop'))  tasks.push(_workshopRows(from, to));
    if (pick('workspace')) tasks.push(_workspaceRows(from, to));
    if (pick('beneficiary')) tasks.push(_beneficiaryRows(from, to));

    const results = await Promise.all(tasks);
    const rows = results.flat();

    // Sort so rows cluster by group within category, then per-person
    // within a group, then chronological within a person:
    //   category → group → name → date
    rows.sort((a, b) => {
      if (a.category !== b.category) return a.category.localeCompare(b.category, 'ar');
      const ga = a.group || '', gb = b.group || '';
      if (ga !== gb) return ga.localeCompare(gb, 'ar');
      const na = a.name || '', nb = b.name || '';
      if (na !== nb) return na.localeCompare(nb, 'ar');
      return (a.date || '').localeCompare(b.date || '');
    });

    // Build a per-(category, group) tally so admin sees:
    //   - unique people count (dedup by nationalId when set, else name)
    //   - total attendance records
    //   - total hours
    // Rendered as a summary block at the top of the file.
    const groupTally = new Map(); // key: "cat||group" → { category, group, personKey→true, records, totalMin }
    for (const r of rows) {
      const key = `${r.category}||${r.group}`;
      if (!groupTally.has(key)) {
        groupTally.set(key, {
          category: r.category, group: r.group,
          persons: new Set(), records: 0, totalMin: 0
        });
      }
      const t = groupTally.get(key);
      t.persons.add(r.nationalId || r.name || `_${t.records}`);
      t.records += 1;
      if (Number.isFinite(r.durationMin)) t.totalMin += r.durationMin;
    }

    const header = [
      'النوع', 'المجموعة', 'الاسم', 'رقم الهوية', 'الجوال',
      'التاريخ', 'وقت الدخول', 'وقت الخروج', 'المدة (دقيقة)', 'المدة (ساعة)'
    ];
    const lines = [];

    // -------- Summary block --------
    if (rows.length > 0) {
      const rangeLabel = `${from || '…'} → ${to || '…'}`;
      lines.push(['ملخص السجل', `الفترة: ${rangeLabel}`, '', '', '', '', '', '', '', ''].map(_cell).join('\t'));
      lines.push(['النوع', 'المجموعة', 'عدد الأشخاص', 'عدد السجلات', 'إجمالي الساعات', '', '', '', '', ''].map(_cell).join('\t'));

      const tallyRows = Array.from(groupTally.values()).sort((a, b) => {
        if (a.category !== b.category) return a.category.localeCompare(b.category, 'ar');
        return (a.group || '').localeCompare(b.group || '', 'ar');
      });
      let totalPersons = new Set();
      let totalRecords = 0;
      let totalMin = 0;
      for (const t of tallyRows) {
        totalRecords += t.records;
        totalMin += t.totalMin;
        for (const p of t.persons) totalPersons.add(`${t.category}||${p}`);
        lines.push([
          t.category, t.group,
          String(t.persons.size),
          String(t.records),
          (t.totalMin / 60).toFixed(2),
          '', '', '', '', ''
        ].map(_cell).join('\t'));
      }
      lines.push(['الإجمالي', '', String(totalPersons.size), String(totalRecords), (totalMin / 60).toFixed(2), '', '', '', '', ''].map(_cell).join('\t'));
      // Blank separator + detail-section header
      lines.push('');
      lines.push(['تفصيل السجلات', '', '', '', '', '', '', '', '', ''].map(_cell).join('\t'));
    }

    // -------- Detail rows --------
    lines.push(header.join('\t'));

    let prevGroupKey = null;
    for (const r of rows) {
      const groupKey = `${r.category}||${r.group}`;
      // Small subtotal marker whenever the group changes, so a reader
      // scrolling the detail knows exactly where each group starts
      // and how many unique people it holds.
      if (groupKey !== prevGroupKey) {
        const t = groupTally.get(groupKey);
        if (t) {
          lines.push([
            `▸ ${r.category}`,
            `${r.group} (${t.persons.size} شخص · ${t.records} سجل)`,
            '', '', '', '', '', '', '', ''
          ].map(_cell).join('\t'));
        }
        prevGroupKey = groupKey;
      }

      const mins = r.durationMin === '' ? '' : r.durationMin;
      const hours = r.durationMin === '' ? '' : (r.durationMin / 60).toFixed(2);
      lines.push([
        r.category, r.group, r.name, r.nationalId, r.phone,
        r.date, r.checkIn, r.checkOut, mins, hours
      ].map(_cell).join('\t'));
    }
    if (rows.length === 0) {
      lines.push(['— لا توجد سجلات في هذه الفترة —', '', '', '', '', '', '', '', '', ''].join('\t'));
    }

    const text = lines.join('\r\n');
    const bom = Buffer.from([0xFF, 0xFE]);
    const body = Buffer.from(text, 'utf16le');
    const out = Buffer.concat([bom, body]);

    const fname = `attendance-report_${from || 'all'}_to_${to || 'now'}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-16le');
    res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
    res.send(out);
  } catch (err) {
    console.error('exportUnifiedAttendance error:', err);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

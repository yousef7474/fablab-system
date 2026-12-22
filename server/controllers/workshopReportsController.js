// Workshops: measuring their objectives (utils/workshopObjectives.js) and
// the Excel export of selected workshops — a summary sheet with every
// workshop's results and numbers, then one sheet per workshop with all its
// data (details, numbers, objectives, registrants, teachers).
const XLSX = require('xlsx');
const { Op } = require('sequelize');
const models = require('../models');
const { Workshop, WorkshopStudent, WorkshopTeacher, WorkshopRequest, TrainingKit, Employee, Settings } = models;
const survey = require('../utils/workshopSurvey');
const { isPM } = require('./reviewFlow');
const { STATUS_AR, ROLES, ROLE_AR, readEval, evaluate, itemsWithMarks, loadItems, mergeMarks, itemsFromText } = require('../utils/workshopObjectives');

const bad = (res, status, message, messageAr) => res.status(status).json({ message, messageAr });
const fail = (res, fn) => (err) => { console.error(`workshop reports ${fn}:`, err); res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' }); };

// ─────────────── Objectives ───────────────
//
// مسؤول إدارة المشاريع (scope 'pm', an employee login) and the manager
// (scope 'admin' with the admin role 'manager') each measure every
// objective; the final percentage is the average of the two
// (utils/workshopObjectives.js). Other admins see the results only, and
// the employee running the workshop does not measure it.

const ONLY_AR = 'قياس أهداف الورش لمسؤول إدارة المشاريع والمدير فقط';

// { see, role: 'pm' | 'manager' | null } — role = the evaluation this
// login writes.
const access = async (req, scope) => {
  if (scope === 'pm') { const pm = await isPM(req.employee); return { see: pm, role: pm ? 'pm' : null }; }
  return { see: !!req.admin, role: req.admin?.role === 'manager' ? 'manager' : null };
};

const payload = async (w, role) => {
  const items = await loadItems(w, models);
  const ev = readEval(w.objectivesEval);
  const E = evaluate(items, ev);
  return {
    workshopId: w.workshopId, title: w.title, canEdit: !!role, mine: role || null, mineAr: role ? ROLE_AR[role] : null,
    items: itemsWithMarks(items, ev), pm: E.pm, manager: E.manager, final: E.final, roles: ROLE_AR
  };
};

const getObjectives = (scope) => async (req, res) => {
  try {
    const a = await access(req, scope);
    if (!a.see) return bad(res, 403, 'Project manager or manager only', ONLY_AR);
    const w = await Workshop.findByPk(req.params.id);
    if (!w) return bad(res, 404, 'Workshop not found', 'الورشة غير موجودة');
    res.json(await payload(w, a.role));
  } catch (err) { fail(res, 'getObjectives')(err); }
};

// PUT { items: [{ id, status, note }] } → the caller's own evaluation.
const saveObjectives = (scope) => async (req, res) => {
  try {
    const a = await access(req, scope);
    if (!a.role) return bad(res, 403, 'Project manager or manager only', ONLY_AR);
    const w = await Workshop.findByPk(req.params.id);
    if (!w) return bad(res, 404, 'Workshop not found', 'الورشة غير موجودة');
    if (!Array.isArray(req.body?.items)) return bad(res, 400, 'items required', 'أرسل نتائج الأهداف');
    const items = await loadItems(w, models);
    if (!items.length) return bad(res, 409, 'No objectives', 'لا توجد أهداف مسجلة لهذه الورشة');
    const ev = readEval(w.objectivesEval);
    const by = a.role === 'pm' ? req.employee.name : (req.admin.fullName || req.admin.username || 'المدير');
    ev[a.role] = { marks: mergeMarks(items, ev[a.role], req.body.items), by, at: new Date().toISOString() };
    await w.update({ objectivesEval: { items, pm: ev.pm, manager: ev.manager } });
    res.json(await payload(w, a.role));
  } catch (err) { fail(res, 'saveObjectives')(err); }
};

// The board: every workshop with objectives. Those made from a training
// kit wait for measuring once they end («بانتظار تقييمك» until this
// login's evaluation covers every objective); a workshop made by hand with
// an objectives text can be measured too but is not counted.
const todayRiyadh = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);

const board = (scope) => async (req, res) => {
  try {
    const a = await access(req, scope);
    if (!a.see) return bad(res, 403, 'Project manager or manager only', ONLY_AR);
    const list = await Workshop.findAll({
      where: { status: { [Op.ne]: 'cancelled' } },
      attributes: ['workshopId', 'title', 'status', 'startDate', 'endDate', 'startTime', 'endTime', 'presenter', 'objectives', 'objectivesEval', 'isEducation'],
      include: [{ model: Employee, as: 'assignedEmployee', attributes: ['employeeId', 'name'] }],
      order: [['startDate', 'DESC'], ['title', 'ASC']]
    });
    const ids = list.map(w => w.workshopId);
    const wrs = ids.length ? await WorkshopRequest.findAll({ where: { workshopId: ids }, attributes: ['workshopId', 'data', 'updatedAt'], order: [['updatedAt', 'DESC']] }) : [];
    const kitOf = new Map();
    wrs.forEach(r => { const k = r.data?.kit; if (k?.kitId && !kitOf.has(r.workshopId)) kitOf.set(r.workshopId, k.kitId); });
    const kits = kitOf.size ? await TrainingKit.findAll({ where: { kitId: [...new Set(kitOf.values())] }, attributes: ['kitId', 'kitNumber', 'title'], paranoid: false }) : [];
    const kitById = new Map(kits.map(k => [k.kitId, k]));
    const today = todayRiyadh();
    const out = [];
    for (const w of list) {
      const ev = readEval(w.objectivesEval);
      const fromKit = kitOf.has(w.workshopId);
      const kit = fromKit ? kitById.get(kitOf.get(w.workshopId)) : null;
      const items = ev.items.length ? ev.items : (fromKit ? await loadItems(w, models) : itemsFromText(w.objectives));
      if (!items.length) continue;
      const last = w.endDate || w.startDate;
      const ended = w.status === 'completed' || (!!last && last < today);
      const E = evaluate(items, ev);
      const open = a.role ? !E[a.role].complete : !E.final.complete;
      out.push({
        workshopId: w.workshopId, title: w.title, status: w.status, startDate: w.startDate, endDate: w.endDate,
        startTime: w.startTime, endTime: w.endTime, presenter: w.presenter || null, employee: w.assignedEmployee?.name || null,
        fromKit, kit: kit ? { number: kit.kitNumber, title: kit.title } : null,
        ended, started: !!w.startDate && w.startDate <= today,
        total: items.length, pm: E.pm, manager: E.manager, final: E.final,
        waitingMe: fromKit && ended && open
      });
    }
    res.json({ canEdit: !!a.role, mine: a.role, mineAr: a.role ? ROLE_AR[a.role] : null, roles: ROLE_AR, today, workshops: out });
  } catch (err) { fail(res, 'objectivesBoard')(err); }
};

// ─────────────── Excel export ───────────────

const STATUS_LABEL = { upcoming: 'قادمة', in_progress: 'جارية', completed: 'مكتملة', cancelled: 'ملغاة' };
const PAY_LABEL = { pending: 'بانتظار التحقق', verified: 'مؤكد', rejected: 'مرفوض' };
const METHOD_LABEL = { free: 'مجاني', bank_transfer: 'تحويل بنكي', mada: 'مدى' };
const num = (v) => (v === '' || v == null || !isFinite(+v) ? null : +v);
const round = (v, d = 1) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
const nameOf = (s) => [s.firstName, s.lastName].filter(Boolean).join(' ');
const daysOf = (w) => {
  if (!w.startDate) return null;
  if (!w.endDate || w.endDate === w.startDate) return 1;
  return Math.max(1, Math.round((new Date(w.endDate) - new Date(w.startDate)) / 864e5) + 1);
};
const attendedOf = (s) => (Array.isArray(s.attendanceDates) && s.attendanceDates.length > 0) || !!s.attended;
const paidOf = (s, w) => {
  if (s.paymentStatus !== 'verified') return 0;
  const a = num(s.paymentAmount);
  if (a != null) return a;
  return Math.max(0, (num(w.price) || 0) - (num(s.discountAmount) || 0));
};

// Survey: rating answers (1–5) per question and overall.
const ratingsOf = (students, questions) => {
  const per = new Map(); // id → { label, sum, n }
  let sum = 0; let n = 0;
  students.filter(s => s.surveySubmittedAt && s.surveyResponse).forEach(s => {
    const qs = (s.surveyResponse.questions || questions || []);
    const answers = s.surveyResponse.answers || {};
    qs.filter(q => q.type === 'rating').forEach(q => {
      const v = num(answers[q.id]);
      if (v == null || v < 1 || v > 5) return;
      const row = per.get(q.id) || { label: q.ar || q.en || q.id, sum: 0, n: 0 };
      row.sum += v; row.n += 1; per.set(q.id, row);
      sum += v; n += 1;
    });
  });
  return { overall: n ? round(sum / n, 2) : null, per: [...per.values()].map(x => ({ label: x.label, avg: round(x.sum / x.n, 2), n: x.n })) };
};

// One workshop's numbers (the summary row and its sheet). `items` = the
// objectives; the evaluations come from w.objectivesEval.
const statsOf = (w, items, questions) => {
  const st = w.students || [];
  const verified = st.filter(s => s.paymentStatus === 'verified').length;
  const attended = st.filter(attendedOf).length;
  const revenue = st.reduce((a, s) => a + paidOf(s, w), 0);
  const discounts = st.filter(s => s.paymentStatus === 'verified').reduce((a, s) => a + (num(s.discountAmount) || 0), 0);
  const responses = st.filter(s => s.surveySubmittedAt).length;
  return {
    registered: st.length,
    verified,
    pending: st.filter(s => s.paymentStatus === 'pending').length,
    rejected: st.filter(s => s.paymentStatus === 'rejected').length,
    attended,
    attendPct: st.length ? Math.round((attended / st.length) * 100) : null,
    revenue: round(revenue, 2),
    discounts: round(discounts, 2),
    responses,
    ratings: ratingsOf(st, questions),
    certificates: st.filter(s => s.certificateSentAt || s.certificatePrinted).length,
    teachers: (w.teachers || []).length,
    objectives: { total: items.length, ...evaluate(items, readEval(w.objectivesEval)) }
  };
};

const SUMMARY_HEAD = [
  '#', 'اسم الورشة', 'النوع', 'الحالة', 'المقدم', 'الموظف المسؤول', 'القاعة', 'تاريخ البداية', 'تاريخ النهاية', 'الوقت',
  'عدد الأيام', 'الساعات', 'السعر (ريال)', 'المقاعد', 'المسجلون', 'الدفع المؤكد', 'بانتظار التحقق', 'المرفوض', 'الحاضرون', 'نسبة الحضور %',
  'الإيراد المؤكد (ريال)', 'الخصومات (ريال)', 'ردود الاستبيان', 'متوسط التقييم (من 5)', 'الشهادات', 'المعلمون المسجلون',
  'الأهداف', 'تقييم إدارة المشاريع %', 'تقييم المدير %', 'النسبة النهائية (المتوسط) %', 'حالة القياس'
];
// The measuring state of one workshop, in words.
const measureState = (O) => {
  if (!O.total) return 'لا توجد أهداف';
  if (O.final.complete) return 'اكتمل القياس';
  if (O.final.waiting.length === 2 && !O.pm.measured && !O.manager.measured) return 'لم يُقَس';
  return `بانتظار ${O.final.waitingAr.join(' و')}`;
};
// An evaluator's percentage once they measured every objective.
const donePct = (S) => (S.complete ? S.pct : null);
const timeOf = (w) => [w.startTime, w.endTime].filter(Boolean).map(t => String(t).slice(0, 5)).join(' – ');
const typeOf = (w) => (w.isEducation ? 'تعليمية' : w.isPublic === false ? 'خاصة' : 'عامة');

const summaryRow = (i, w, S) => [
  i + 1, w.title, typeOf(w), STATUS_LABEL[w.status] || w.status, w.presenter || '', w.assignedEmployee?.name || '', w.room || '',
  w.startDate || '', w.endDate || '', timeOf(w), daysOf(w), num(w.totalHours), num(w.price) || 0, num(w.maxParticipants),
  S.registered, S.verified, S.pending, S.rejected, S.attended, S.attendPct, S.revenue, S.discounts, S.responses, S.ratings.overall,
  S.certificates, S.teachers, S.objectives.total, donePct(S.objectives.pm), donePct(S.objectives.manager), S.objectives.final.pct, measureState(S.objectives)
];

// Sheet names: ≤ 31 characters, none of : \ / ? * [ ], unique.
const sheetName = (i, title, used) => {
  const base = `${i + 1}- ${String(title || 'ورشة').replace(/[:\\/?*[\]]/g, ' ').replace(/\s+/g, ' ').trim()}`.slice(0, 31).trim();
  let name = base; let k = 2;
  while (used.has(name)) { name = `${base.slice(0, 27)} (${k})`; k += 1; }
  used.add(name);
  return name;
};

const workshopSheet = (w, items, S) => {
  const rows = [];
  const blank = () => rows.push([]);
  const title = (t) => { rows.push([t]); };
  title(`ورشة: ${w.title}`);
  blank();
  title('بيانات الورشة');
  [
    ['العنوان', w.title], ['النوع', typeOf(w)], ['الحالة', STATUS_LABEL[w.status] || w.status], ['نشطة', w.isActive ? 'نعم' : 'لا'],
    ['المقدم', w.presenter], ['الموظف المسؤول', w.assignedEmployee?.name || ''], ['القاعة', w.room],
    ['تاريخ البداية', w.startDate], ['تاريخ النهاية', w.endDate], ['الوقت', timeOf(w)], ['عدد الأيام', daysOf(w)], ['الساعات', num(w.totalHours)],
    ['السعر (ريال)', num(w.price) || 0], ['المقاعد', num(w.maxParticipants)], ['الأعمار', [w.minAge, w.maxAge].filter(x => x != null).join(' – ')],
    ['التسجيل', w.registrationEnabled === false ? 'مغلق' : w.registrationForceOpen ? 'مفتوح استثنائيًا' : 'مفتوح'],
    ['الوصف', w.description], ['المحتوى', w.content], ['الأهداف', w.objectives], ['ملاحظات', w.notes],
    ['تاريخ الإنشاء', w.createdAt ? new Date(w.createdAt).toISOString().slice(0, 10) : '']
  ].forEach(([k, v]) => rows.push([k, v == null ? '' : v]));
  blank();
  title('الأرقام والنتائج');
  [
    ['المسجلون', S.registered], ['الدفع المؤكد', S.verified], ['بانتظار التحقق', S.pending], ['المرفوض', S.rejected],
    ['الحاضرون', S.attended], ['نسبة الحضور %', S.attendPct], ['الإيراد المؤكد (ريال)', S.revenue], ['الخصومات (ريال)', S.discounts],
    ['ردود الاستبيان', S.responses], ['متوسط التقييم (من 5)', S.ratings.overall], ['الشهادات', S.certificates],
    ...(w.isEducation ? [['المعلمون المسجلون', S.teachers]] : []),
    ['تقييم إدارة المشاريع للأهداف %', donePct(S.objectives.pm)],
    ['تقييم المدير للأهداف %', donePct(S.objectives.manager)],
    ['النسبة النهائية لتحقق الأهداف (المتوسط) %', S.objectives.final.pct],
    ['حالة القياس', measureState(S.objectives)]
  ].forEach(r => rows.push(r));
  if (S.ratings.per.length) {
    blank();
    title('تقييم الاستبيان (متوسط من 5)');
    rows.push(['السؤال', 'المتوسط', 'عدد الردود']);
    S.ratings.per.forEach(x => rows.push([x.label, x.avg, x.n]));
  }
  blank();
  const O = S.objectives;
  const who = ROLES.map(r => (O[r].by ? `${ROLE_AR[r]}: ${O[r].by}` : '')).filter(Boolean).join(' · ');
  title(`قياس تحقق الأهداف${who ? ` — ${who}` : ''}`);
  rows.push(['الرمز', 'الهدف العام', 'الهدف التفصيلي', 'المخرج الذي يثبته', 'النتيجة المطلوبة', 'تقييم إدارة المشاريع', 'تقييم المدير', 'متوسط الهدف %', 'ملاحظة إدارة المشاريع', 'ملاحظة المدير']);
  const marked = itemsWithMarks(items, readEval(w.objectivesEval));
  const ar = (m) => (m.status ? STATUS_AR[m.status] : 'لم يُقَس');
  if (marked.length) marked.forEach(x => rows.push([x.code, x.goal || '', x.text, (x.outputs || []).join('، '), x.result || '', ar(x.pm), ar(x.manager), x.avg, x.pm.note || '', x.manager.note || '']));
  else rows.push(['—', '', 'لا توجد أهداف مسجلة', '', '', '', '', '', '', '']);
  blank();
  title(`المسجلون (${S.registered})`);
  rows.push(['#', 'الاسم', 'الجوال', 'البريد', 'الهوية', 'الجنس', 'العمر', 'المدينة', 'رقم الفاتورة', 'حالة الدفع', 'طريقة الدفع', 'المبلغ (ريال)', 'الخصم', 'كود الخصم',
    'حضر', 'أيام الحضور', 'تقييم الأداء', 'ملاحظات الأداء', 'الاستبيان', 'الشهادة', 'تاريخ التسجيل']);
  (w.students || []).forEach((s, i) => rows.push([
    i + 1, nameOf(s), s.phone || '', s.email || '', s.nationalId || '', s.gender || '', num(s.age), s.city || '', s.invoiceNumber || '',
    PAY_LABEL[s.paymentStatus] || s.paymentStatus || '', METHOD_LABEL[s.paymentMethod] || s.paymentMethod || '', paidOf(s, w), num(s.discountAmount) || 0, s.couponCode || '',
    attendedOf(s) ? 'نعم' : 'لا', Array.isArray(s.attendanceDates) ? s.attendanceDates.join('، ') : '', num(s.performanceRating), s.performanceNotes || '',
    s.surveySubmittedAt ? 'أُرسل' : '', s.certificateSentAt ? 'أُرسلت' : s.certificatePrinted ? 'طُبعت' : '', s.createdAt ? new Date(s.createdAt).toISOString().slice(0, 10) : ''
  ]));
  if ((w.teachers || []).length) {
    blank();
    title(`المعلمون المسجلون (${w.teachers.length})`);
    rows.push(['#', 'الاسم', 'الجوال', 'البريد', 'الوظيفة / التخصص', 'القاعة', 'الاحتياجات']);
    w.teachers.forEach((t, i) => rows.push([i + 1, t.fullName, t.phone, t.email, t.jobTitle, t.room, t.requirements || '']));
  }
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 22 }, { wch: 34 }, { wch: 46 }, { wch: 16 }, { wch: 18 }, ...Array(16).fill({ wch: 14 })];
  return ws;
};

const MAX_EXPORT = 500;

// POST /workshops/export-xlsx { ids } → the workbook.
const exportXlsx = async (req, res) => {
  try {
    const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(String))];
    if (!ids.length) return bad(res, 400, 'Choose workshops', 'حدّد ورشة واحدة على الأقل');
    if (ids.length > MAX_EXPORT) return bad(res, 400, 'Too many', `حدّد ${MAX_EXPORT} ورشة على الأكثر`);
    const list = await Workshop.findAll({
      where: { workshopId: ids },
      include: [
        { model: WorkshopStudent, as: 'students' },
        { model: Employee, as: 'assignedEmployee', attributes: ['employeeId', 'name'] }
      ],
      order: [['startDate', 'ASC'], ['title', 'ASC'], [{ model: WorkshopStudent, as: 'students' }, 'createdAt', 'ASC']]
    });
    if (!list.length) return bad(res, 404, 'Workshops not found', 'الورش غير موجودة');
    const teachers = await WorkshopTeacher.findAll({ where: { workshopId: list.map(w => w.workshopId) }, order: [['createdAt', 'ASC']] });
    const questions = await survey.loadQuestions(Settings);
    const wb = XLSX.utils.book_new();
    wb.Workbook = { Views: [{ RTL: true }] };
    const summary = [SUMMARY_HEAD];
    const sheets = [];
    const totals = { registered: 0, verified: 0, attended: 0, revenue: 0, responses: 0, certificates: 0, objectives: 0, ratingSum: 0, ratingN: 0 };
    const pcts = { pm: [], manager: [], final: [] };
    const used = new Set(['الملخص']);
    for (let i = 0; i < list.length; i++) {
      const w = list[i];
      w.teachers = teachers.filter(t => t.workshopId === w.workshopId);
      const items = await loadItems(w, models);
      const S = statsOf(w, items, questions);
      summary.push(summaryRow(i, w, S));
      totals.registered += S.registered; totals.verified += S.verified; totals.attended += S.attended; totals.revenue += S.revenue || 0;
      totals.responses += S.responses; totals.certificates += S.certificates;
      totals.objectives += S.objectives.total;
      if (donePct(S.objectives.pm) != null) pcts.pm.push(S.objectives.pm.pct);
      if (donePct(S.objectives.manager) != null) pcts.manager.push(S.objectives.manager.pct);
      if (S.objectives.final.pct != null) pcts.final.push(S.objectives.final.pct);
      if (S.ratings.overall != null) { totals.ratingSum += S.ratings.overall; totals.ratingN += 1; }
      sheets.push([sheetName(i, w.title, used), workshopSheet(w, items, S)]);
    }
    const mean = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);
    summary.push([]);
    summary.push(['', `الإجمالي — ${list.length} ورشة`, '', '', '', '', '', '', '', '', '', '', '', '',
      totals.registered, totals.verified, '', '', totals.attended, totals.registered ? Math.round((totals.attended / totals.registered) * 100) : null,
      round(totals.revenue, 2), '', totals.responses, totals.ratingN ? round(totals.ratingSum / totals.ratingN, 2) : null, totals.certificates, '',
      totals.objectives, mean(pcts.pm), mean(pcts.manager), mean(pcts.final), `اكتمل قياس ${pcts.final.length} من ${list.length}`]);
    const ws = XLSX.utils.aoa_to_sheet(summary);
    ws['!cols'] = SUMMARY_HEAD.map((h, i) => ({ wch: i === 1 ? 36 : Math.max(10, h.length + 2) }));
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: list.length, c: SUMMARY_HEAD.length - 1 } }) };
    XLSX.utils.book_append_sheet(wb, ws, 'الملخص');
    sheets.forEach(([name, sheet]) => XLSX.utils.book_append_sheet(wb, sheet, name));
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    const day = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.set('Content-Disposition', `attachment; filename="workshops-${day}.xlsx"; filename*=UTF-8''${encodeURIComponent(`الورش التدريبية ${day}.xlsx`)}`);
    res.send(buf);
  } catch (err) { fail(res, 'exportXlsx')(err); }
};

module.exports = {
  adminObjectives: getObjectives('admin'),
  adminSaveObjectives: saveObjectives('admin'),
  adminObjectivesBoard: board('admin'),
  pmObjectives: getObjectives('pm'),
  pmSaveObjectives: saveObjectives('pm'),
  pmObjectivesBoard: board('pm'),
  exportXlsx,
  _statsOf: statsOf
};

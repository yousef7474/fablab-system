// Workshops: measuring their objectives (utils/workshopObjectives.js) and
// the Excel export of selected workshops — a summary sheet with every
// workshop's results and numbers, then one sheet per workshop with all its
// data (details, numbers, objectives, registrants, teachers).
const XLSX = require('xlsx');
const { Op } = require('sequelize');
const models = require('../models');
const { Workshop, WorkshopStudent, WorkshopTeacher, WorkshopRequest, TrainingKit, Employee, Settings, Notification } = models;
const survey = require('../utils/workshopSurvey');
const { isPM } = require('./reviewFlow');
const {
  STATUS_AR, ROLES, ROLE_AR, BANDS, readEval, toStored, evaluate, itemsWithMarks, aidsWithMarks, kitDataOf, loadPlan, mergeMarks, mergeAidMarks, itemsFromText
} = require('../utils/workshopObjectives');
const { renderWorkshopEval } = require('../utils/workshopEvalDoc');
const { fmtKitNo } = require('../utils/kitNo');

const bad = (res, status, message, messageAr) => res.status(status).json({ message, messageAr });
const fail = (res, fn) => (err) => { console.error(`workshop reports ${fn}:`, err); res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' }); };

// ─────────────── The workshop evaluation ───────────────
//
// مسؤول إدارة المشاريع (scope 'pm', an employee login) and the manager
// (scope 'admin' with the admin role 'manager') each evaluate, at the same
// time, every objective and every teaching aid of the workshop
// (utils/workshopObjectives.js). The final result is issued by the
// manager's approval, once both evaluations are complete; it locks the
// evaluation until the manager withdraws it. Other admins see the results
// only, and the employee running the workshop does not evaluate it.

const ONLY_AR = 'تقييم الورش لمسؤول إدارة المشاريع والمدير فقط';
const LOCKED_AR = 'اعتمد المدير تقييم هذه الورشة — يلغي المدير الاعتماد لإعادة التقييم';

// { see, role: 'pm' | 'manager' | null } — role = the evaluation this
// login writes.
const access = async (req, scope) => {
  if (scope === 'pm') { const pm = await isPM(req.employee); return { see: pm, role: pm ? 'pm' : null }; }
  return { see: !!req.admin, role: req.admin?.role === 'manager' ? 'manager' : null };
};
const nameOfLogin = (req, role) => (role === 'pm' ? req.employee.name : (req.admin.fullName || req.admin.username || 'المدير'));
const notify = (o) => Notification.create({ ...o, title: String(o.title).slice(0, 300) }).catch(e => console.error('workshop evaluation notification:', e.message));

const payload = async (w, role) => {
  const { items, aids } = await loadPlan(w, models);
  const ev = readEval(w.objectivesEval);
  const E = evaluate(items, ev, aids);
  const locked = !!ev.approval;
  return {
    workshopId: w.workshopId, title: w.title, canEdit: !!role && !locked, locked, canApprove: role === 'manager',
    mine: role || null, mineAr: role ? ROLE_AR[role] : null,
    items: itemsWithMarks(items, ev), aids: aidsWithMarks(aids, ev),
    pm: E.pm, manager: E.manager, final: E.final, weights: E.weights, roles: ROLE_AR, bands: BANDS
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

// Load the workshop locked for update, change its evaluation, store it.
// `change(ev, plan)` returns an error { status, message, messageAr } or
// nothing; the evaluation and the plan before and after come back.
const withEval = (id, change) => models.sequelize.transaction(async (transaction) => {
  const w = await Workshop.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!w) return { error: { status: 404, message: 'Workshop not found', messageAr: 'الورشة غير موجودة' } };
  const plan = await loadPlan(w, models);
  if (!plan.items.length) return { error: { status: 409, message: 'No objectives', messageAr: 'لا توجد أهداف مسجلة لهذه الورشة' } };
  const ev = readEval(w.objectivesEval);
  const before = evaluate(plan.items, ev, plan.aids);
  const error = change(ev, plan, before);
  if (error) return { error };
  await w.update({ objectivesEval: toStored(plan.items, plan.aids, ev) }, { transaction });
  return { w, before, after: evaluate(plan.items, ev, plan.aids) };
});

// PUT { items?: [{ id, status, note }], aids?: [{ id, used, note }], comment? }
// → the caller's own evaluation (only what is sent changes).
const saveObjectives = (scope) => async (req, res) => {
  try {
    const a = await access(req, scope);
    if (!a.role) return bad(res, 403, 'Project manager or manager only', ONLY_AR);
    const b = req.body || {};
    if (!Array.isArray(b.items) && !Array.isArray(b.aids) && b.comment === undefined) return bad(res, 400, 'Nothing to save', 'أرسل نتائج التقييم');
    const by = nameOfLogin(req, a.role);
    const r = await withEval(req.params.id, (ev, plan) => {
      if (ev.approval) return { status: 409, message: 'Approved', messageAr: LOCKED_AR };
      const cur = ev[a.role];
      ev[a.role] = {
        marks: Array.isArray(b.items) ? mergeMarks(plan.items, cur, b.items) : cur.marks,
        aids: Array.isArray(b.aids) ? mergeAidMarks(plan.aids, cur, b.aids) : cur.aids,
        comment: b.comment === undefined ? cur.comment : String(b.comment || '').trim().slice(0, 3000),
        by, at: new Date().toISOString()
      };
      return null;
    });
    if (r.error) return bad(res, r.error.status, r.error.message, r.error.messageAr);
    // The other side hears once this evaluation is complete.
    if (!r.before[a.role].complete && r.after[a.role].complete) {
      const t = r.w.title;
      if (a.role === 'pm') notify({ audience: 'manager', type: 'workshop_eval_done', tone: 'info', actorName: by, title: `📏 أكمل مسؤول إدارة المشاريع تقييم ورشة «${t}»`, body: r.after.final.ready ? 'اكتمل التقييمان — بانتظار اعتمادك النهائي لإصدار النتيجة.' : 'بانتظار تقييمك ثم اعتمادك النهائي.' });
      else notify({ audience: 'pm', type: 'workshop_eval_done', tone: 'info', actorName: by, title: `📏 أكمل المدير تقييم ورشة «${t}»`, body: r.after.final.ready ? 'اكتمل التقييمان — بانتظار اعتماد المدير النهائي.' : 'بانتظار تقييمك لبنود الورشة.' });
    }
    res.json(await payload(r.w, a.role));
  } catch (err) { fail(res, 'saveObjectives')(err); }
};

// POST { note } — the manager's final approval: issues the result.
const approveObjectives = async (req, res) => {
  try {
    const a = await access(req, 'admin');
    if (a.role !== 'manager') return bad(res, 403, 'Manager only', 'الاعتماد النهائي لتقييم الورشة للمدير فقط');
    const by = nameOfLogin(req, 'manager');
    const r = await withEval(req.params.id, (ev, plan, E) => {
      if (ev.approval) return { status: 409, message: 'Already approved', messageAr: 'اعتُمد تقييم هذه الورشة من قبل' };
      if (!E.pm.complete) return { status: 409, message: 'Project manager not done', messageAr: `لا يمكن الاعتماد قبل أن يُكمل مسؤول إدارة المشاريع تقييم كل البنود — بقي ${E.pm.pending} من ${plan.items.length + plan.aids.length}` };
      if (!E.manager.complete) return { status: 409, message: 'Evaluate first', messageAr: `أكمل تقييمك لكل البنود أولًا — بقي ${E.manager.pending} من ${plan.items.length + plan.aids.length}` };
      ev.approval = { by, at: new Date().toISOString(), note: String(req.body?.note || '').trim().slice(0, 3000) };
      return null;
    });
    if (r.error) return bad(res, r.error.status, r.error.message, r.error.messageAr);
    const F = r.after.final;
    notify({ audience: 'pm', type: 'workshop_eval_approved', tone: 'good', actorName: by, title: `✅ اعتمد المدير تقييم ورشة «${r.w.title}» — النتيجة النهائية ${F.pct}% (${F.band})`, body: ev2body(F) });
    res.json(await payload(r.w, 'manager'));
  } catch (err) { fail(res, 'approveObjectives')(err); }
};
const ev2body = (F) => [`تحقق الأهداف ${F.objectivesPct}%`, F.aidsPct != null ? `استخدام الوسائل التعليمية ${F.aidsPct}%` : ''].filter(Boolean).join(' · ');

// DELETE — the manager withdraws the approval (the evaluation opens again).
const revokeObjectives = async (req, res) => {
  try {
    const a = await access(req, 'admin');
    if (a.role !== 'manager') return bad(res, 403, 'Manager only', 'إلغاء الاعتماد للمدير فقط');
    const r = await withEval(req.params.id, (ev) => {
      if (!ev.approval) return { status: 409, message: 'Not approved', messageAr: 'التقييم غير معتمد' };
      ev.approval = null;
      return null;
    });
    if (r.error) return bad(res, r.error.status, r.error.message, r.error.messageAr);
    res.json(await payload(r.w, 'manager'));
  } catch (err) { fail(res, 'revokeObjectives')(err); }
};

// The board: every workshop with objectives. Those made from a training
// kit wait for evaluating once they end («بانتظار تقييمك» until this
// login's evaluation covers every item; for the manager also «بانتظار
// اعتمادك» once both are complete); a workshop made by hand with an
// objectives text can be evaluated too but is not counted.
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
      const plan = ev.items.length ? { items: ev.items, aids: ev.aids } : (fromKit ? await loadPlan(w, models) : { items: itemsFromText(w.objectives), aids: [] });
      if (!plan.items.length) continue;
      const last = w.endDate || w.startDate;
      const ended = w.status === 'completed' || (!!last && last < today);
      const E = evaluate(plan.items, ev, plan.aids);
      const open = a.role === 'manager' ? (!E.manager.complete || E.final.stage === 'approval')
        : a.role === 'pm' ? !E.pm.complete
          : !E.final.approved;
      out.push({
        workshopId: w.workshopId, title: w.title, status: w.status, startDate: w.startDate, endDate: w.endDate,
        startTime: w.startTime, endTime: w.endTime, presenter: w.presenter || null, employee: w.assignedEmployee?.name || null,
        fromKit, kit: kit ? { number: kit.kitNumber, title: kit.title } : null,
        ended, started: !!w.startDate && w.startDate <= today,
        total: plan.items.length, aids: plan.aids.length, pm: E.pm, manager: E.manager, final: E.final,
        waitingMe: fromKit && ended && open && !E.final.approved
      });
    }
    res.json({ canEdit: !!a.role, mine: a.role, mineAr: a.role ? ROLE_AR[a.role] : null, roles: ROLE_AR, today, workshops: out });
  } catch (err) { fail(res, 'objectivesBoard')(err); }
};

// GET …/objectives/report[?format=pdf][&blank=1] — the evaluation report
// of one workshop (blank = the empty form, to fill by hand).
const reportObjectives = (scope) => async (req, res) => {
  try {
    const a = await access(req, scope);
    if (!a.see) return bad(res, 403, 'Project manager or manager only', ONLY_AR);
    const w = await Workshop.findByPk(req.params.id, {
      include: [{ model: Employee, as: 'assignedEmployee', attributes: ['employeeId', 'name'] }, { model: WorkshopStudent, as: 'students', attributes: ['paymentStatus', 'attended', 'attendanceDates'] }]
    });
    if (!w) return bad(res, 404, 'Workshop not found', 'الورشة غير موجودة');
    const plan = await loadPlan(w, models);
    const ev = readEval(w.objectivesEval);
    const k = await kitDataOf(w, models);
    const st = w.students || [];
    const blank = req.query.blank === '1' || req.query.blank === 'true';
    const html = renderWorkshopEval({
      w, plan, ev, E: evaluate(plan.items, ev, plan.aids), blank,
      kit: k?.kit ? { number: fmtKitNo(k.kit), title: k.kit.title, version: k.version } : null,
      numbers: { registered: st.length, attended: st.filter(attendedOf).length, days: daysOf(w), time: timeOf(w) }
    });
    const fileName = `${blank ? 'نموذج تقييم ورشة' : 'تقرير تقييم ورشة'} — ${String(w.title || '').replace(/[\\/:*?"<>|]/g, ' ').slice(0, 80)}.pdf`;
    if (req.query.format === 'pdf') {
      const { generatePdfFromHtml } = require('../utils/pdfGenerator');
      const pdf = await generatePdfFromHtml(html, { landscape: false, format: 'A4', timeout: 120000 });
      res.set('Content-Type', 'application/pdf');
      res.set('Content-Disposition', `attachment; filename="evaluation.pdf"; filename*=UTF-8''${encodeURIComponent(fileName)}`);
      return res.send(pdf);
    }
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.set('Cache-Control', 'no-store');
    res.send(html);
  } catch (err) { fail(res, 'reportObjectives')(err); }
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

// One workshop's numbers (the summary row and its sheet). `plan` = its
// objectives and teaching aids; the evaluations come from w.objectivesEval.
const statsOf = (w, plan, questions) => {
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
    objectives: { total: plan.items.length, aids: plan.aids.length, ...evaluate(plan.items, readEval(w.objectivesEval), plan.aids) }
  };
};

const SUMMARY_HEAD = [
  '#', 'اسم الورشة', 'النوع', 'الحالة', 'المقدم', 'الموظف المسؤول', 'القاعة', 'تاريخ البداية', 'تاريخ النهاية', 'الوقت',
  'عدد الأيام', 'الساعات', 'السعر (ريال)', 'المقاعد', 'المسجلون', 'الدفع المؤكد', 'بانتظار التحقق', 'المرفوض', 'الحاضرون', 'نسبة الحضور %',
  'الإيراد المؤكد (ريال)', 'الخصومات (ريال)', 'ردود الاستبيان', 'متوسط التقييم (من 5)', 'الشهادات', 'المعلمون المسجلون',
  'الأهداف', 'الوسائل التعليمية', 'تقييم إدارة المشاريع %', 'تقييم المدير %', 'تحقق الأهداف (المتوسط) %', 'استخدام الوسائل (المتوسط) %',
  'النتيجة النهائية %', 'التقدير', 'حالة التقييم'
];
// The evaluation state of one workshop, in words.
const measureState = (O) => {
  if (!O.total) return 'لا توجد أهداف';
  if (O.final.approved) return 'اعتمد المدير التقييم';
  if (O.final.stage === 'approval') return 'بانتظار اعتماد المدير';
  if (!O.pm.started && !O.manager.started) return 'لم يُقيَّم';
  return `بانتظار ${O.final.waitingAr.join(' و')}`;
};
// An evaluator's score once they evaluated every item.
const donePct = (S) => (S.complete ? S.score : null);
const timeOf = (w) => [w.startTime, w.endTime].filter(Boolean).map(t => String(t).slice(0, 5)).join(' – ');
const typeOf = (w) => (w.isEducation ? 'تعليمية' : w.isPublic === false ? 'خاصة' : 'عامة');

const summaryRow = (i, w, S) => [
  i + 1, w.title, typeOf(w), STATUS_LABEL[w.status] || w.status, w.presenter || '', w.assignedEmployee?.name || '', w.room || '',
  w.startDate || '', w.endDate || '', timeOf(w), daysOf(w), num(w.totalHours), num(w.price) || 0, num(w.maxParticipants),
  S.registered, S.verified, S.pending, S.rejected, S.attended, S.attendPct, S.revenue, S.discounts, S.responses, S.ratings.overall,
  S.certificates, S.teachers, S.objectives.total, S.objectives.aids, donePct(S.objectives.pm), donePct(S.objectives.manager),
  S.objectives.final.objectivesPct, S.objectives.final.aidsPct, S.objectives.final.pct, S.objectives.final.band || '', measureState(S.objectives)
];

// Sheet names: ≤ 31 characters, none of : \ / ? * [ ], unique.
const sheetName = (i, title, used) => {
  const base = `${i + 1}- ${String(title || 'ورشة').replace(/[:\\/?*[\]]/g, ' ').replace(/\s+/g, ' ').trim()}`.slice(0, 31).trim();
  let name = base; let k = 2;
  while (used.has(name)) { name = `${base.slice(0, 27)} (${k})`; k += 1; }
  used.add(name);
  return name;
};

const workshopSheet = (w, plan, S) => {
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
    ['تقييم إدارة المشاريع %', donePct(S.objectives.pm)],
    ['تقييم المدير %', donePct(S.objectives.manager)],
    ['تحقق الأهداف (المتوسط) %', S.objectives.final.objectivesPct],
    ['استخدام الوسائل التعليمية (المتوسط) %', S.objectives.final.aidsPct],
    ['النتيجة النهائية للتقييم %', S.objectives.final.pct],
    ['التقدير', S.objectives.final.band || ''],
    ['حالة التقييم', measureState(S.objectives)],
    ...(S.objectives.final.approval ? [['اعتمده', `${S.objectives.final.approval.by || ''} — ${String(S.objectives.final.approval.at).slice(0, 10)}`]] : [])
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
  title(`تحقق الأهداف${who ? ` — ${who}` : ''}`);
  rows.push(['الرمز', 'الهدف العام', 'الهدف التفصيلي', 'المخرج الذي يثبته', 'النتيجة المطلوبة', 'تقييم إدارة المشاريع', 'تقييم المدير', 'متوسط الهدف %', 'ملاحظة إدارة المشاريع', 'ملاحظة المدير']);
  const EV = readEval(w.objectivesEval);
  const marked = itemsWithMarks(plan.items, EV);
  const ar = (m) => (m.status ? STATUS_AR[m.status] : 'لم يُقيَّم');
  if (marked.length) marked.forEach(x => rows.push([x.code, x.goal || '', x.text, (x.outputs || []).join('، '), x.result || '', ar(x.pm), ar(x.manager), x.avg, x.pm.note || '', x.manager.note || '']));
  else rows.push(['—', '', 'لا توجد أهداف مسجلة', '', '', '', '', '', '', '']);
  if (plan.aids.length) {
    blank();
    title('الوسائل التعليمية وأساليب التقديم');
    rows.push(['الرمز', 'الأسلوب', 'الوسيلة', 'كيف ومتى تُستخدم', 'الأهداف التي تخدمها', 'إدارة المشاريع', 'المدير', 'ملاحظة إدارة المشاريع', 'ملاحظة المدير']);
    const u = (m) => (m.used === true ? '✓ استُخدمت' : m.used === false ? '✗ لم تُستخدم' : 'لم يُقيَّم');
    aidsWithMarks(plan.aids, EV).forEach(x => rows.push([x.code, x.catAr || '', x.title, x.use || '', (x.objectives || []).join('، '), u(x.pm), u(x.manager), x.pm.note || '', x.manager.note || '']));
  }
  const comments = ROLES.filter(r => EV[r].comment).map(r => [`ملاحظات ${ROLE_AR[r]}`, EV[r].comment]);
  if (EV.approval?.note) comments.push(['توصيات المدير عند الاعتماد', EV.approval.note]);
  if (comments.length) { blank(); title('الملاحظات والتوصيات'); comments.forEach(c => rows.push(c)); }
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
    const pcts = { pm: [], manager: [], final: [], obj: [], aids: [] };
    const used = new Set(['الملخص']);
    for (let i = 0; i < list.length; i++) {
      const w = list[i];
      w.teachers = teachers.filter(t => t.workshopId === w.workshopId);
      const plan = await loadPlan(w, models);
      const S = statsOf(w, plan, questions);
      summary.push(summaryRow(i, w, S));
      totals.registered += S.registered; totals.verified += S.verified; totals.attended += S.attended; totals.revenue += S.revenue || 0;
      totals.responses += S.responses; totals.certificates += S.certificates;
      totals.objectives += S.objectives.total;
      if (donePct(S.objectives.pm) != null) pcts.pm.push(S.objectives.pm.score);
      if (donePct(S.objectives.manager) != null) pcts.manager.push(S.objectives.manager.score);
      if (S.objectives.final.objectivesPct != null) pcts.obj.push(S.objectives.final.objectivesPct);
      if (S.objectives.final.aidsPct != null) pcts.aids.push(S.objectives.final.aidsPct);
      if (S.objectives.final.pct != null) pcts.final.push(S.objectives.final.pct);
      if (S.ratings.overall != null) { totals.ratingSum += S.ratings.overall; totals.ratingN += 1; }
      sheets.push([sheetName(i, w.title, used), workshopSheet(w, plan, S)]);
    }
    const mean = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);
    summary.push([]);
    summary.push(['', `الإجمالي — ${list.length} ورشة`, '', '', '', '', '', '', '', '', '', '', '', '',
      totals.registered, totals.verified, '', '', totals.attended, totals.registered ? Math.round((totals.attended / totals.registered) * 100) : null,
      round(totals.revenue, 2), '', totals.responses, totals.ratingN ? round(totals.ratingSum / totals.ratingN, 2) : null, totals.certificates, '',
      totals.objectives, '', mean(pcts.pm), mean(pcts.manager), mean(pcts.obj), mean(pcts.aids), mean(pcts.final), '', `اعتُمد تقييم ${pcts.final.length} من ${list.length}`]);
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
  adminApproveObjectives: approveObjectives,
  adminRevokeObjectives: revokeObjectives,
  adminObjectivesReport: reportObjectives('admin'),
  pmObjectivesReport: reportObjectives('pm'),
  adminObjectives: getObjectives('admin'),
  adminSaveObjectives: saveObjectives('admin'),
  adminObjectivesBoard: board('admin'),
  pmObjectives: getObjectives('pm'),
  pmSaveObjectives: saveObjectives('pm'),
  pmObjectivesBoard: board('pm'),
  exportXlsx,
  _statsOf: statsOf
};

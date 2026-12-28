// «العام والأرشيف» — the platform's years (PlatformYear).
//
// The manager follows the active year live (every service's numbers, the
// months, workshops, supported projects, 3D printing / store, what is still
// open), sets the year's goals, and — from December 1 — starts the next year:
// the active year is archived with a frozen snapshot (nothing is deleted:
// beneficiaries, requests and files stay as they are), the new year opens
// with its own goals, and the next Mawhiba / Summer FabLab seasons can be
// prepared. A year archived before Dec 31 gets its final numbers once the
// calendar year is over. Each year prints as an annual report (HTML / PDF);
// the shared overview link shows the archive to the higher management too.
const { sequelize, PlatformYear, MawhbaSeason, SummerSeason } = require('../models');
const PY = require('../utils/platformYear');
const { generatePdfFromHtml } = require('../utils/pdfGenerator');
const { renderYearReport } = require('../utils/yearReportDoc');

const bad = (res, status, message, messageAr, extra = {}) => res.status(status).json({ message, messageAr, ...extra });
const fail = (res, fn) => (err) => { console.error(`platform year ${fn}:`, err); if (!res.headersSent) res.status(500).json({ message: 'Server error', messageAr: 'حدث خطأ في الخادم' }); };
const who = (req) => req.admin?.fullName || req.admin?.username || 'المدير';
const safe = async (label, fn, fallback) => { try { return await fn(); } catch (e) { console.warn(`year snapshot: ${label} skipped:`, e.message); return fallback; } };
const n = (v) => Number(v || 0);

const TARGET_KEYS = ['registrations', 'beneficiaries', 'workshops', 'students', 'visits', 'projects', 'successStories', 'print3d'];
const cleanTargets = (t) => {
  const out = {};
  TARGET_KEYS.forEach(k => { const v = Math.round(Number(t?.[k])); if (Number.isFinite(v) && v > 0 && v < 1e7) out[k] = v; });
  return out;
};

// ═════════════════════ The year's numbers ═════════════════════
const snapshot = async (y) => {
  const { MODULES, SECTION_AR, APPLICANT_AR } = require('./overviewController');
  const { from, to, start, end } = PY.yearRange(y);
  const R = { from, to, start, end };
  const rows = async (sql, extra = {}) => (await sequelize.query(sql, { replacements: { ...R, ...extra } }))[0];
  const one = async (sql, extra) => (await rows(sql, extra))[0] || {};
  const inYear = (col = '"createdAt"') => `${col} >= :from AND ${col} < :to`;

  const months = Array(12).fill(0);
  const modules = (await Promise.all(MODULES.map(m => safe(`module ${m.key}`, async () => {
    const r = await one(`SELECT COUNT(*) FILTER (WHERE ${inYear()}) AS year, COUNT(*) FILTER (WHERE "createdAt" < :to) AS upto FROM "${m.table}"`);
    const byMonth = await rows(`SELECT EXTRACT(MONTH FROM ("createdAt" AT TIME ZONE 'Asia/Riyadh'))::int AS m, COUNT(*) AS c FROM "${m.table}" WHERE ${inYear()} GROUP BY 1`);
    byMonth.forEach(b => { months[b.m - 1] += n(b.c); });
    return { key: m.key, ar: m.ar, en: m.en, year: n(r.year), upto: n(r.upto) };
  }, null)))).filter(Boolean);

  const registrationMonths = Array(12).fill(0);
  await safe('registration months', async () => {
    (await rows(`SELECT EXTRACT(MONTH FROM ("createdAt" AT TIME ZONE 'Asia/Riyadh'))::int AS m, COUNT(*) AS c FROM "registrations" WHERE ${inYear()} GROUP BY 1`))
      .forEach(b => { registrationMonths[b.m - 1] = n(b.c); });
  });
  const sections = await safe('sections', async () => (await rows(`SELECT "fablabSection" AS s, COUNT(*) AS c FROM "registrations" WHERE ${inYear()} GROUP BY 1 ORDER BY 2 DESC`))
    .filter(r => r.s).map(r => ({ key: r.s, ar: SECTION_AR[r.s] || r.s, count: n(r.c) })), []);
  const applicantTypes = await safe('applicant types', async () => (await rows(`SELECT u."applicationType" AS t, COUNT(*) AS c FROM "registrations" r JOIN "users" u ON u."userId" = r."userId" WHERE ${inYear('r."createdAt"')} GROUP BY 1 ORDER BY 2 DESC`))
    .filter(r => r.t).map(r => ({ key: r.t, ar: APPLICANT_AR[r.t] || r.t, count: n(r.c) })), []);
  const beneficiaries = await safe('beneficiaries', async () => n((await one(`SELECT COUNT(DISTINCT "userId") AS c FROM "registrations" WHERE ${inYear()}`)).c), 0);
  const newUsers = await safe('new users', async () => n((await one(`SELECT COUNT(*) AS c FROM "users" WHERE ${inYear()}`)).c), 0);

  const workshops = await safe('workshops', async () => {
    const w = await one(`SELECT COUNT(*) FILTER (WHERE "status" <> 'cancelled') AS held, COUNT(*) FILTER (WHERE "status" = 'completed') AS completed FROM "workshops" WHERE "startDate" >= :start AND "startDate" < :end`);
    const s = await one(`SELECT COUNT(*) AS c FROM "workshop_students" s JOIN "workshops" w ON w."workshopId" = s."workshopId" WHERE w."startDate" >= :start AND w."startDate" < :end AND (s."paymentStatus" <> 'rejected' OR s."paymentStatus" IS NULL)`);
    return { held: n(w.held), completed: n(w.completed), students: n(s.c) };
  }, { held: 0, completed: 0, students: 0 });

  const projects = await safe('projects', async () => {
    const p = await one(`SELECT COUNT(*) FILTER (WHERE ${inYear()}) AS requests,
        COUNT(*) FILTER (WHERE ${inYear('"approvedAt"')} AND "approvalStatus" = 'approved') AS approved,
        COUNT(*) FILTER (WHERE ${inYear('"successAt"')}) AS success,
        COUNT(*) FILTER (WHERE ${inYear('"followCompletedAt"')}) AS completed
      FROM "project_support_requests"`);
    const f = await safe('project finance', () => one(`SELECT COALESCE(SUM("total") FILTER (WHERE "status" = 'approved' AND ${inYear('"decidedAt"')}), 0) AS approved FROM "project_finance_requests"`), {});
    const i = await safe('project invoices', () => one(`SELECT COALESCE(SUM("amount"), 0) AS spent, COUNT(*) AS c FROM "project_invoices" WHERE "invoiceDate" >= :start AND "invoiceDate" < :end`), {});
    return { requests: n(p.requests), approved: n(p.approved), success: n(p.success), completed: n(p.completed), financeApproved: n(f.approved), spent: n(i.spent), invoices: n(i.c) };
  }, { requests: 0, approved: 0, success: 0, completed: 0, financeApproved: 0, spent: 0, invoices: 0 });

  const services = await safe('services', async () => {
    const p = await one(`SELECT COUNT(*) FILTER (WHERE ${inYear()}) AS requests, COUNT(*) FILTER (WHERE ${inYear()} AND "status" = 'completed') AS completed,
        COALESCE(SUM("estimatedCost") FILTER (WHERE ${inYear('"paidAt"')}), 0) AS revenue FROM "print3d_requests"`);
    const s = await one(`SELECT COUNT(*) FILTER (WHERE ${inYear()}) AS orders, COUNT(*) FILTER (WHERE ${inYear()} AND "status" = 'completed') AS completed,
        COALESCE(SUM("total") FILTER (WHERE ${inYear('"paidAt"')}), 0) AS revenue FROM "store_orders"`);
    return { print3d: { requests: n(p.requests), completed: n(p.completed), revenue: n(p.revenue) }, store: { orders: n(s.orders), completed: n(s.completed), revenue: n(s.revenue) } };
  }, { print3d: { requests: 0, completed: 0, revenue: 0 }, store: { orders: 0, completed: 0, revenue: 0 } });

  const visits = await safe('visits', async () => n((await one(`SELECT COUNT(*) AS c FROM "fablab_visits" WHERE ${inYear()}`)).c), 0);
  const custody = await safe('custody', async () => n((await one(`SELECT COUNT(*) AS c FROM "custody_records" WHERE ${inYear()}`)).c), 0);
  const employees = await safe('employees', async () => n((await one(`SELECT COUNT(*) AS c FROM "employees" WHERE "isActive" = true`)).c), 0);

  const total = modules.reduce((a, m) => a + m.year, 0);
  return {
    year: y, takenAt: new Date().toISOString(), complete: Date.now() >= to.getTime(),
    total, beneficiaries, newUsers, months, registrationMonths, modules, sections, applicantTypes,
    workshops, projects, services, visits, custody, employees
  };
};

// What is still open right now (carried into the next year).
const openItems = async () => {
  const { MODULES } = require('./overviewController');
  const one = async (sql) => (await sequelize.query(sql))[0][0] || {};
  const list = (await Promise.all(MODULES.filter(m => m.pending).map(m => safe(`open ${m.key}`, async () => {
    const r = await one(`SELECT COUNT(*) AS c FROM "${m.table}" WHERE ${m.pending}`);
    return n(r.c) ? { key: m.key, ar: m.ar, count: n(r.c) } : null;
  }, null)))).filter(Boolean);
  const add = async (key, ar, sql) => { const c = await safe(key, async () => n((await one(sql)).c), 0); if (c) list.push({ key, ar, count: c }); };
  await add('projects', 'مشاريع مدعومة قيد التنفيذ', `SELECT COUNT(*) AS c FROM "project_support_requests" WHERE "approvalStatus" = 'approved' AND ("followStatus" IN ('planning','plan_review','active','completed') OR ("followEmployeeId" IS NULL))`);
  await add('finance', 'طلبات مالية للمشاريع بانتظار الاعتماد', `SELECT COUNT(*) AS c FROM "project_finance_requests" WHERE "status" = 'submitted'`);
  await add('custody', 'عهد قائمة', `SELECT COUNT(*) AS c FROM "custody_records" WHERE "status" IN ('entry_pending','active','exit_pending')`);
  await add('services', 'طباعة ومتجر مُسندة لم تُسلَّم', `SELECT COUNT(*) AS c FROM "service_assignments" WHERE "status" IN ('awaiting','accepted')`);
  return list.sort((a, b) => b.count - a.count);
};

// ═════════════════════ Rules ═════════════════════
const startRule = (active) => {
  const today = PY.riyadhToday();
  const cal = Number(today.slice(0, 4));
  const next = active + 1;
  const from = `${active}-12-01`;
  if (next > cal + 1) return { next, can: false, from, why: `لا يمكن بدء عام ${next} قبل بداية عام ${cal + 1}` };
  if (today < from) return { next, can: false, from, why: `يمكن بدء عام ${next} ابتداءً من 1 ديسمبر ${active}` };
  return { next, can: true, from, overdue: cal > active };
};
// The latest start can be undone while the new year has not begun on the
// calendar, or within 7 days of starting it.
const undoRule = (openRow, prev) => {
  if (!openRow || !prev || prev.status !== 'archived' || prev.year !== openRow.year - 1) return false;
  const cal = PY.riyadhYear();
  return cal < openRow.year || (openRow.openedAt && Date.now() - new Date(openRow.openedAt).getTime() < 7 * 864e5);
};

// A year archived before its end gets its final numbers after Dec 31.
const finalize = async (row) => {
  const { to } = PY.yearRange(row.year);
  if (row.status !== 'archived' || row.finalizedAt || Date.now() < to.getTime()) return row;
  await row.update({ snapshot: await snapshot(row.year), finalizedAt: new Date() });
  return row;
};

const yearJson = (r) => {
  const j = r.toJSON ? r.toJSON() : r;
  return { ...j, targets: j.targets || {} };
};

// ═════════════════════ Endpoints ═════════════════════

// GET /status — light: the active year and whether the next can start.
exports.status = async (req, res) => {
  try {
    const active = await PY.activeYear();
    const rule = startRule(active);
    res.set('Cache-Control', 'no-store');
    res.json({ active, calendarYear: PY.riyadhYear(), canStartNext: rule.can, next: rule.next, overdue: !!rule.overdue, startFrom: rule.from });
  } catch (err) { fail(res, 'status')(err); }
};

// GET / — the active year live + every year (archived ones with their snapshot).
exports.list = async (req, res) => {
  try {
    const active = await PY.activeYear();
    let years = await PlatformYear.findAll({ order: [['year', 'DESC']] });
    for (const y of years) await finalize(y);
    years = await PlatformYear.findAll({ order: [['year', 'DESC']] });
    const openRow = years.find(y => y.status === 'open');
    const prev = years.find(y => y.year === active - 1);
    const [live, carried] = await Promise.all([snapshot(active), openItems()]);
    const rule = startRule(active);
    res.set('Cache-Control', 'no-store');
    res.json({
      active, calendarYear: PY.riyadhYear(), live, open: carried,
      canStartNext: rule.can, next: rule.next, startFrom: rule.from, startWhy: rule.why || null, overdue: !!rule.overdue,
      canUndo: undoRule(openRow, prev),
      seasons: {
        mawhba: !!(await safe('mawhba season', () => MawhbaSeason.count({ where: { year: rule.next } }), 0)),
        summer: !!(await safe('summer season', () => SummerSeason.count({ where: { year: rule.next } }), 0))
      },
      years: years.map(yearJson)
    });
  } catch (err) { fail(res, 'list')(err); }
};

// POST /start { confirm, targets, seasons: { mawhba, summer }, notes }
exports.start = async (req, res) => {
  try {
    const active = await PY.activeYear();
    const rule = startRule(active);
    if (!rule.can) return bad(res, 409, 'Too early', rule.why);
    if (String(req.body?.confirm || '').trim() !== String(active)) return bad(res, 400, 'Confirm', `للتأكيد اكتب ${active}`);
    const [snap, carried] = await Promise.all([snapshot(active), openItems()]);
    const by = who(req);
    const created = [];
    const meta = {};
    try {
    await sequelize.transaction(async (transaction) => {
      await sequelize.query(`SELECT pg_advisory_xact_lock(hashtext('platform_year_start'))`, { transaction });
      const cur = await PlatformYear.findByPk(active, { transaction, lock: transaction.LOCK.UPDATE });
      if (!cur || cur.status !== 'open') { const e = new Error('moved'); e.code = 'MOVED'; throw e; }
      const exists = await PlatformYear.findByPk(rule.next, { transaction });
      if (exists) { const e = new Error('exists'); e.code = 'EXISTS'; throw e; }
      await cur.update({ status: 'archived', archivedAt: new Date(), archivedBy: by, snapshot: snap, carried, finalizedAt: snap.complete ? new Date() : null }, { transaction });
      const want = req.body?.seasons || {};
      if (want.mawhba && !(await MawhbaSeason.count({ where: { year: rule.next }, transaction }))) {
        const ms = await MawhbaSeason.create({ name: `موهبة ${rule.next}`, year: rule.next, isActive: false }, { transaction });
        meta.mawhbaSeasonId = ms.seasonId;
        created.push(`موسم «موهبة ${rule.next}»`);
      }
      if (want.summer && !(await SummerSeason.count({ where: { year: rule.next }, transaction }))) {
        const ss = await SummerSeason.create({ name: `صيف فاب لاب ${rule.next}`, year: rule.next, isActive: false }, { transaction });
        meta.summerSeasonId = ss.seasonId;
        created.push(`موسم «صيف فاب لاب ${rule.next}»`);
      }
      await PlatformYear.create({ year: rule.next, status: 'open', openedAt: new Date(), openedBy: by, targets: cleanTargets(req.body?.targets), notes: String(req.body?.notes || '').trim().slice(0, 4000) || null, meta }, { transaction });
    });
    } catch (e) {
      if (e.code === 'MOVED') return bad(res, 409, 'Moved', 'تغيّر العام النشط — حدّث الصفحة');
      if (e.code === 'EXISTS') return bad(res, 409, 'Exists', `عام ${rule.next} موجود مسبقًا`);
      throw e;
    }
    PY.forget();
    res.json({ active: rule.next, created, messageAr: `أُرشف عام ${active} وبدأ عام ${rule.next}${created.length ? ` — وأُنشئ ${created.join(' و')} (غير مفعّل حتى بدايته)` : ''}` });
  } catch (err) { fail(res, 'start')(err); }
};

// GET /active — { year, start, end } of the open year (all boards).
exports.active = async (req, res) => {
  try {
    const { year, start, end } = await PY.activeRange();
    res.set('Cache-Control', 'no-store');
    res.json({ year, start, end });
  } catch (err) { fail(res, 'active')(err); }
};

// POST /undo — the latest start, back to the previous year.
exports.undo = async (req, res) => {
  try {
    const openRow = await PlatformYear.findOne({ where: { status: 'open' }, order: [['year', 'DESC']] });
    const prev = openRow && await PlatformYear.findByPk(openRow.year - 1);
    if (!undoRule(openRow, prev)) return bad(res, 409, 'Cannot undo', 'لا يمكن التراجع الآن — يُتاح التراجع قبل بداية العام الجديد في التقويم أو خلال 7 أيام من بدئه');
    const removed = [];
    const kept = [];
    await sequelize.transaction(async (transaction) => {
      await prev.update({ status: 'open', archivedAt: null, archivedBy: null, finalizedAt: null, carried: null }, { transaction });
      // The seasons this start created go too — unless something was already added to them.
      const meta = openRow.meta || {};
      if (meta.mawhbaSeasonId) {
        const used = await sequelize.query(`SELECT COUNT(*)::int AS c FROM mawhba_students WHERE "seasonId" = :id`, { replacements: { id: meta.mawhbaSeasonId }, transaction }).then(([r]) => r[0].c).catch(() => 1);
        const s = await MawhbaSeason.findByPk(meta.mawhbaSeasonId, { transaction });
        if (s && !used && !s.isActive) { await s.destroy({ transaction }); removed.push(s.name); } else if (s) kept.push(s.name);
      }
      if (meta.summerSeasonId) {
        const used = await sequelize.query(`SELECT (SELECT COUNT(*) FROM summer_programs WHERE "seasonId" = :id) + (SELECT COUNT(*) FROM summer_teachers WHERE "seasonId" = :id) + (SELECT COUNT(*) FROM summer_students WHERE "seasonId" = :id) AS c`, { replacements: { id: meta.summerSeasonId }, transaction }).then(([r]) => Number(r[0].c)).catch(() => 1);
        const s = await SummerSeason.findByPk(meta.summerSeasonId, { transaction });
        if (s && !used && !s.isActive) { await s.destroy({ transaction }); removed.push(s.name); } else if (s) kept.push(s.name);
      }
      await openRow.destroy({ transaction });
    });
    PY.forget();
    res.json({ active: prev.year, removed, kept, messageAr: `أُلغي بدء عام ${openRow.year} — عاد عام ${prev.year} عامًا نشطًا${removed.length ? ` · حُذف ${removed.join(' و')}` : ''}${kept.length ? ` · بقي ${kept.join(' و')} لأنه مستخدم` : ''}` });
  } catch (err) { fail(res, 'undo')(err); }
};

// PUT /:year { targets, notes } — the goals (open year) / notes (any year).
exports.update = async (req, res) => {
  try {
    const row = await PlatformYear.findByPk(Number(req.params.year));
    if (!row) return bad(res, 404, 'Not found', 'العام غير موجود');
    const patch = {};
    if (req.body?.targets !== undefined) {
      if (row.status !== 'open') return bad(res, 409, 'Archived', 'أهداف العام المؤرشف لا تتغير');
      patch.targets = cleanTargets(req.body.targets);
    }
    if (req.body?.notes !== undefined) patch.notes = String(req.body.notes || '').trim().slice(0, 4000) || null;
    await row.update(patch);
    res.json({ ...yearJson(row), messageAr: 'حُفظ' });
  } catch (err) { fail(res, 'update')(err); }
};

// POST /:year/refresh — recompute an archived year's snapshot (data is never deleted).
exports.refresh = async (req, res) => {
  try {
    const row = await PlatformYear.findByPk(Number(req.params.year));
    if (!row || row.status !== 'archived') return bad(res, 404, 'Not found', 'العام المؤرشف غير موجود');
    const snap = await snapshot(row.year);
    await row.update({ snapshot: snap, finalizedAt: snap.complete ? new Date() : null });
    res.json({ ...yearJson(row), messageAr: `حُدّثت أرقام عام ${row.year}` });
  } catch (err) { fail(res, 'refresh')(err); }
};

// The year to print / show: archived → its snapshot; open → live.
const yearData = async (y) => {
  const row = await PlatformYear.findByPk(y);
  if (!row) return null;
  await finalize(row);
  const snap = row.status === 'archived' && row.snapshot ? row.snapshot : await snapshot(y);
  return { row: yearJson(row), snap, carried: row.status === 'archived' ? row.carried || [] : await openItems() };
};

const sendReport = async (req, res, data) => {
  const html = renderYearReport(data.row, data.snap, data.carried);
  if (req.query.format === 'pdf') {
    const pdf = await generatePdfFromHtml(html, { landscape: false, format: 'A4', timeout: 120000 });
    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', `attachment; filename="annual-report-${data.row.year}.pdf"; filename*=UTF-8''${encodeURIComponent(`التقرير السنوي ${data.row.year}.pdf`)}`);
    return res.send(pdf);
  }
  res.set('Content-Type', 'text/html; charset=utf-8');
  res.set('Cache-Control', 'no-store');
  return res.send(html);
};

// GET /:year/report — the annual report (HTML, ?format=pdf).
exports.report = async (req, res) => {
  try {
    const data = await yearData(Number(req.params.year));
    if (!data) return bad(res, 404, 'Not found', 'العام غير موجود');
    await sendReport(req, res, data);
  } catch (err) { fail(res, 'report')(err); }
};

// ── The shared overview link (higher management) ──
// GET /overview/:token/years — the years with their snapshot.
exports.publicList = async (req, res) => {
  try {
    const active = await PY.activeYear();
    const years = await PlatformYear.findAll({ order: [['year', 'DESC']] });
    for (const y of years) await finalize(y);
    res.set('Cache-Control', 'no-store');
    res.json({ active, years: (await PlatformYear.findAll({ order: [['year', 'DESC']] })).map(y => ({ year: y.year, status: y.status, archivedAt: y.archivedAt, finalizedAt: y.finalizedAt, targets: y.targets || {}, snapshot: y.status === 'archived' ? y.snapshot : null })) });
  } catch (err) { fail(res, 'publicList')(err); }
};
// GET /overview/:token/years/:year/report
exports.publicReport = exports.report;

exports.snapshot = snapshot;
exports.openItems = openItems;

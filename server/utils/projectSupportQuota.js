// Project support requests per person: one a calendar year (Asia/Riyadh),
// unless the manager allows more for that year (ProjectSupportQuota). The
// person is known by national ID or phone — from an earlier request, or
// from the platform's registered users — so a returning person types only
// one of them and is not asked for his data again.
const { Op, where: sqlWhere, fn, col } = require('sequelize');
const { ProjectSupportRequest, ProjectSupportQuota, User } = require('../models');

const DEFAULT_ALLOWED = 1;
const MAX_ALLOWED = 10;

// Digits only (Arabic-Indic digits converted).
const digits = (v) => String(v == null ? '' : v)
  .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
  .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
  .replace(/\D/g, '');

// A Saudi mobile written any way → the forms it may be stored in.
const phoneVariants = (v) => {
  const d = digits(v);
  if (!d) return [];
  let local = d;
  if (d.startsWith('00966')) local = `0${d.slice(5)}`;
  else if (d.startsWith('966')) local = `0${d.slice(3)}`;
  else if (d.length === 9 && d.startsWith('5')) local = `0${d}`;
  const out = new Set([d, local]);
  if (local.startsWith('05') && local.length === 10) {
    out.add(local.slice(1));
    out.add(`966${local.slice(1)}`);
    out.add(`+966${local.slice(1)}`);
  }
  return [...out];
};
const looksLikePhone = (v) => {
  const d = digits(v);
  return /^(05\d{8}|5\d{8}|9665\d{8}|009665\d{8})$/.test(d);
};

// The calendar year in Riyadh and its bounds (UTC instants).
const riyadhYear = (at = new Date()) => new Date(at.getTime() + 3 * 3600e3).getUTCFullYear();
const yearBounds = (year) => ({
  from: new Date(Date.UTC(year, 0, 1) - 3 * 3600e3),
  to: new Date(Date.UTC(year + 1, 0, 1) - 3 * 3600e3)
});

// A column compared as digits only.
const digitsOf = (column) => fn('regexp_replace', col(column), '\\D', '', 'g');

const personWhere = ({ nationalId, phoneNumber }) => {
  const or = [];
  const nid = digits(nationalId);
  if (nid) or.push(sqlWhere(digitsOf('nationalId'), nid));
  const phones = phoneVariants(phoneNumber).map(digits).filter(Boolean);
  if (phones.length) or.push(sqlWhere(digitsOf('phoneNumber'), { [Op.in]: [...new Set(phones)] }));
  return or.length ? { [Op.or]: or } : null;
};

const PERSON_FIELDS = ['firstName', 'lastName', 'sex', 'nationality', 'nationalId', 'phoneNumber', 'email', 'age', 'city'];
const REQUIRED = ['firstName', 'nationalId', 'phoneNumber', 'email'];
const has = (v) => String(v == null ? '' : v).trim() !== '';

// The person behind a national ID or phone: his latest request first (its
// data is the most recent he gave), else a registered user. null if none.
const resolvePerson = async (identifier) => {
  const d = digits(identifier);
  if (d.length < 6) return null;
  const w = personWhere(looksLikePhone(d) ? { phoneNumber: d, nationalId: d } : { nationalId: d, phoneNumber: d });
  const req = await ProjectSupportRequest.findOne({ where: w, attributes: PERSON_FIELDS, order: [['createdAt', 'DESC']] });
  if (req) {
    const p = Object.fromEntries(PERSON_FIELDS.map(k => [k, req[k] ?? null]));
    return { ...p, source: 'request' };
  }
  const user = await User.findOne({ where: w, attributes: ['userId', 'firstName', 'lastName', 'name', 'sex', 'nationality', 'nationalId', 'phoneNumber', 'email'] });
  if (!user) return null;
  const [first, ...rest] = String(user.name || '').trim().split(/\s+/);
  return {
    firstName: user.firstName || first || null,
    lastName: user.lastName || (rest.length ? rest.join(' ') : null),
    sex: user.sex || null,
    nationality: user.nationality || null,
    nationalId: user.nationalId || null,
    phoneNumber: user.phoneNumber || null,
    email: user.email || null,
    age: null,
    city: null,
    source: 'user'
  };
};
const missingOf = (p) => REQUIRED.filter(k => !has(p?.[k]));

const STATUS_AR = { draft: 'قيد المراجعة', pending: 'قيد المراجعة', review: 'قيد المراجعة', approved: 'مقبول', rejected: 'مرفوض' };
const fmtNo = (n) => (n == null ? '—' : `PSR-${String(n).padStart(3, '0')}`);

// This year's requests of the person (a rejected one does not count) and
// his allowance.
const quotaFor = async ({ nationalId, phoneNumber }, year = riyadhYear()) => {
  const w = personWhere({ nationalId, phoneNumber });
  const { from, to } = yearBounds(year);
  const rows = w ? await ProjectSupportRequest.findAll({
    where: { [Op.and]: [w, { createdAt: { [Op.gte]: from, [Op.lt]: to } }] },
    attributes: ['requestId', 'requestNumber', 'approvalStatus', 'projectTitle', 'createdAt'],
    order: [['createdAt', 'ASC']]
  }) : [];
  const counted = rows.filter(r => r.approvalStatus !== 'rejected');
  const nid = digits(nationalId);
  const row = nid ? await ProjectSupportQuota.findOne({ where: { nationalId: nid, year } }) : null;
  const allowed = row ? row.allowed : DEFAULT_ALLOWED;
  return {
    year,
    allowed,
    custom: !!row,
    note: row?.note || null,
    setByName: row?.setByName || null,
    used: counted.length,
    left: Math.max(allowed - counted.length, 0),
    nextOpen: `${year + 1}-01-01`,
    requests: rows.map(r => ({
      requestId: r.requestId,
      no: fmtNo(r.requestNumber),
      status: r.approvalStatus,
      statusAr: STATUS_AR[r.approvalStatus] || r.approvalStatus,
      counted: r.approvalStatus !== 'rejected',
      title: r.projectTitle || null,
      at: r.createdAt
    }))
  };
};

// The refusal when the allowance is used up.
const refusal = (q) => {
  const last = [...q.requests].reverse().find(r => r.counted);
  const list = q.requests.filter(r => r.counted).map(r => `${r.no}${r.status === 'approved' ? ' (مقبول)' : ' (قيد المراجعة)'}`).join('، ');
  return {
    code: 'PSR_ONE_PER_YEAR',
    message: 'The yearly allowance of project support requests is used',
    messageAr: `سجّلت ${q.allowed === 1 ? 'طلب دعم مشروع' : `${q.allowed} طلبات دعم مشاريع`} هذه السنة (${list}) — سياسة الدعم: ${q.allowed === 1 ? 'مشروع واحد' : `${q.allowed} مشاريع`} لكل شخص في السنة. يتاح لك طلب جديد تلقائيًا مع بداية سنة ${q.year + 1} (1 يناير)، أو بإذن من إدارة فاب لاب الأحساء.`,
    requestNumber: last?.no || null,
    allowed: q.allowed,
    used: q.used,
    allowedFrom: q.nextOpen
  };
};

// Only the manager: how many requests the person may send in `year`.
const setAllowed = async ({ nationalId, year, allowed, note, personName, phoneNumber, setByName }) => {
  const nid = digits(nationalId);
  const n = Math.round(Number(allowed));
  if (!nid || !Number.isFinite(n) || n < 0 || n > MAX_ALLOWED) return null;
  const y = Number(year) || riyadhYear();
  const prev = await ProjectSupportQuota.findOne({ where: { nationalId: nid, year: y } });
  const values = { allowed: n, note: has(note) ? String(note).trim().slice(0, 500) : null, personName: personName || prev?.personName || null, phoneNumber: phoneNumber || prev?.phoneNumber || null, setByName: setByName || null };
  if (prev) await prev.update(values);
  else await ProjectSupportQuota.create({ nationalId: nid, year: y, ...values });
  return ProjectSupportQuota.findOne({ where: { nationalId: nid, year: y } });
};

// A phone shown to the public: 05••••••12.
const phoneHint = (phone) => {
  const p = digits(phone);
  return p.length > 4 ? `${p.slice(0, 2)}${'•'.repeat(Math.max(p.length - 4, 3))}${p.slice(-2)}` : '';
};

module.exports = {
  DEFAULT_ALLOWED, MAX_ALLOWED, digits, phoneVariants, looksLikePhone, riyadhYear, yearBounds,
  resolvePerson, missingOf, quotaFor, refusal, setAllowed, phoneHint, PERSON_FIELDS, REQUIRED
};

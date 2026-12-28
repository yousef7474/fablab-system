// Marketing names (المسمى التسويقي) of training kits. Before a kit is sent
// for approval its marketing name is compared with those of the kits
// already sent — at the project manager or the manager, approved, or
// returned for edits (drafts never sent are not counted). The same or a
// similar name stops the kit (trainingKitController.checkSubmit); the
// employee sees the check as they type, the reviewers see it on the kit,
// and the AI's name suggestions are filtered by it.
//
// Comparison, after Arabic normalisation (objectiveCheck.normalizeArabic):
// the article, «و/ب/ل» joined to it, filler words (ورشة، برنامج، دورة…)
// and stop words are dropped; words match when equal, plural forms of one
// another (روبوت / روبوتات) or one letter apart (صانع / صناع).
//   same    — the same words                                  → stops
//   similar — score ≥ 0.6 (most words shared, or one name
//             inside the other, or nearly the same letters)    → stops
//   close   — score ≥ 0.4                                     → shown only
const { Op, literal } = require('sequelize');
const { normalizeArabic } = require('./objectiveCheck');

const STOP = new Set(['في', 'من', 'مع', 'و', 'علي', 'الي', 'عن', 'لل', 'ل', 'ب', 'ال', 'يا', 'او', 'ثم', 'كل', 'the', 'of', 'and', 'for', 'with', 'a', 'an', 'to', 'in', 'on']);
const FILLER = new Set(['ورشه', 'ورش', 'برنامج', 'برامج', 'دوره', 'دورات', 'مسار', 'حقيبه', 'تدريبيه', 'تدريبي', 'نشاط', 'فعاليه']);

const words = (s) => normalizeArabic(s).toLowerCase()
  .split(/[^\u0621-\u064Aa-z0-9]+/)
  .filter(Boolean)
  .map(t => t.replace(/^(وال|بال|كال|فال|لل|ال)(?=...)/, ''))
  .map(t => (/^[a-z]/.test(t) ? t.replace(/(?<=...)s$/, '') : t))
  .filter(t => !STOP.has(t) && !FILLER.has(t));

const stem = (t) => t.replace(/(?<=...)(ات|ون|ين)$/, '');

// Optimal string alignment distance (a swap of two letters counts once).
const osa = (a, b) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
};

const sameWord = (x, y) => {
  const a = stem(x); const b = stem(y);
  if (a === b) return true;
  const L = Math.min(a.length, b.length);
  if (L >= 4 && osa(a, b) <= 1) return true;
  return L >= 4 && Math.abs(a.length - b.length) <= 2 && (a.startsWith(b) || b.startsWith(a));
};

const trigrams = (s) => { const out = new Set(); for (let i = 0; i + 3 <= s.length; i++) out.add(s.slice(i, i + 3)); return out; };
const dice = (a, b) => {
  const A = trigrams(a); const B = trigrams(b);
  if (!A.size || !B.size) return 0;
  let n = 0; A.forEach(x => { if (B.has(x)) n += 1; });
  return (2 * n) / (A.size + B.size);
};

const levelOf = (score) => (score >= 0.95 ? 'same' : score >= 0.6 ? 'similar' : score >= 0.4 ? 'close' : null);

/** { score 0–1, level: 'same' | 'similar' | 'close' | null } */
const compareNames = (a, b) => {
  const A = words(a); const B = words(b);
  if (!A.length || !B.length) return { score: 0, level: null };
  if (A.join(' ') === B.join(' ')) return { score: 1, level: 'same' };
  const used = new Set();
  let matched = 0;
  A.forEach(x => {
    const j = B.findIndex((y, k) => !used.has(k) && sameWord(x, y));
    if (j >= 0) { used.add(j); matched += 1; }
  });
  // All words shared but not the same name (another order, a plural, a
  // letter apart) is similar, not the same.
  let score = Math.min(0.9, matched / (A.length + B.length - matched));
  const short = A.length <= B.length ? A : B;
  if (matched === A.length && matched === B.length) score = 0.9;
  else if (matched === short.length && (short.length >= 2 || short[0].length >= 5)) score = Math.max(score, 0.7);
  score = Math.max(score, dice(A.join(''), B.join('')) * 0.9);
  score = Math.round(score * 100) / 100;
  return { score, level: levelOf(score) };
};

const BLOCKING = ['same', 'similar'];
const LEVEL_AR = { same: 'مطابق', similar: 'مشابه', close: 'قريب' };
const STATUS_AR = { pm_review: 'قيد المراجعة', manager_review: 'لدى المدير', approved: 'معتمدة', returned: 'معادة للتعديل', draft: 'مسودة' };
const { fmtKitNo } = require('./kitNo'); // TK-002 / TK-002.3 (a level)

/** The marketing names of the sent kits (all but exceptKitId — an id, or the
 *  ids of one kit's levels, which share their kit's name). */
const takenNames = async (exceptKitId) => {
  const { TrainingKit } = require('../models');
  const except = (Array.isArray(exceptKitId) ? exceptKitId : [exceptKitId]).filter(Boolean);
  const rows = await TrainingKit.findAll({
    where: {
      ...(except.length ? { kitId: { [Op.notIn]: except } } : {}),
      [Op.or]: [{ status: { [Op.in]: ['pm_review', 'manager_review', 'approved', 'returned'] } }, { approvedVersion: { [Op.ne]: null } }]
    },
    attributes: ['kitId', 'kitNumber', 'levelNo', 'groupNumber', 'title', 'status', [literal('"data"#>>\'{card,marketingName}\''), 'mname']]
  });
  return rows
    .map(r => ({ kitId: r.kitId, kitNo: fmtKitNo(r), title: r.title || '', status: r.status, statusAr: STATUS_AR[r.status] || '', name: String(r.get('mname') || '').trim() }))
    .filter(r => r.name);
};

/** The taken names like `name`, closest first. */
const similarTo = (name, taken) => taken
  .map(t => ({ ...t, ...compareNames(name, t.name) }))
  .filter(t => t.level)
  .sort((a, b) => b.score - a.score)
  .map(t => ({ ...t, levelAr: LEVEL_AR[t.level], pct: Math.round(t.score * 100) }));

/** { name, matches, blocking } for one kit's marketing name. */
const checkName = async (name, kitId) => {
  const clean = String(name || '').replace(/\s+/g, ' ').trim();
  if (!clean) return { name: '', matches: [], blocking: false };
  const matches = similarTo(clean, await takenNames(kitId)).slice(0, 6);
  return { name: clean, matches, blocking: matches.some(m => BLOCKING.includes(m.level)) };
};

// The message that stops a kit (and the reviewers' heading).
const blockMessage = (r) => {
  const m = r.matches.find(x => BLOCKING.includes(x.level));
  if (!m) return '';
  return `المسمى التسويقي «${r.name}» ${m.levelAr} للمسمى «${m.name}» (الحقيبة ${m.kitNo}${m.title ? ` · ${m.title}` : ''}) — اختر مسمى مختلفًا قبل إرسال الحقيبة`;
};

module.exports = { compareNames, similarTo, takenNames, checkName, blockMessage, BLOCKING, words };

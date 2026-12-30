// Teaching aids (الوسائل التعليمية وأساليب التقديم) of a training kit:
// what the section head uses to present it, chosen from a catalogue
// grouped by learning approach. Each aid records how and when it is used
// and the detailed objectives it serves. A kit needs at least MIN_AIDS of
// them before it is sent.
//
// After a workshop made from the kit, مسؤول إدارة المشاريع and the manager
// check each aid (used ✓ / not used ✗) in the workshop's evaluation
// (utils/workshopObjectives.js). The aids are pinned when the workshop is
// created, like its objectives.
//
// The SAME CATALOGUE and rules are in
//   client/src/components/TrainingKits/teachingAids.js
// Keep both files identical apart from the export line at the end.

const AID_CATS = [
  { v: 'visual', l: 'وسائل العرض البصرية والسمعية', kinds: ['عرض تقديمي', 'فيديو تعليمي', 'صور ورسوم توضيحية ومخططات', 'السبورة والشرح المرئي'] },
  { v: 'hands', l: 'الوسائل المحسوسة والعروض العملية', kinds: ['عرض عملي مباشر أمام المتدربين', 'نماذج ومجسمات', 'قطع وعينات حقيقية', 'التطبيق العملي على الأجهزة والأدوات'] },
  { v: 'active', l: 'استراتيجيات التعلم النشط', kinds: ['التعلم القائم على المشروع', 'التعلم التعاوني (العمل في مجموعات)', 'التعلم بالاكتشاف والتجريب', 'العصف الذهني والحوار', 'حل المشكلات ودراسة الحالة', 'تعلم الأقران'] },
  { v: 'digital', l: 'الوسائل الرقمية والتفاعلية', kinds: ['برامج المحاكاة والتصميم', 'اختبارات وأنشطة تفاعلية (Kahoot / Quizizz)', 'منصة أو مجلد مشترك للملفات', 'الواقع المعزز أو الافتراضي'] },
  { v: 'assess', l: 'أدوات التطبيق والتقويم', kinds: ['أوراق عمل وبطاقات مهام', 'قوائم تحقق ومعايير أداء (روبرك)', 'دليل الطالب المطبوع', 'الاختبار القبلي والبعدي'] },
  { v: 'other', l: 'وسائل أخرى', kinds: ['وسيلة أخرى'] }
];
const OTHER_KIND = 'وسيلة أخرى';
const MIN_AIDS = 2;
const CAT_OF = new Map(AID_CATS.flatMap(c => c.kinds.map(k => [k, c.v])));
const CAT_AR = Object.fromEntries(AID_CATS.map(c => [c.v, c.l]));
const catOf = (kind) => CAT_OF.get(String(kind || '')) || 'other';

const clean = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const filled = (v) => clean(v).length > 0;
// The aid's own name, else its kind.
const aidTitle = (a) => (filled(a?.name) ? clean(a.name) : clean(a?.kind));
// Ready to be sent with the kit: a kind and how it is used (a name too
// for «وسيلة أخرى»).
const aidReady = (a) => !!a && filled(a.kind) && filled(a.use) && (a.kind !== OTHER_KIND || filled(a.name));
const listOf = (data) => (Array.isArray(data?.aids) ? data.aids.filter(Boolean) : []);

// Why the kit can't be sent yet — [] when its aids are enough.
const aidsBlocking = (data) => {
  const aids = listOf(data);
  const ready = aids.filter(aidReady).length;
  if (ready >= MIN_AIDS) return [];
  return [aids.length > ready
    ? 'أكمل الوسائل التعليمية: لكل وسيلة نوعها وكيف ومتى تُستخدم (واسمها إن كانت «وسيلة أخرى»)'
    : 'حدد وسيلتين تعليميتين على الأقل في «الوسائل التعليمية وأساليب التقديم» — ما الذي ستستخدمه في تقديم الحقيبة؟'];
};

// The kit's aids as evaluation items:
//   { id, code: 'و1', kind, cat, catAr, name, title, use, objectives: ['ه1', …] }
// `objCodes` maps an objective id to its code (ه1…) — the codes of the
// kit's detailed objectives in order.
const aidItems = (data, objCodes) => {
  const codes = objCodes || new Map((Array.isArray(data?.card?.objectives) ? data.card.objectives : [])
    .filter(Boolean).map((o, i) => [String(o.id), `ه${i + 1}`]));
  return listOf(data).filter(aidReady).map((a, i) => {
    const cat = catOf(a.kind);
    return {
      id: String(a.id || `a${i + 1}`), code: `و${i + 1}`, kind: clean(a.kind), cat, catAr: CAT_AR[cat],
      name: clean(a.name), title: aidTitle(a), use: clean(a.use),
      objectives: (Array.isArray(a.objectives) ? a.objectives : []).map(id => codes.get(String(id))).filter(Boolean)
    };
  });
};

module.exports = { AID_CATS, OTHER_KIND, MIN_AIDS, CAT_AR, catOf, aidTitle, aidReady, aidsBlocking, aidItems };

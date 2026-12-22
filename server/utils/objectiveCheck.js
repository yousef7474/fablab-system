// Training-kit objectives (أهداف الحقيبة): one or more general objectives
// (هدف عام), each detailed into measurable objectives (أهداف تفصيلية) —
// one observable behaviour per objective. This module checks the wording
// of each detailed objective and explains what is wrong:
//   • more than one objective in one line («ويبرمج», «ثم», «وأن», …)
//   • written from the trainer's side («تعريف الطلاب بـ…»)
//   • a verb that can't be observed or measured («يفهم», «يتعرف», …)
//   • too general a topic («السلامة», «التعليم», «العمل الجماعي», …)
//   • a manufacturing step or just making the product («أن يقص المتدرب
//     القطع بالليزر», «أن يصنع حاملًا للجوال») — a step of the work, not
//     something learnt; with a decision in it (settings, choosing,
//     calculating) it is a skill and passes
//   • no behaviour verb at all, too short, duplicated
// and hints (not blocking) when there is no performance criterion.
// A kit with any problem can't be sent for approval.
//
// The SAME CODE runs in the kit editor:
//   client/src/components/TrainingKits/objectiveCheck.js
// Keep both files identical apart from the export line at the end.

// ── Arabic normalisation ──
const DIAC = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const norm = (s) => String(s == null ? '' : s)
  .replace(DIAC, '')
  .replace(/\u0640/g, '')
  .replace(/[أإآٱ]/g, 'ا')
  .replace(/ى/g, 'ي')
  .replace(/ة/g, 'ه')
  .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
  .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06F0));
const tokensOf = (s) => norm(s).split(/[^\u0621-\u064A0-9a-zA-Z%]+/).filter(Boolean);
const set = (s) => new Set(s.split(/\s+/).filter(Boolean).map(norm));

// Verbs that name a state of mind, not a behaviour one can see.
const VAGUE = set('يفهم يعرف يتعرف يدرك يستوعب يتعلم يكتسب ينمي يعزز يلم يتقن يعي يستشعر يتذوق يحب يهتم يستمتع يتعود يعتاد يطلع يتامل يثمن يشعر يقتنع يتحمس يستكشف');
// …and their nouns after «قادرًا على / يتمكن من».
const VAGUE_N = set('فهم معرفه ادراك استيعاب تعلم اكتساب المام الالمام وعي الوعي التعرف تعرف اتقان تنميه تعزيز');
// An objective written as what the trainer does.
const TEACHER = set('تعريف تعليم تزويد اكساب تنميه تعزيز تطوير رفع زياده نشر غرس تمكين تدريب تاهيل توعيه تحفيز تشجيع اطلاع صقل مساعده تعويد تهيئه');
// Learner actions that may lead an objective written as a noun phrase
// («تصميم دائرة…») — and, after «و», mark a second objective.
const ACTIONS = set('تصميم برمجه تركيب تجميع طباعه قص اختبار تحليل حساب قياس رسم بناء تشغيل توصيل تنفيذ عرض شرح مقارنه تقييم انشاء معايره لحام تصنيع تحديد استخدام تجربه صيانه تصحيح كتابه ذكر تسميه تصنيف ترتيب حل استنتاج تفسير توضيح وصف تمييز اختيار ضبط اعداد تجهيز نمذجه محاكاه تفكيك تعديل تحويل توليد تلخيص تصوير تقديم');
// Topics too general to be a detailed objective on their own.
const GENERIC = [
  'سلامه', 'تعليم', 'تعلم', 'ابداع', 'ابتكار', 'تعاون', 'تواصل', 'وعي', 'ثقه بالنفس', 'عمل جماعي', 'روح فريق', 'روح الفريق',
  'تفكير', 'قياده', 'مسؤوليه', 'انضباط', 'اخلاق', 'قيم', 'مواطنه', 'شغف', 'متعه', 'ترفيه', 'ثقافه', 'جوده', 'تميز', 'نجاح', 'انتماء', 'احترام'
].map(p => p.split(' ').map(norm));
// Not verbs although they start with «ي» / «وي».
const NOT_VERB = set('يوم يومين يومي يوميا يوميه يد يدي يدوي يدويا يدويه يمين يسار ياباني يابانيه يونيو يوليو يناير ينابيع يوتيوب يونتي يو');
const NOT_VERB_W = set('ويب ويندوز ويكي ويفي ويدجت ويلز وين ويبينار ويبسايت ويست ويسترن وي');
const HELPERS = set('يكون يصبح يقوم يتمكن يستطيع يتمكنوا يكونوا');
const STOP = set('ان المتدرب المتدربه المتدربين المتدربون الطالب الطالبه الطلاب الطلبه المشارك المشاركه المشاركين المشاركون المتعلم المتعلمه المتعلمين الطفل الاطفال الفرد قادرا قادره قادر قادرين علي من في الي عن مع ب ل و او هذا هذه ذلك التي الذي بشكل');
// Manufacturing steps («يقص، يطبع، يلصق…») and making a product («يصنع،
// ينتج») — as the main verb, or the noun an objective starts with.
const STEP_V = set('يقص يقطع يطبع يلصق يجمع يركب يثبت يصنفر يدهن يلون يحفر يثني يفك يغلف يلحم يخيط يطوي يصب');
const PRODUCT_V = set('يصنع ينتج');
const STEP_N = set('قص قطع طباعه لصق تجميع تركيب تثبيت صنفره دهان تلوين حفر ثني فك تغليف لحام خياطه طي صب');
const PRODUCT_N = set('تصنيع صناعه انتاج');
// A decision inside the step makes it a skill («…بعد ضبط الإعدادات
// المناسبة لسماكة الخامة»).
const SKILL = set('ضبط اختيار تحديد حساب معايره اعدادات مقارنه');
// The same verbs outside the workshop floor: printing on a screen,
// collecting data, proving, decoding, composing a statement.
const NOT_STEP = {
  يطبع: set('شاشه رساله نص نصا قيمه print serial طرفيه console مخرجات سطر'),
  طباعه: set('شاشه رساله نص نصا قيمه print serial طرفيه console مخرجات سطر'),
  يجمع: set('بيانات معلومات قراءات عينات اراء ملاحظات ارقام اعداد بين'),
  تجميع: set('بيانات معلومات قراءات عينات اراء ملاحظات'),
  يثبت: set('ان صحه'),
  يفك: set('شفره تشفير رموز رمز'),
  يركب: set('جمله جمل معادله عباره كود برنامج خوارزميه امر اوامر')
};
const CRITERIA = set('بدقه خلال دون بدون بنسبه وفق حسب بحيث بنجاح مستخدما مستخدمه باستخدام صحيحه صحيح صحيحا كامل كامله كاملا جميع كل لا يقل تقل اقل اكثر دقيقه دقائق ساعه ساعات مرات مره الاقل خطوات واحد اثنين اثنتين ثلاث ثلاثه اربع اربعه خمس خمسه ست سته سبع سبعه ثمان ثمانيه تسع تسعه عشر عشره بمفرده بنفسه مستقل مستقلا');

const PRON = ['', 'ه', 'ها', 'هم', 'هما', 'ون', 'وا'];
const withSuffix = (t, base) => t.startsWith(base) && PRON.includes(t.slice(base.length));
const isVague = (t) => {
  for (const v of VAGUE) {
    if (withSuffix(t, v) || withSuffix(t, `ت${v.slice(1)}`)) return true;
  }
  return false;
};
const verbish = (t) => t.length >= 3 && t[0] === 'ي' && !NOT_VERB.has(t);
// «وبرمجتها», «وطباعته» — a second action on the same object, joined by
// «و» (a bare noun pair like «تصميم وتصنيع القطعة» is one topic).
const actionAfterWa = (t) => {
  if (t[0] !== 'و' || t.length < 4) return false;
  const r = t.slice(1);
  for (const m of ACTIONS) {
    const stem = m.endsWith('ه') ? `${m.slice(0, -1)}ت` : m;
    if (['ها', 'ه', 'هم', 'هما'].some(s => r === stem + s)) return true;
  }
  return false;
};
// «لتشغيل…», «بتصميم…» — an action noun after «لـ / بـ» states a purpose
// or a means; the nouns joined to it by «و» belong to the same objective.
const prepAction = (t) => ['ل', 'ب', 'لل', 'بال'].some(p => t.startsWith(p) && ACTIONS.has(t.slice(p.length)));
const genericHit = (toks) => {
  const forms = (w) => [w, `ال${w}`, `و${w}`, `ب${w}`, `ل${w}`, `وال${w}`, `بال${w}`, `لل${w}`, `ولل${w}`, `فال${w}`];
  for (let i = 0; i < toks.length; i++) {
    for (const g of GENERIC) {
      if (!forms(g[0]).includes(toks[i])) continue;
      let ok = true;
      for (let k = 1; k < g.length; k++) {
        const t = toks[i + k];
        if (!t || !(t === g[k] || t === `ال${g[k]}` || t === g[k].replace(/^ال/, ''))) { ok = false; break; }
      }
      if (ok) return g.join(' ');
    }
  }
  return null;
};
// Raw word shown back to the person (first original word whose
// normalised form is t).
const shown = (text, t) => {
  const raw = String(text || '').split(/\s+/).find(w => norm(w).replace(/[^\u0621-\u064A0-9a-zA-Z%]+/g, '') === t);
  return raw ? raw.replace(/[،,؛;.:!؟?()«»"']/g, '') : t;
};

const MSG = {
  lines: 'في الخانة أكثر من سطر — اكتب كل هدف تفصيلي في خانة مستقلة',
  compound: (w) => `يحتوي على أكثر من هدف${w ? ` («${w}»)` : ''} — قسّمه إلى أهداف منفصلة: هدف واحد = فعل واحد قابل للقياس`,
  teacher: (w) => `مصاغ من جهة المدرب («${w}») — اكتبه بسلوك المتدرب: أن + فعل قابل للقياس، مثال: أن يصمم المتدرب…`,
  vague: (w) => `الفعل «${w}» لا يمكن ملاحظته أو قياسه — استبدله بفعل سلوكي مثل: يذكر، يحدد، يصمم، يبرمج، يحسب، يقارن، يختار، يضبط`,
  step: (w) => `يصف خطوة تصنيع («${w}») لا هدفًا تعليميًا — خطوات العمل لا تُقبل أهدافًا. اكتب ما يتعلمه المتدرب من الخطوة ويمكن قياسه، مثل: أن يضبط إعدادات القص حسب نوع الخامة وسماكتها، أو أن يختار…، أو أن يصمم…`,
  product: (w) => `يصف تصنيع منتج فقط («${w}») — المنتج مخرج وليس هدفًا. اكتب المهارة التي يكتسبها المتدرب وهو يصنعه ويمكن قياسها، مثل: أن يصمم القطعة بقياسات صحيحة، أو أن يبرمج…، أو أن يحدد…`,
  generic: (w) => `هدف عام جدًا («${w}») — حدد ماذا سيفعل المتدرب بالضبط، وفي أي موقف، وكيف يُقاس`,
  noverb: 'لا يحتوي على فعل سلوكي — اكتبه بصيغة: أن + فعل مضارع قابل للقياس + المحتوى + معيار الأداء',
  short: 'قصير جدًا — وضّح الفعل والمحتوى ومعيار الأداء',
  criterion: 'يُستحسن إضافة معيار أداء يوضح متى يتحقق الهدف — مثال: خلال 10 دقائق، بدقة 90%، دون مساعدة، وفق المخطط'
};

// One detailed objective → { problems: [{ code, msg }], hints: [{ code, msg }] }
const checkObjective = (text) => {
  const problems = [];
  const hints = [];
  const add = (code, msg) => { if (!problems.some(p => p.code === code)) problems.push({ code, msg }); };
  const raw = String(text || '').trim();
  if (!raw) return { problems, hints };
  if (raw.split(/\n+/).filter(l => l.trim()).length > 1) add('lines', MSG.lines);
  if ((raw.match(/(^|\s)[(]?[0-9٠-٩]+\s*[).\-–]\s*\S/g) || []).length >= 2 || (raw.match(/[•▪●◦]/g) || []).length >= 2) add('compound', MSG.compound(''));

  const toks = tokensOf(raw);
  // Main verb: the first verb-looking word (after «أن»), skipping helpers
  // («يكون قادرًا على…», «يتمكن من…»).
  let first = -1;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if ((verbish(t) || (i > 0 && toks[i - 1] === 'ان' && t[0] === 'ت' && t.length >= 3)) && !HELPERS.has(t)) { first = i; break; }
    if (HELPERS.has(t)) { first = -2; }
  }
  const hasHelper = toks.some(t => HELPERS.has(t));
  const lead = toks[0] === 'ان' ? toks[1] : toks[0];
  const leadBare = lead ? lead.replace(/^ال/, '') : '';

  // More than one objective in the line: a second «أن / وأن» + verb
  // («أن» + noun is "that": «يوضح أن المقاومة…»).
  const anVerb = (i) => { const n = toks[i + 1] || ''; return verbish(n) || (n[0] === 'ت' && n.length >= 3 && !ACTIONS.has(n)); };
  const ans = toks.map((t, i) => ((t === 'ان' || t === 'وان') && anVerb(i) ? t : null)).filter(Boolean);
  if (ans.length >= 2 || ans.includes('وان')) add('compound', MSG.compound(ans.includes('وان') ? 'وأن' : 'أن … أن'));
  const between = toks.includes('بين');
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    const next = toks[i + 1] || '';
    if (['ثم', 'وثم', 'بالاضافه', 'وكذلك', 'كذلك', 'وايضا', 'علاوه', 'فضلا'].includes(t)) { add('compound', MSG.compound(shown(raw, t))); break; }
    if (t === 'اضافه' && next === 'الي') { add('compound', MSG.compound('إضافة إلى')); break; }
    if (t === 'كما' && verbish(next)) { add('compound', MSG.compound(`كما ${shown(raw, next)}`)); break; }
    if (i > Math.max(first, 0) && t[0] === 'و' && verbish(t.slice(1)) && !NOT_VERB_W.has(t) && !HELPERS.has(t.slice(1))) { add('compound', MSG.compound(shown(raw, t))); break; }
    if (!between && i > 0 && actionAfterWa(t) && (first >= 0 || hasHelper || ACTIONS.has(leadBare)) && !toks.slice(0, i).some(prepAction)) { add('compound', MSG.compound(shown(raw, t))); break; }
  }
  // «…، يبرمجها» / «…؛ أن يختبر…» — a separator, then another verb.
  for (const m of norm(raw).matchAll(/[،,؛;]\s*([^\s،,؛;.:()]+)/g)) {
    const w = m[1];
    if (w === 'ان' || (verbish(w) && !HELPERS.has(w))) { add('compound', MSG.compound(`، ${w === 'ان' ? 'أن' : shown(raw, w)}`)); break; }
  }

  // Trainer-centred («تعريف المتدربين بـ…»).
  if (TEACHER.has(leadBare) && toks.filter(t => t !== 'ان').length >= 2) add('teacher', MSG.teacher(shown(raw, lead)));

  // Vague verbs («يفهم», «يتعرف») and nouns after helpers («قادرًا على فهم»).
  // «يعرّف» with a shadda means "define" — measurable.
  const keepShadda = String(text || '').replace(/[\u064B-\u0650\u0652\u0670]/g, '');
  for (let i = 0; i < toks.length; i++) {
    let t = toks[i];
    if (t[0] === 'و' && t.length > 3) t = t.slice(1);
    if (isVague(t)) {
      if (t.startsWith('يعرف') && /يعرّف|تعرّف/.test(keepShadda) && !t.startsWith('يتعرف')) continue;
      add('vague', MSG.vague(shown(raw, toks[i])));
      break;
    }
    if ((toks[i - 1] === 'علي' || toks[i - 1] === 'من') && VAGUE_N.has(toks[i])) { add('vague', MSG.vague(shown(raw, toks[i]))); break; }
  }

  // A manufacturing step / making the product, unless a decision is part
  // of it (SKILL) or the verb means something else here (NOT_STEP).
  if (!problems.some(p => p.code === 'teacher')) {
    const baseOf = (t, list) => [...list].find(v => withSuffix(t, v));
    const after = (i) => toks.slice(i + 1).flatMap(t => [t, t.replace(/^(وال|بال|لل|ال|و|ب|ل)(?=..)/, '')]);
    const skilled = toks.some(t => SKILL.has(t) || SKILL.has(t.replace(/^(وال|بال|لل|ال|و|ب|ل)(?=...)/, '')));
    const noun = (i) => { const b = (toks[i] || '').replace(/^ال/, ''); return STEP_N.has(b) || PRODUCT_N.has(b) ? b : null; };
    let hit = null;
    if (first >= 0) {
      const v = baseOf(toks[first], STEP_V) || baseOf(toks[first], PRODUCT_V);
      if (v) hit = { i: first, base: v, product: PRODUCT_V.has(v) };
    } else if (noun(toks[0] === 'ان' ? 1 : 0) && !hasHelper) {
      const i = toks[0] === 'ان' ? 1 : 0;
      hit = { i, base: noun(i), product: PRODUCT_N.has(noun(i)) };
    } else if (hasHelper) {
      // «يتمكن من قص…», «قادرًا على تجميع…»
      const i = toks.findIndex((t, k) => k > 0 && ['من', 'علي'].includes(toks[k - 1]) && noun(k));
      if (i > 0) hit = { i, base: noun(i), product: PRODUCT_N.has(noun(i)) };
    }
    const other = hit && NOT_STEP[hit.base];
    const elsewhere = other && after(hit.i).some(t => other.has(t));
    if (hit && !elsewhere && !skilled) {
      const w = shown(raw, toks[hit.i]);
      add('making', hit.product ? MSG.product(w) : MSG.step(w));
    }
  }

  // What's left once the person, «أن», helpers and the verb are removed.
  const content = toks.filter((t, i) => i !== first && !STOP.has(t) && !HELPERS.has(t));
  const hasVerb = first >= 0 || hasHelper || ACTIONS.has(leadBare) || TEACHER.has(leadBare);
  const g = genericHit(toks);
  if (g && (content.length <= 3 || !hasVerb) && !problems.some(p => p.code === 'teacher')) add('generic', MSG.generic(g));
  if (!hasVerb && !problems.some(p => p.code === 'generic' || p.code === 'teacher')) add('noverb', MSG.noverb);
  if (toks.filter(t => t !== 'ان').length < 3 && !problems.some(p => p.code === 'generic')) add('short', MSG.short);

  if (!problems.length && !/[0-9%]/.test(norm(raw)) && !toks.some(t => CRITERIA.has(t) || CRITERIA.has(t.replace(/^(وال|بال|ال|و|ب)/, '')))) hints.push({ code: 'criterion', msg: MSG.criterion });
  return { problems, hints };
};

// The kit card's objectives, grouped: every detailed objective belongs to
// a general one (older kits: all under one general objective with no text
// yet). Returns { goals, objectives } — objectives keep their order and ids.
const kitGoals = (card) => {
  const c = card && typeof card === 'object' ? card : {};
  const goals = (Array.isArray(c.goals) ? c.goals : []).filter(g => g && g.id);
  const list = goals.length ? goals : [{ id: 'g1', text: '' }];
  const ids = new Set(list.map(g => g.id));
  const objectives = (Array.isArray(c.objectives) ? c.objectives : []).filter(Boolean)
    .map(o => ({ ...o, goalId: ids.has(o.goalId) ? o.goalId : list[0].id }));
  return { goals: list, objectives };
};

// The kit's general objectives are the axes (المحاور) of its
// advertisement (the media form, and the design request opened from it):
// one axis per written general objective — its title the objective, kept
// in step; its description the author's (kept by the goal's id).
const goalAxes = (card, axes) => {
  const { goals } = kitGoals(card);
  const prev = new Map((Array.isArray(axes) ? axes : []).filter(a => a && a.id).map(a => [a.id, a]));
  return goals
    .filter(g => String(g.text || '').trim())
    .map(g => ({ id: g.id, title: String(g.text).replace(/\s+/g, ' ').trim(), desc: String(prev.get(g.id)?.desc || '') }));
};

// The whole card → { goals: [{ id, n, problems }], objectives: [{ id, code,
// goalId, problems, hints }], blocking: [{ kind, id, code, msg }] }.
// blocking is what stops the kit from being sent.
const checkKitObjectives = (card) => {
  const { goals, objectives } = kitGoals(card);
  const blocking = [];
  const seen = new Map();
  const objs = objectives.map((o, i) => {
    const code = `ه${i + 1}`;
    const text = String(o.text || '').trim();
    const r = checkObjective(text);
    const key = norm(text).replace(/\s+/g, ' ');
    if (text && seen.has(key)) r.problems.push({ code: 'duplicate', msg: `مكرر مع ${seen.get(key)}` });
    else if (text) seen.set(key, code);
    r.problems.forEach(p => blocking.push({ kind: 'objective', id: o.id, code, msg: `${code}: ${p.msg}` }));
    return { id: o.id, code, goalId: o.goalId, empty: !text, problems: r.problems, hints: r.hints };
  });
  const gs = goals.map((g, gi) => {
    const n = gi + 1;
    const problems = [];
    const text = String(g.text || '').trim();
    const mine = objs.filter(o => o.goalId === g.id && !o.empty);
    if (!text) problems.push({ code: 'goal_empty', msg: 'اكتب نص الهدف العام' });
    else if (tokensOf(text).length < 3) problems.push({ code: 'goal_short', msg: 'اكتب الهدف العام بجملة توضح الغاية منه' });
    if (mine.length < 2) problems.push({ code: 'goal_items', msg: `فصّل الهدف العام إلى هدفين تفصيليين على الأقل (${mine.length ? 'يوجد هدف واحد' : 'لا يوجد أي هدف'})` });
    problems.forEach(p => blocking.push({ kind: 'goal', id: g.id, code: `الهدف العام ${n}`, msg: `الهدف العام ${n}: ${p.msg}` }));
    return { id: g.id, n, problems };
  });
  return { goals: gs, objectives: objs, blocking };
};

module.exports = { checkObjective, checkKitObjectives, kitGoals, goalAxes, normalizeArabic: norm };

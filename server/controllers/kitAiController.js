// AI help inside the training kit editor (Google Gemini, GEMINI_API_KEY):
//   complete — fill the empty fields of one kit section or attachment form
//              from what the kit already holds and its type
//   chat     — answer the employee's questions about the kit
//   import   — read a kit written in Excel (sent as sheet text by the
//              browser) and map it onto the kit's fields
//   names    — three marketing names (المسمى التسويقي) from the kit's
//              name, description and goals, none the same as or similar to
//              a name already on the platform (utils/marketingNames.js)
// The browser sends the section JSON / kit context / template it already
// has (kitModel.js is the single definition of the fields); the AI returns
// JSON in the same shape and the browser merges it into EMPTY fields only,
// after the employee previews the changes.
//
// A call can take a minute, longer than the proxy timeout, so each call is
// a job: POST starts it and returns { jobId }, GET /ai/jobs/:jobId polls.
// One PM2 instance (ecosystem.config.js) → jobs live in memory.
const crypto = require('crypto');
const path = require('path');
const { TrainingKit } = require('../models');
const { generateWithFallback } = require('../utils/geminiModels');
const { takenNames, similarTo, compareNames, BLOCKING } = require('../utils/marketingNames');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const JOB_TTL_MS = 15 * 60 * 1000;
const HOURLY_LIMIT = 60;
const MAX_TEXT = 150000; // characters of Excel text sent to the model
const jobs = new Map(); // jobId → { employeeId, status, result, messageAr, at }
const calls = new Map(); // employeeId → [timestamps]

const bad = (res, status, message, messageAr) => res.status(status).json({ message, messageAr });

const sweep = () => {
  const now = Date.now();
  jobs.forEach((j, id) => { if (now - j.at > JOB_TTL_MS) jobs.delete(id); });
};

const allow = (employeeId) => {
  const now = Date.now();
  const list = (calls.get(employeeId) || []).filter(t => now - t < 3600000);
  if (list.length >= HOURLY_LIMIT) { calls.set(employeeId, list); return false; }
  list.push(now);
  calls.set(employeeId, list);
  return true;
};

const enabled = () => String(process.env.GEMINI_API_KEY || '').trim().length > 0;

// ─────────────── Gemini ───────────────

const ask = async (prompt, { json = true, maxTokens = 16384, label = 'kit-ai', deadlineMs = 240000, callTimeoutMs = 180000 } = {}) => {
  const { GoogleGenerativeAI } = require('@google/generative-ai');
  const client = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  const { result } = await generateWithFallback(client, {
    parts: [{ text: prompt }],
    generationConfig: { temperature: json ? 0.4 : 0.6, maxOutputTokens: maxTokens, ...(json ? { responseMimeType: 'application/json' } : {}) },
    thinkingConfig: { thinkingLevel: 'low' },
    deadlineMs,
    callTimeoutMs,
    label
  });
  const text = String(result?.response?.text?.() || '').trim();
  if (!json) return text;
  const clean = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try {
    return JSON.parse(clean);
  } catch {
    const a = clean.indexOf('{'); const b = clean.lastIndexOf('}');
    if (a >= 0 && b > a) return JSON.parse(clean.slice(a, b + 1));
    throw new Error('The AI answer was not valid JSON');
  }
};

const LAB = 'فاب لاب الأحساء (FabLab Al-Ahsa) معمل للتصنيع الرقمي والابتكار تابع لمؤسسة عبدالمنعم الراشد الإنسانية في الأحساء بالسعودية، فيه الطباعة ثلاثية الأبعاد والقص بالليزر وCNC والإلكترونيات والبرمجة والروبوتات والفينيل. برامجه عملية: يتعلّم المشارك بالتصميم والتصنيع والتجربة بيده.';

const RULES = `
قواعد صارمة:
1. أعد JSON فقط، بنفس بنية "القسم الحالي" تمامًا (نفس المفاتيح والأنواع). لا تضف مفاتيح جديدة ولا تحذف مفاتيح.
2. لا تغيّر أي قيمة غير فارغة موجودة — أعدها كما هي حرفيًا. املأ الحقول الفارغة فقط ("" أو [] أو null).
3. حافظ على كل معرّف id كما هو. أي عنصر جديد في قائمة يأخذ id جديدًا فريدًا (نص قصير من حروف إنجليزية وأرقام، مثل "ai7k2m").
4. الربط بين الأجزاء يتم بالمعرّفات الواردة في "سياق الحقيبة" فقط (أهداف البرنامج ه، المخرجات م، أيام الخطة). لا تخترع معرّفات للربط.
5. التزم بالقيم المسموحة في "القيم المسموحة" حرفيًا عندما يكون للحقل قائمة خيارات.
6. اكتب بالعربية الفصحى الواضحة، بأسلوب عملي قابل للتنفيذ في المعمل ومناسب للفئة العمرية والمستوى. الأرقام تُكتب أرقامًا.
7. لا تخترع أسماء أشخاص أو أرقام هواتف أو روابط أو تواريخ محددة أو أسعارًا — اترك هذه الحقول فارغة إن لم تكن معروفة من الحقيبة.
8. إن لم يكن لديك ما يكفي لملء حقل بثقة فاتركه فارغًا.
9. الأهداف التفصيلية مهارات يتعلمها المتدرب ويمكن قياسها، لا خطوات تصنيع ولا تصنيع منتج: لا «أن يقص / يطبع / يلصق / يجمّع / يركّب القطع» ولا «أن يصنع منتجًا». اكتب القرار أو المهارة وراء الخطوة، مثل: أن يضبط إعدادات القص حسب الخامة، أن يصمم…، أن يبرمج…، أن يختار…، أن يحسب….
10. قياس الأهداف عبر المخرجات: لكل هدف تفصيلي صف واحد في measures (objectiveId معرّف الهدف) فيه outputIds معرّفات المخرجات التي تثبت تحققه، وresult النتيجة المطلوبة القابلة للقياس، وproof طريقة إثباتها. كل مخرج يثبت هدفًا واحدًا على الأقل.`;

const jsonBlock = (title, v) => `### ${title}\n${JSON.stringify(v)}`;

const completePrompt = ({ label, current, context, enums, hint }) => `${LAB}

أنت مساعد خبير في تصميم الحقائب التدريبية لفاب لاب الأحساء. المطلوب: أكمل الحقول الفارغة في قسم «${label}» من حقيبة تدريبية، اعتمادًا على ما كتبه الموظف في بقية الحقيبة وعلى نوع البرنامج ومستواه وفئته.
${hint ? `\nطلب الموظف الإضافي: ${hint}\n` : ''}
${RULES}

${jsonBlock('سياق الحقيبة (للقراءة فقط)', context)}

${jsonBlock('القيم المسموحة', enums || {})}

${jsonBlock('القسم الحالي (أعده مكتملًا بنفس البنية)', current)}`;

const importPrompt = ({ text, fileName, template, enums }) => `${LAB}

أنت مساعد خبير في الحقائب التدريبية. الموظف كتب حقيبته التدريبية في ملف Excel اسمه «${fileName || 'ملف'}». فيما يلي محتوى أوراق الملف (كل ورقة بصيغة CSV). انقل كل ما في الملف إلى حقول الحقيبة في النظام.

قواعد صارمة:
1. أعد JSON فقط بنفس بنية "قالب الحقيبة" (نفس المفاتيح والأنواع). لا تضف مفاتيح غير موجودة في القالب.
2. انقل المعلومات كما هي من الملف قدر الإمكان (صياغة الموظف)، ووزّعها على الحقول المناسبة. لا تخترع معلومات غير موجودة في الملف — اترك ما لا يوجد له مقابل فارغًا.
3. أنشئ معرّفات id قصيرة فريدة (حروف إنجليزية وأرقام) لكل عنصر في القوائم: الأهداف العامة card.goals، والأهداف التفصيلية card.objectives (لكل منها goalId معرّف هدفها العام، وكل هدف تفصيلي سلوك واحد قابل للقياس يبدأ بـ «أن» بفعل واحد ومعيار أداء، بلا أفعال مثل يفهم/يتعرف ولا موضوعات عامة كالسلامة، وليس خطوة تصنيع مثل يقص/يطبع/يلصق/يجمّع القطع ولا تصنيع منتج)، المخرجات outputs، أيام الخطة plan، الأسئلة…، واستخدمها للربط: plan[].objectives و plan[].outputs قوائم معرّفات، measures[] صف لكل هدف تفصيلي: objectiveId معرّف الهدف وoutputIds معرّفات المخرجات التي تثبته وresult وproof، questions[].objectiveId معرّف هدف، وforms.content.days و forms.guide.journey مفاتيحها معرّفات أيام الخطة.
4. التزم بالقيم المسموحة حرفيًا للحقول ذات الخيارات؛ إن لم تطابق قيمة الملف أي خيار فاختر الأقرب، أو اتركها فارغة.
5. في أسئلة الاختيار من متعدد: correct هو id الخيار الصحيح من options. في صح/خطأ: correct هو "true" أو "false".
6. الأرقام أرقام (الأيام، الساعات، الأعمار، أعداد المشاركين، الكميات، الدرجات).
7. قوائم الموارد البشرية staff والجاهزية readiness ثابتة البنود في القالب: املأ بنودها الموجودة ولا تغيّر role أو label.

${jsonBlock('القيم المسموحة', enums || {})}

${jsonBlock('قالب الحقيبة (فارغ — أعده مملوءًا من الملف)', template)}

### محتوى الملف
${String(text || '').slice(0, MAX_TEXT)}`;

const chatPrompt = ({ messages, context }) => {
  const turns = (Array.isArray(messages) ? messages : []).slice(-12)
    .map(m => `${m.role === 'assistant' ? 'المساعد' : 'الموظف'}: ${String(m.text || '').slice(0, 4000)}`).join('\n\n');
  return `${LAB}

أنت «مساعد الحقيبة»: خبير في تصميم البرامج التدريبية والحقائب التدريبية لفاب لاب الأحساء، تساعد الموظف وهو يكتب حقيبته. أجب بالعربية باختصار ووضوح وبأسلوب عملي، واستند إلى بيانات حقيبته أدناه (اسمها ونوعها ومستواها وأهدافها ومخرجاتها وخطتها). اقترح صياغات جاهزة للنسخ عند الطلب. إن طُلب منك ملء أقسام كاملة فاذكر أن زر «✨ إكمال بالذكاء الاصطناعي» في رأس كل قسم يملأ الحقول الفارغة مباشرة. لا تستخدم جداول Markdown؛ استخدم أسطرًا ونقاطًا قصيرة.

${jsonBlock('الحقيبة الحالية', context)}

### المحادثة
${turns}

المساعد:`;
};

// Marketing names: more candidates than needed — the ones like a name
// already on the platform (or like each other) are dropped.
const namesPrompt = ({ card = {}, goals = [], taken = [] }) => `${LAB}

أنت خبير تسويق لبرامج فاب لاب الأحساء. اقترح 8 مسميات تسويقية عربية لهذا البرنامج، يختار الموظف واحدًا منها ليظهر في الإعلان وعنوان الورشة (ويبقى المسمى العلمي في الحقيبة).

${jsonBlock('بيانات البرنامج', {
    'المسمى العلمي': card.name, 'الوصف': card.description, 'نوع الحقيبة': card.category === 'activity' ? 'حقيبة أنشطة' : 'حقيبة تدريبية',
    'نوع البرنامج': card.type, 'المستوى': card.level, 'الفئة المستهدفة': card.target, 'العمر': [card.ageMin, card.ageMax].filter(x => x !== '' && x != null).join(' – '),
    'المجال': card.primaryDomain, 'الأجهزة والبرامج': card.tools, 'الأهداف العامة': goals
  })}

شروط المسمى:
1. قصير وجذاب: من كلمتين إلى أربع كلمات، سهل النطق والتذكر، ومناسب للفئة العمرية.
2. يعكس ما سيصنعه المشارك أو يتعلمه فعلًا، بلا مبالغة.
3. مختلف عن المسمى العلمي، وليس ترجمة حرفية له.
4. لا يطابق ولا يشبه أيًّا من المسميات الموجودة في المنصة (القائمة أدناه) — لا في كلماته ولا في فكرته الأساسية.
5. بالعربية الفصحى، وتجوز كلمة إنجليزية واحدة شائعة عند الحاجة (مثل Arduino).
6. بلا علامات تنصيص ولا رموز تعبيرية ولا أرقام مستويات، والمسميات الثمانية مختلفة عن بعضها.

أعد JSON فقط بهذه البنية: {"suggestions":[{"name":"المسمى","why":"جملة قصيرة: لماذا يناسب البرنامج"}]}

### المسميات التسويقية الموجودة في المنصة (لا تكررها ولا تشبهها)
${taken.length ? taken.slice(0, 300).map(t => `- ${t}`).join('\n') : '- (لا يوجد)'}`;

const cleanLine = (v, max) => String(v == null ? '' : v).replace(/["«»“”]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

const suggestNames = async ({ kitId, card, goals }) => {
  const taken = await takenNames(kitId);
  // A short answer: a model that hangs is left after 40 s for the next one.
  const ans = await ask(namesPrompt({ card, goals, taken: taken.map(t => t.name) }), { maxTokens: 2048, label: 'kit-ai names', deadlineMs: 100000, callTimeoutMs: 40000 });
  const out = [];
  for (const x of (Array.isArray(ans?.suggestions) ? ans.suggestions : [])) {
    const name = cleanLine(x?.name, 60);
    if (!name || name === cleanLine(card.name, 200)) continue;
    if (out.some(y => BLOCKING.includes(compareNames(y.name, name).level))) continue;
    const like = similarTo(name, taken);
    if (like.some(m => BLOCKING.includes(m.level))) continue;
    out.push({ name, why: cleanLine(x?.why, 200), close: like.slice(0, 2).map(m => ({ name: m.name, kitNo: m.kitNo })) });
    if (out.length === 3) break;
  }
  if (!out.length) { const e = new Error('No distinct name'); e.code = 'names'; throw e; }
  return { suggestions: out };
};

// ─────────────── Routes ───────────────

exports.status = (req, res) => res.json({ enabled: enabled() });

const run = (employeeId, fn) => {
  sweep();
  const jobId = crypto.randomUUID();
  const job = { employeeId, status: 'running', at: Date.now() };
  jobs.set(jobId, job);
  fn().then((result) => { job.status = 'done'; job.result = result; job.at = Date.now(); })
    .catch((err) => {
      console.error('kit-ai job failed:', err?.message || err);
      const m = String(err?.message || '');
      job.status = 'error';
      job.at = Date.now();
      job.messageAr = /api key|permission|403|401/i.test(m) ? 'مفتاح Gemini غير صالح أو لا يملك صلاحية — راجع GEMINI_API_KEY على الخادم'
        : /quota|429|overloaded|high demand|unavailable|503/i.test(m) ? 'خدمة الذكاء الاصطناعي مشغولة الآن — حاول بعد دقيقة'
          : err?.code === 'names' ? 'كل الأسماء المقترحة تشبه مسميات موجودة في المنصة — اطلب اقتراحات أخرى'
          : /JSON/.test(m) ? 'لم يرجع الذكاء الاصطناعي إجابة صالحة — حاول مرة أخرى'
            : 'تعذّر الحصول على إجابة من الذكاء الاصطناعي — حاول مرة أخرى';
    });
  return jobId;
};

// POST /training-kits/mine/:id/ai  { mode, ... }
exports.start = async (req, res) => {
  try {
    if (!enabled()) return bad(res, 503, 'AI is not configured', 'الذكاء الاصطناعي غير مفعّل على الخادم (GEMINI_API_KEY)');
    const kit = await TrainingKit.findOne({ where: { kitId: req.params.id, employeeId: req.employee.employeeId }, attributes: ['kitId', 'status'] });
    if (!kit) return bad(res, 404, 'Not found', 'الحقيبة غير موجودة');
    const b = req.body || {};
    if (JSON.stringify(b).length > 600000) return bad(res, 413, 'Too large', 'البيانات المرسلة كبيرة جدًا');
    const employeeId = req.employee.employeeId;
    if (!allow(employeeId)) return bad(res, 429, 'Too many requests', 'بلغت الحد المسموح من طلبات الذكاء الاصطناعي لهذه الساعة — حاول لاحقًا');

    let jobId;
    if (b.mode === 'complete') {
      if (!b.current || typeof b.current !== 'object') return bad(res, 400, 'Missing section', 'القسم غير محدد');
      jobId = run(employeeId, () => ask(completePrompt(b), { label: `kit-ai complete ${b.section}` }));
    } else if (b.mode === 'import') {
      if (!String(b.text || '').trim()) return bad(res, 400, 'Empty file', 'الملف فارغ أو لا يحتوي على نص');
      if (!b.template || typeof b.template !== 'object') return bad(res, 400, 'Missing template', 'قالب الحقيبة غير مرسل');
      jobId = run(employeeId, () => ask(importPrompt(b), { maxTokens: 32768, label: 'kit-ai import' }));
    } else if (b.mode === 'names') {
      const card = b.card && typeof b.card === 'object' ? b.card : {};
      if (!String(card.name || '').trim()) return bad(res, 400, 'Name first', 'اكتب المسمى العلمي أولًا — تُقترح الأسماء التسويقية منه');
      const goals = (Array.isArray(b.goals) ? b.goals : []).map(g => cleanLine(g, 400)).filter(Boolean).slice(0, 6);
      jobId = run(employeeId, () => suggestNames({ kitId: kit.kitId, card, goals }));
    } else if (b.mode === 'chat') {
      const last = Array.isArray(b.messages) ? b.messages[b.messages.length - 1] : null;
      if (!last || !String(last.text || '').trim()) return bad(res, 400, 'Empty question', 'اكتب سؤالك');
      jobId = run(employeeId, async () => ({ text: await ask(chatPrompt(b), { json: false, maxTokens: 4096, label: 'kit-ai chat' }) }));
    } else {
      return bad(res, 400, 'Unknown mode', 'طلب غير معروف');
    }
    res.status(202).json({ jobId });
  } catch (err) {
    console.error('kit-ai start:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /training-kits/ai/jobs/:jobId
exports.job = (req, res) => {
  const j = jobs.get(req.params.jobId);
  if (!j || j.employeeId !== req.employee.employeeId) return bad(res, 404, 'Not found', 'انتهت صلاحية الطلب — أعد المحاولة');
  if (j.status === 'running') return res.json({ status: 'running' });
  jobs.delete(req.params.jobId);
  if (j.status === 'error') return res.json({ status: 'error', messageAr: j.messageAr });
  res.json({ status: 'done', result: j.result });
};

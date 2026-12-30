import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import {
  OPT, OUT_TYPES, isTech, ATTACH_DESC, attLinked, uid, CHECKS, SECTIONS, MAKE,
  normalize, syncKit, analyze, derive, idOf, getPath, setPath, has, ar, fmt,
  DAYS, HOURS, GROUPS, PEOPLE, NOTES, fmtKitNo, fmtDay, humanSize, statusOf, CATEGORY_LABEL, levelText, LEVEL_TOPICS
} from './kitModel';
import { LevelsStrip } from './KitLevels';
import { checkKitObjectives } from './objectiveCheck';
import { AID_CATS, OTHER_KIND, CAT_AR, catOf, aidsBlocking } from './teachingAids';
import { AutoArea, TagsInput, Seg, AuthedImage, Portal, useBodyLock, Modal, KitHistory, ActivityNote, WithdrawalNote } from './KitParts';
import { KIT_ROUTES, uploadFile, compressImage, downloadFile, printDocument, errorText } from './kitApi';
import { FORM_OF, FORM_META, EXT_FORMS, analyzeForm, formStarted, prefillExtForm } from './kitForms';
import KitFormScreen from './KitFormScreen';
import KitMediaScreen from './KitMediaScreen';
import FinanceRequestEditor from '../Requests/finance/FinanceRequestEditor';
import { AiDialog, AiChat } from './KitAiPanels';
import { aiStatus, runAi, AI_KIT_SECTIONS } from './kitAi';
import './TrainingKits.css';

const clone = (x) => (typeof structuredClone === 'function' ? structuredClone(x) : JSON.parse(JSON.stringify(x)));
const HINTS_KEY = 'tk_hints';
const DOMAINS = ['الإلكترونيات', 'البرمجة', 'الروبوتات', 'إنترنت الأشياء', 'التصميم ثنائي الأبعاد', 'التصميم ثلاثي الأبعاد', 'الطباعة ثلاثية الأبعاد', 'القص بالليزر', 'التصنيع باستخدام CNC', 'القص بالفينيل والخياطة الرقمية', 'الذكاء الاصطناعي', 'ريادة الأعمال والابتكار'];
const TOOLS = ['Arduino Uno', 'ESP32', 'Raspberry Pi', 'micro:bit', 'Arduino IDE', 'Tinkercad', 'Fusion 360', 'Shapr3D', 'Inkscape', 'LightBurn', 'Ultimaker Cura', 'Bambu Studio', 'PrusaSlicer', 'جهاز القص بالليزر', 'الطابعة ثلاثية الأبعاد', 'جهاز CNC', 'قاطعة الفينيل', 'الملتيميتر'];
const UNITS = ['قطعة', 'علبة', 'لوح', 'متر', 'بكرة', 'رخصة', 'جهاز', 'طقم', 'نسخة', 'مجموعة'];
const LEAD = ['يوم واحد', 'يومان', '3 أيام', '5 أيام', 'أسبوع', 'أسبوعان', 'شهر'];

/**
 * The employee's kit form (the kit template, in the system's style).
 * Saves to the server as you type; "إرسال للمراجعة" freezes a version and
 * sends it to the project manager.
 */
const KitEditor = ({ api, kit, portalTarget, theme = 'dark', onClose, onSubmitted, onOpenLevel, onAddLevel }) => {
  useBodyLock();
  const [data, setData] = useState(() => normalize(kit.data));
  const [save, setSave] = useState({ state: 'idle', at: null });
  const [hints, setHints] = useState(() => { try { return localStorage.getItem(HINTS_KEY) !== '0'; } catch { return true; } });
  const [active, setActive] = useState('s1');
  const [expanded, setExpanded] = useState(() => new Set());
  const [busy, setBusy] = useState({}); // uploads in progress: { key: [names] }
  const [flexAdd, setFlexAdd] = useState(''); // «امتداد الأيام»: the day count being added
  // This level's topic / name (مستويات الحقيبة), saved on its own route.
  const [lvl, setLvl] = useState({ topic: kit.levelTopic || '', name: kit.levelName || '' });
  const saveLevel = async (next) => {
    const prev = lvl;
    setLvl(next);
    if (!next.topic || (next.topic === 'other' && !next.name.trim())) return;
    try {
      await api.patch(`/training-kits/mine/${kit.kitId}/level`, { levelTopic: next.topic, levelName: next.name.trim() });
    } catch (err) {
      setLvl(prev);
      toast.error(errorText(err, 'تعذّر حفظ مجال المستوى'));
    }
  };
  const [submitOpen, setSubmitOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [formOpen, setFormOpen] = useState(null); // attachment form key
  const [formFocus, setFormFocus] = useState(null); // { id } inside the form
  const [aiOn, setAiOn] = useState(false); // Gemini configured on the server
  const [aiTask, setAiTask] = useState(null); // { mode: 'complete', key } | { mode: 'import', file }
  const [names, setNames] = useState({ busy: false, list: [] }); // AI marketing names
  const [mcheck, setMcheck] = useState(null); // { name, matches, blocking, message }
  const [chatOpen, setChatOpen] = useState(false);
  const [chat, setChat] = useState([]);
  const excelInput = useRef(null);
  const scrollRef = useRef(null);
  const dirty = useRef(false);
  const latest = useRef(data);
  const imgInput = useRef(null);
  const designInput = useRef(null);

  const A = useMemo(() => analyze(data), [data]);
  const D = useMemo(() => derive(data), [data]);
  // Objective wording, checked as you type (objectiveCheck.js).
  const OC = useMemo(() => checkKitObjectives(data.card), [data.card]);
  const [objFocus, setObjFocus] = useState(null); // the objective being typed
  // A sent / approved kit is editable while the manager keeps the
  // temporary edit window open (kit.editOpen): the edits stay a draft
  // until sent again as a new version.
  const sent = !['draft', 'returned'].includes(kit.status);
  const locked = sent && !kit.editOpen;
  const liveEdit = sent && !!kit.editOpen;

  // ── state updates ──
  const update = useCallback((fn) => {
    // syncKit: one measurement row per objective, the ad's axes = the
    // general objectives (kitModel.js).
    setData(prev => { const n = clone(prev); fn(n); return syncKit(n); });
    dirty.current = true;
  }, []);
  const set = useCallback((path, value) => update(n => setPath(n, path, value)), [update]);
  const updateFinance = useCallback((fn) => update(n => fn(n.forms.finance)), [update]);
  const val = (path) => { const v = getPath(data, path); return v == null ? '' : v; };

  // ── autosave ──
  const persist = useCallback(async () => {
    if (!dirty.current) return true;
    dirty.current = false;
    setSave(s => ({ ...s, state: 'pending' }));
    try {
      await api.put(`/training-kits/mine/${kit.kitId}`, { data: latest.current, completion: analyze(latest.current).pct });
      setSave({ state: 'ok', at: new Date() });
      return true;
    } catch (err) {
      dirty.current = true;
      setSave({ state: 'error', at: null, msg: errorText(err, 'تعذّر الحفظ — تحقق من الاتصال') });
      return false;
    }
  }, [api, kit.kitId]);

  useEffect(() => {
    latest.current = data;
    if (!dirty.current) return undefined;
    setSave(s => ({ ...s, state: 'pending' }));
    const t = setTimeout(persist, 900);
    return () => clearTimeout(t);
  }, [data, persist]);

  const close = async () => {
    if (dirty.current && !(await persist())) {
      if (!window.confirm('لم تُحفظ آخر التعديلات. هل تريد الخروج على أي حال؟')) return;
    }
    onClose?.();
  };

  useEffect(() => { try { localStorage.setItem(HINTS_KEY, hints ? '1' : '0'); } catch { /* ignore */ } }, [hints]);

  useEffect(() => { aiStatus(api).then(setAiOn); }, [api]);

  // ── marketing name: compared, as it is typed, with the names of the
  // kits already sent (the server stops a same / similar one on sending) ──
  const mname = String(data.card.marketingName || '').trim();
  useEffect(() => {
    if (!mname) { setMcheck(null); return undefined; }
    let live = true;
    const t = setTimeout(() => {
      api.post(`/training-kits/mine/${kit.kitId}/marketing-check`, { name: mname })
        .then(({ data: r }) => { if (live) setMcheck(r); })
        .catch(() => { if (live) setMcheck(null); });
    }, 600);
    return () => { live = false; clearTimeout(t); };
  }, [api, kit.kitId, mname]);
  // Three names from the AI, built from the scientific name, the
  // description and the general objectives; the employee picks one.
  const suggestNames = async () => {
    const c0 = data.card;
    if (!has(c0.name)) { toast.info('اكتب المسمى العلمي أولًا — تُقترح الأسماء التسويقية منه'); return; }
    setNames({ busy: true, list: names.list });
    try {
      const card = Object.fromEntries(['name', 'description', 'category', 'type', 'level', 'target', 'ageMin', 'ageMax', 'primaryDomain', 'tools'].map(k => [k, c0[k]]));
      const r = await runAi(api, kit.kitId, { mode: 'names', card, goals: c0.goals.map(g => g.text).filter(has) });
      setNames({ busy: false, list: Array.isArray(r?.suggestions) ? r.suggestions : [] });
    } catch (err) {
      setNames(s => ({ ...s, busy: false }));
      toast.error(errorText(err, 'تعذّر اقتراح الأسماء — حاول مرة أخرى'));
    }
  };
  // AI suggestions the employee accepted: the whole merged kit.
  const applyAi = (after) => update(n => { Object.keys(after).forEach(k => { n[k] = after[k]; }); });
  const pickExcel = (file) => {
    if (!file) return;
    if (!/\.(xlsx|xlsm|xls|csv|ods)$/i.test(file.name)) { toast.error('اختر ملف Excel (‎.xlsx أو ‎.xls أو ‎.csv)'); return; }
    setAiTask({ mode: 'import', file });
  };

  // ── section spy ──
  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return undefined;
    const io = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) setActive(en.target.id.replace('tk-', '')); }), { root, rootMargin: '-25% 0px -65% 0px' });
    root.querySelectorAll('.tk-sec').forEach(s => io.observe(s));
    return () => io.disconnect();
  }, []);

  // Opens an attachment form. The finance and media forms start filled
  // from the kit (name, days, participants, staff, needs, plan days).
  const openForm = (key) => {
    if (!locked && EXT_FORMS.includes(key) && !formStarted(key, data.forms[key])) {
      update(n => prefillExtForm(key, n, derive(n).needTotal));
    }
    setFormOpen(key);
  };

  const goto = (id) => {
    // form:<key>:<field id> — an issue inside an attachment form
    if (String(id).startsWith('form:')) {
      const [, key, ...rest] = String(id).split(':');
      const target = rest.join(':');
      if (target.startsWith('tkf-') || EXT_FORMS.includes(key)) { openForm(key); setFormFocus({ id: target, n: Date.now() }); return; }
      setFormOpen(null);
      id = target;
    }
    const el = document.getElementById(id) || document.getElementById(`tk-${id}`);
    if (!el) return;
    if (el.classList.contains('tk-sec')) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const f = el.matches('input,select,textarea,button') ? el : el.querySelector('textarea,input,select,button');
    const ring = el.closest('.tk-field,.tk-rt-row,.tk-olist>li,.tk-itile,.tk-day,.tk-att,.tk-panel') || el;
    setTimeout(() => {
      if (f) f.focus({ preventScroll: true });
      ring.classList.remove('tk-flash'); void ring.offsetWidth; ring.classList.add('tk-flash');
    }, 380);
  };

  // ── lists ──
  const addItem = (path, make) => update(n => { getPath(n, path).push(make()); });
  const removeItem = (path, idx) => update(n => {
    const arr = getPath(n, path);
    const [item] = arr.splice(idx, 1);
    if (!item) return;
    if (path === 'card.objectives') { n.plan.forEach(d => { d.objectives = d.objectives.filter(x => x !== item.id); }); if (!arr.length) arr.push(MAKE.objective(item.goalId)); }
    if (path === 'outputs') {
      n.plan.forEach(d => { d.outputs = d.outputs.filter(x => x !== item.id); });
      n.measures.concat(n.images).forEach(m => { if (m.outputId === item.id) m.outputId = ''; });
    }
  });
  // General objectives and their detailed objectives (kept grouped, so
  // the codes ه1، ه2… run through the groups in order).
  const addGoal = () => update(n => { const g = MAKE.goal(); n.card.goals.push(g); n.card.objectives.push(MAKE.objective(g.id), MAKE.objective(g.id)); });
  const addObjective = (goalId) => update(n => {
    let at = -1;
    n.card.objectives.forEach((o, i) => { if (o.goalId === goalId) at = i; });
    n.card.objectives.splice(at < 0 ? n.card.objectives.length : at + 1, 0, MAKE.objective(goalId));
  });
  const removeGoal = (gi) => {
    const g = data.card.goals[gi];
    const filled = data.card.objectives.filter(o => o.goalId === g.id && has(o.text)).length;
    if ((filled || has(g.text)) && !window.confirm(`حذف الهدف العام ${gi + 1}${filled ? ` مع ${ar(filled, ['هدف تفصيلي واحد', 'هدفين تفصيليين', 'أهداف تفصيلية', 'هدفًا تفصيليًا'])}` : ''}؟ تُزال روابطها من أيام الخطة.`)) return;
    update(n => {
      const gone = new Set(n.card.objectives.filter(o => o.goalId === g.id).map(o => o.id));
      n.card.goals.splice(gi, 1);
      n.card.objectives = n.card.objectives.filter(o => !gone.has(o.id));
      n.plan.forEach(d => { d.objectives = d.objectives.filter(x => !gone.has(x)); });
      if (!n.card.objectives.length) n.card.objectives.push(MAKE.objective(n.card.goals[0].id));
    });
  };
  const toggleIn = (path, value) => update(n => {
    const arr = getPath(n, path);
    const k = arr.indexOf(value);
    if (k > -1) arr.splice(k, 1); else arr.push(value);
  });
  // Older kits measured each output on its own: move such a row to the
  // objective it measures (its output, result and proof fill the
  // objective's empty cells), or delete it.
  const moveLegacy = (id, objectiveId) => update(n => {
    const at = n.measures.findIndex(m => m.id === id);
    const L = n.measures[at];
    const T = n.measures.find(m => m.objectiveId === objectiveId);
    if (!L || !T) return;
    if (!has(T.result)) T.result = has(L.result) ? L.result : L.what;
    if (!has(T.proof)) T.proof = L.proof || '';
    if (L.outputId && !T.outputIds.includes(L.outputId)) T.outputIds.push(L.outputId);
    n.measures.splice(at, 1);
  });
  const renderLegacyMeasures = () => {
    const rows = data.measures.filter(m => !m.objectiveId);
    if (!rows.length) return null;
    const outName = (id) => { const j = data.outputs.findIndex(o => o.id === id); return j < 0 ? 'بلا مخرج' : `م${j + 1} ${data.outputs[j].name || ''}`.trim(); };
    return (
      <div className="tk-legacy">
        <p className="tk-legacy-head"><b>↪ معايير قياس سابقة لكل مخرج</b> صار القياس لكل هدف تفصيلي. انقل كل معيار إلى الهدف الذي يقيسه (يُنسخ مخرجه ونتيجته وطريقة إثباته إلى خانات الهدف الفارغة)، أو احذفه.</p>
        <ul>
          {rows.map(m => (
            <li key={m.id}>
              <div><b>{outName(m.outputId)}</b>{has(m.what) && <span> — {m.what}</span>}{has(m.result) && <span> · النتيجة: {m.result}</span>}{has(m.proof) && <span> · الإثبات: {m.proof}</span>}</div>
              {!locked && (
                <div className="tk-legacy-act">
                  <select className="tk-in" value="" aria-label="نقل المعيار إلى هدف" onChange={(e) => e.target.value && moveLegacy(m.id, e.target.value)}>
                    <option value="">نقل إلى الهدف…</option>
                    {data.card.objectives.map((o, oi) => <option key={o.id} value={o.id}>{`ه${oi + 1} — ${String(o.text || 'هدف بلا نص').slice(0, 60)}`}</option>)}
                  </select>
                  <button type="button" className="tk-ibtn danger" title="حذف المعيار" aria-label="حذف المعيار" onClick={() => update(n => { n.measures = n.measures.filter(x => x.id !== m.id); })}>🗑</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    );
  };

  // ── files ──
  const markBusy = (key, name, on) => setBusy(b => {
    const list = new Set(b[key] || []);
    if (on) list.add(name); else list.delete(name);
    return { ...b, [key]: [...list] };
  });

  const addImages = async (files) => {
    const list = Array.from(files || []).filter(f => /^image\//.test(f.type));
    if (!list.length) { toast.error('اختر صورة بصيغة PNG أو JPG أو SVG'); return; }
    for (const f of list) {
      markBusy('images', f.name, true);
      try {
        const small = await compressImage(f);
        const up = await uploadFile(api, kit.kitId, small, 'image');
        update(n => {
          const next = n.outputs.find(o => isTech(o.type) && !n.images.some(im => im.outputId === o.id));
          n.images.push({ ...MAKE.image(), fileId: up.fileId, name: up.name, outputId: next ? next.id : '' });
        });
      } catch (err) {
        toast.error(errorText(err, `تعذّر رفع الصورة ${f.name}`));
      } finally {
        markBusy('images', f.name, false);
      }
    }
  };

  const addAttachments = async (i, files) => {
    for (const f of Array.from(files || [])) {
      markBusy(`att${i}`, f.name, true);
      try {
        const up = await uploadFile(api, kit.kitId, f, 'attachment');
        update(n => { n.attachments[i].files.push({ fileId: up.fileId, name: up.name, size: up.size, mime: up.mime }); });
      } catch (err) {
        toast.error(errorText(err, `تعذّر رفع الملف ${f.name}`));
      } finally {
        markBusy(`att${i}`, f.name, false);
      }
    }
  };

  const dropFile = (fileId) => { api.delete(`/training-kits/mine/${kit.kitId}/files/${fileId}`).catch(() => {}); };

  // An attachment's content hosted online: the server checks the link
  // opens for anyone, then it counts among the attachments.
  const [linkDraft, setLinkDraft] = useState({}); // { [i]: { open, url, title, busy } }
  const setDraft = (i, patch) => setLinkDraft(d => ({ ...d, [i]: { ...(d[i] || {}), ...patch } }));
  const verify = async (url) => (await api.post('/training-kits/mine/check-link', { url })).data;
  const addLink = async (i) => {
    const dft = linkDraft[i] || {};
    const url = String(dft.url || '').trim();
    if (!url) { toast.error('الصق الرابط أولًا'); return; }
    if (data.attachments[i].links.some(l => l.url === url)) { toast.info('هذا الرابط مضاف مسبقًا'); return; }
    setDraft(i, { busy: true });
    try {
      const r = await verify(url);
      if (!r.ok) { toast.error(r.reason || 'الرابط لا يعمل'); return; }
      const title = String(dft.title || '').trim() || r.title || new URL(url).hostname;
      update(n => { n.attachments[i].links.push({ id: uid(), url, title: title.slice(0, 200), ok: true, status: r.status, checkedAt: r.checkedAt }); });
      setLinkDraft(d => ({ ...d, [i]: { open: false } }));
      toast.success('تم التحقق من الرابط وأُضيف إلى المرفقات');
    } catch (err) {
      toast.error(errorText(err, 'تعذّر التحقق من الرابط'));
    } finally {
      setDraft(i, { busy: false });
    }
  };
  const recheck = async (i, j) => {
    const l = data.attachments[i].links[j];
    try {
      const r = await verify(l.url);
      update(n => { Object.assign(n.attachments[i].links[j], { ok: !!r.ok, status: r.status, checkedAt: r.checkedAt }); });
      if (r.ok) toast.success('الرابط يعمل'); else toast.error(r.reason || 'الرابط لا يعمل');
    } catch (err) {
      toast.error(errorText(err, 'تعذّر التحقق من الرابط'));
    }
  };

  const download = (f) => downloadFile(api, KIT_ROUTES.mine.file(f.fileId), f.name).catch(err => toast.error(errorText(err, 'تعذّر التنزيل')));

  const preview = async () => {
    await persist();
    printDocument(api, KIT_ROUTES.mine.doc(kit.kitId), { draft: 1 }).catch(err => toast.error(errorText(err, 'تعذّر تجهيز المعاينة')));
  };

  // One attachment form as its own printable page (tests: participant
  // copy without answers, or the trainer's key).
  const printPart = async (part, audience) => {
    await persist();
    printDocument(api, KIT_ROUTES.mine.doc(kit.kitId), { draft: 1, part, ...(audience ? { audience } : {}) })
      .catch(err => toast.error(errorText(err, 'تعذّر تجهيز الطباعة')));
  };

  // ── submit ──
  const resubmission = kit.currentVersion > 0;
  // The finance and media forms are required before sending.
  const extMissing = EXT_FORMS.filter(k => analyzeForm(k, data).issues.length > 0);
  // Objectives that break the rules stop the kit (the server refuses too).
  const objBlocking = OC.blocking;
  // …and so do missing teaching aids.
  const aidsBlock = aidsBlocking(data);
  const submit = async () => {
    if (objBlocking.length) { toast.error(`صحّح صياغة الأهداف قبل الإرسال — ${ar(objBlocking.length, NOTES)}`); return; }
    if (extMissing.length) { toast.error(`أكمل ${extMissing.map(k => `«${FORM_META[k].label}»`).join(' و')} قبل الإرسال`); return; }
    if (aidsBlock.length) { toast.error(aidsBlock[0]); return; }
    if (resubmission && !note.trim()) { toast.error('اكتب ما الذي عدّلته في هذا الإصدار'); return; }
    setSending(true);
    try {
      if (!(await persist())) throw new Error('save');
      const { data: updated } = await api.post(`/training-kits/mine/${kit.kitId}/submit`, { note: note.trim() });
      toast.success(`أُرسلت الحقيبة إلى ${kit.pm || 'مسؤول إدارة المشاريع'} — الإصدار ${updated.currentVersion}`);
      setSubmitOpen(false);
      onSubmitted?.(updated);
    } catch (err) {
      toast.error(err.message === 'save' ? 'تعذّر حفظ آخر التعديلات قبل الإرسال' : errorText(err, 'تعذّر الإرسال'));
    } finally {
      setSending(false);
    }
  };

  // ── control builders (plain functions → stable element types) ──
  const text = (path, o = {}) => (
    <input className={`tk-in ${o.cls || ''}`} type="text" id={idOf(path)} value={val(path)} placeholder={o.ph || ''} list={o.list}
      aria-label={o.label} autoComplete="off" disabled={locked} onChange={(e) => set(path, e.target.value)} />
  );
  const area = (path, o = {}) => (
    <AutoArea id={idOf(path)} value={val(path)} rows={o.rows || 1} placeholder={o.ph || ''} aria-label={o.label} disabled={locked} onChange={(v) => set(path, v)} />
  );
  const numIn = (path, o = {}) => {
    const input = (
      <input className="tk-in num" type="number" inputMode="decimal" id={idOf(path)} value={val(path)} min={o.min == null ? 0 : o.min} step={o.step || '1'}
        placeholder={o.ph || ''} aria-label={o.label} disabled={locked}
        onChange={(e) => { const v = e.target.value; set(path, v === '' ? '' : (isFinite(+v) ? +v : '')); }} />
    );
    return o.sfx ? <span className="tk-affix" style={o.sfxW ? { '--sfx': `${o.sfxW}px` } : undefined}>{input}<span className="sfx">{o.sfx}</span></span> : input;
  };
  const dateIn = (path, label) => (
    <input className="tk-in" type="date" id={idOf(path)} value={val(path)} aria-label={label} disabled={locked} onChange={(e) => set(path, e.target.value)} />
  );
  const select = (path, opts, o = {}) => (
    <select className="tk-in" id={idOf(path)} value={val(path)} aria-label={o.label} disabled={locked} onChange={(e) => set(path, e.target.value)}>
      {o.ph !== null && <option value="">{o.ph || 'اختر…'}</option>}
      {opts.map(x => { const ov = typeof x === 'string' ? x : x.v; const ol = typeof x === 'string' ? x : x.l; return <option key={ov} value={ov}>{ol}</option>; })}
    </select>
  );
  const seg = (path, opts, labelId) => <Seg id={idOf(path)} options={opts} value={val(path)} labelledBy={labelId} onChange={(v) => !locked && set(path, v)} />;
  const outputSelect = (path, label) => (
    <select className="tk-in" id={idOf(path)} value={val(path)} aria-label={label || 'المخرج'} disabled={locked} onChange={(e) => set(path, e.target.value)}>
      <option value="">اختر المخرج…</option>
      {data.outputs.map((o, i) => <option key={o.id} value={o.id}>{`م${i + 1} — ${o.name || 'مخرج بلا اسم'}`}</option>)}
    </select>
  );
  const field = (o) => (
    <div className={`tk-field${o.wide ? ' wide' : ''}`} key={o.key}>
      {o.for
        ? <label className="tk-lbl" htmlFor={o.for}>{o.label}{o.req && <span className="tk-req" aria-hidden="true">*</span>}</label>
        : <span className="tk-lbl" id={o.labelId}>{o.label}{o.req && <span className="tk-req" aria-hidden="true">*</span>}</span>}
      {o.hint && <p className="tk-hint">{o.hint}</p>}
      {o.control}
      {o.calc !== undefined && <p className={`tk-calc ${o.calc ? '' : 'idle'}`} aria-live="polite">{o.calc || o.idle}</p>}
    </div>
  );
  const rm = (path, i, label) => !locked && (
    <button type="button" className="tk-ibtn danger" onClick={() => removeItem(path, i)} aria-label={label} title={label}>🗑</button>
  );
  const addBtn = (path, make, label) => !locked && (
    <button type="button" className="tk-add" onClick={() => addItem(path, make)}>＋ {label}</button>
  );
  const secHead = (n, title, desc, key) => {
    const count = key === 'done' ? A.issues.length : A.issues.filter(x => x.sec === key).length;
    return (
      <header className="tk-sec-head">
        <span className="tk-sec-num">{n}</span>
        <div><h2>{title}</h2>{desc && <p className="tk-sec-desc">{desc}</p>}</div>
        <span className={`tk-pill ${count ? 'amber' : 'mint'}`}>{count ? ar(count, NOTES) : 'مكتمل'}</span>
        {aiOn && !locked && AI_KIT_SECTIONS.includes(key) && (
          <button type="button" className="tk-btn sm ai tk-sec-ai" onClick={() => setAiTask({ mode: 'complete', key })} title="يقترح محتوى للحقول الفارغة في هذا القسم">✨ <span className="hide-sm">إكمال بالذكاء الاصطناعي</span></button>
        )}
      </header>
    );
  };
  const panelHead = (t, note) => (
    <div className="tk-panel-head"><h3 className="tk-panel-title">{t}</h3>{note && <p className="tk-panel-note">{note}</p>}</div>
  );

  // ── marketing name: the field, the AI's three names, the check ──
  const renderMarketingName = () => {
    const blockingHit = mcheck && mcheck.name === mname && mcheck.blocking;
    const close = mcheck && mcheck.name === mname && !mcheck.blocking ? mcheck.matches.filter(m => m.level === 'close') : [];
    return (
      <div className="tk-mname">
        <div className="tk-mname-row">
          {text('card.marketingName', { ph: 'مثال: البيت الذكي المصغّر' })}
          {aiOn && !locked && (
            <button type="button" className="tk-btn sm ai" onClick={suggestNames} disabled={names.busy} title="يقترح 3 مسميات من المسمى العلمي والوصف والأهداف، لا تشبه مسميات الحقائب الأخرى">
              {names.busy ? '⏳ جارٍ الاقتراح…' : names.list.length ? '✨ اقتراحات أخرى' : '✨ اقترح 3 أسماء'}
            </button>
          )}
        </div>
        {names.list.length > 0 && !locked && (
          <div className="tk-mname-sug" role="group" aria-label="مسميات مقترحة">
            {names.list.map(x => (
              <button key={x.name} type="button" className={`tk-mname-opt${x.name === mname ? ' on' : ''}`} aria-pressed={x.name === mname}
                onClick={() => set('card.marketingName', x.name)}>
                <b>{x.name === mname ? '✓ ' : ''}{x.name}</b>
                {x.why && <small>{x.why}</small>}
              </button>
            ))}
          </div>
        )}
        {mname && mcheck && mcheck.name === mname && (
          blockingHit
            ? <p className="tk-mname-check bad" role="alert">⛔ {mcheck.message}</p>
            : close.length
              ? <p className="tk-mname-check warn">⚠ قريب من: {close.slice(0, 2).map(m => `«${m.name}» (${m.kitNo})`).join('، ')} — يُقبل، لكن تأكد أنه مميز بما يكفي.</p>
              : <p className="tk-mname-check ok">✓ لا يطابق ولا يشبه أي مسمى تسويقي لحقيبة أخرى في المنصة.</p>
        )}
      </div>
    );
  };

  // ── 1. card ──
  const c = data.card; const p = 'card.';
  const renderCard = () => (
    <section className="tk-sec" id="tk-s1">
      {secHead('1', 'بطاقة البرنامج التدريبي', 'البيانات الأساسية التي يُعرَّف بها البرنامج في الإعلان والشهادات، وتُبنى عليها بقية أقسام الحقيبة.', 'card')}
      <div className="tk-panel">
        {panelHead('التعريف بالبرنامج')}
        <div className="tk-grid">
          {field({ key: 'name', label: 'المسمى العلمي للبرنامج', req: 1, for: idOf(`${p}name`), hint: 'الاسم العلمي الدقيق للبرنامج كما يُعتمد في الحقيبة.', control: text(`${p}name`, { ph: 'مثال: أساسيات أنظمة التحكم في المنزل الذكي' }) })}
          {field({ key: 'mname', label: 'المسمى التسويقي', req: 1, for: idOf(`${p}marketingName`), hint: 'اسم جذاب للإعلان وعنوان الورشة، ويبقى المسمى العلمي في الحقيبة. اطلب 3 اقتراحات من الذكاء الاصطناعي واختر منها، أو اكتبه. لا يُقبل مسمى يطابق أو يشبه مسمى حقيبة أخرى في المنصة.', control: renderMarketingName() })}
          {field({ key: 'cat', label: 'نوع الحقيبة', req: 1, wide: 1, labelId: 'tkl-cat', hint: 'حقيبة تدريبية لبرنامج تدريبي، أو حقيبة أنشطة لفعاليات وأنشطة تطبيقية. يمكن لمسؤول إدارة المشاريع أو المدير تحويلها إلى حقيبة أنشطة أثناء المراجعة.', control: kit.activityNote ? <span className="tk-cat" style={{ justifySelf: 'start', fontSize: 13, padding: '4px 12px' }}>🎯 حقيبة أنشطة — حوّلها {kit.activityNote.by || 'المراجع'}</span> : seg(`${p}category`, OPT.category, 'tkl-cat') })}
          {field({ key: 'desc', label: 'وصف البرنامج التدريبي', req: 1, wide: 1, for: idOf(`${p}description`), hint: 'سطران يوضحان فكرة البرنامج والتجربة التي سيخوضها المشارك.', control: area(`${p}description`, { rows: 2 }) })}
          {field({ key: 'type', label: 'نوع البرنامج', req: 1, wide: 1, labelId: 'tkl-type', hint: 'قصير / ممتد / معسكر / سلسلة تدريبية ضمن عضوية.', control: seg(`${p}type`, OPT.type, 'tkl-type') })}
          {field({ key: 'level', label: 'المستوى', req: 1, labelId: 'tkl-level', hint: 'تأسيسي / متوسط / متقدم، مع رقم المستوى داخل كل مستوى عام.', control: <div className="tk-lvl">{seg(`${p}level`, OPT.level, 'tkl-level')}<span className="tk-sub"><label htmlFor={idOf(`${p}sublevel`)}>رقم المستوى</label>{numIn(`${p}sublevel`, { min: 1, ph: '1' })}</span></div> })}
          {field({ key: 'prac', label: 'نوع التطبيق العملي', req: 1, labelId: 'tkl-prac', hint: 'فردي / جماعي / كلاهما.', control: seg(`${p}practical`, OPT.practical, 'tkl-prac') })}
          {field({ key: 'deliv', label: 'آلية تقديم البرنامج', req: 1, labelId: 'tkl-deliv', control: seg(`${p}delivery`, OPT.delivery, 'tkl-deliv') })}
          {field({ key: 'lang', label: 'لغة البرنامج', req: 1, labelId: 'tkl-lang', control: seg(`${p}language`, OPT.language, 'tkl-lang') })}
        </div>
      </div>
      <div className="tk-panel">
        {panelHead('المجالات والأدوات')}
        <div className="tk-grid">
          {field({ key: 'pd', label: 'المجال الأساسي', req: 1, for: idOf(`${p}primaryDomain`), hint: 'المجال العلمي أو التقني الذي يقوم عليه البرنامج.', control: text(`${p}primaryDomain`, { list: 'tk-dl-domains', ph: 'مثال: الإلكترونيات والبرمجة' }) })}
          {field({ key: 'sd', label: 'المجالات المساندة', for: idOf(`${p}supportDomains`), hint: 'يمكن ذكر أكثر من مجال. اضغط Enter بعد كل مجال.', control: <TagsInput id={idOf(`${p}supportDomains`)} value={c.supportDomains} list="tk-dl-domains" placeholder="أضف مجالًا" onChange={(v) => !locked && set(`${p}supportDomains`, v)} /> })}
          {field({ key: 'tools', label: 'الأجهزة والبرامج', req: 1, wide: 1, for: idOf(`${p}tools`), hint: 'الأجهزة والمنصات والبرامج الأساسية المستخدمة في التدريب.', control: <TagsInput id={idOf(`${p}tools`)} value={c.tools} list="tk-dl-tools" placeholder="أضف جهازًا أو برنامجًا ثم اضغط Enter" onChange={(v) => !locked && set(`${p}tools`, v)} /> })}
        </div>
      </div>
      <div className="tk-panel" id="tk-objectives">
        {panelHead(<>أهداف البرنامج <span className="tk-req">*</span></>, 'هدف عام أو أكثر، يُفصَّل كل منها إلى هدفين تفصيليين أو أكثر. الأهداف العامة هي محاور الإعلان في طلب التصميم، وأرقام الأهداف التفصيلية (ه) تربط بها أيام الخطة والمخرجات والاختبارات.')}
        <div className="tk-obj-guide">
          <b>كل هدف تفصيلي = سلوك واحد قابل للقياس</b>
          <span>أن + فعل واحد يمكن ملاحظته + المحتوى + معيار الأداء</span>
          <span className="ok">✓ أن يبرمج المتدرب لوحة Arduino لقراءة حساس المسافة وعرض القيمة خلال 15 دقيقة</span>
          <span className="no">✕ أن يصمم المتدرب الدائرة ويبرمجها — هدفان في سطر واحد</span>
          <span className="no">✕ أن يفهم المتدرب الإلكترونيات · السلامة · التعليم — غير قابلة للقياس</span>
          <span className="no">✕ أن يقص المتدرب القطع بالليزر · أن يصنع حاملًا للجوال — خطوات تصنيع أو منتج، لا أهداف</span>
          <small>تراجع المنصة صياغة كل هدف أثناء الكتابة وتوضح المشكلة، ولا تُرسل الحقيبة للاعتماد قبل تصحيحها.</small>
        </div>
        {c.goals.map((g, gi) => {
          const gc = OC.goals[gi];
          const items = c.objectives.map((o, i) => ({ o, i })).filter(x => x.o.goalId === g.id);
          const gProblems = (gc?.problems || []).filter(x => !(objFocus === g.id && x.code === 'goal_short'));
          return (
            <div className={`tk-goal${gProblems.length ? ' bad' : ''}`} key={g.id}>
              <div className="tk-goal-head" onFocus={() => setObjFocus(g.id)} onBlur={() => setObjFocus(null)}>
                <span className="tk-code goal" aria-hidden="true">عام {gi + 1}</span>
                <div className="tk-goal-main">
                  <label className="tk-lbl" htmlFor={idOf(`card.goals.${gi}.text`)}>الهدف العام {c.goals.length > 1 ? gi + 1 : ''}<span className="tk-req" aria-hidden="true">*</span></label>
                  {area(`card.goals.${gi}.text`, { ph: 'الغاية الكبرى من البرنامج — مثال: تمكين المتدرب من بناء نظام إلكتروني تفاعلي بسيط', label: `الهدف العام ${gi + 1}` })}
                  {gProblems.length > 0 && <ul className="tk-obj-msgs">{gProblems.map(x => <li key={x.code}>{x.msg}</li>)}</ul>}
                </div>
                {c.goals.length > 1 && !locked && <button type="button" className="tk-ibtn danger" onClick={() => removeGoal(gi)} aria-label={`حذف الهدف العام ${gi + 1}`} title="حذف الهدف العام وأهدافه التفصيلية">🗑</button>}
              </div>
              <ol className="tk-olist tk-olist-sub">
                {items.map(({ o, i }) => {
                  const r = OC.objectives[i];
                  // while typing, don't nag about a sentence not finished yet
                  const probs = (r?.problems || []).filter(x => !(objFocus === o.id && ['short', 'noverb'].includes(x.code)));
                  return (
                    <li key={o.id} className={probs.length ? 'bad' : r && !r.empty ? 'good' : ''} onFocus={() => setObjFocus(o.id)} onBlur={() => setObjFocus(null)}>
                      <span className="tk-code" aria-hidden="true">ه{i + 1}</span>
                      <div className="tk-obj-body">
                        {area(`card.objectives.${i}.text`, { ph: 'أن + فعل واحد قابل للقياس + المحتوى + معيار الأداء', label: `الهدف التفصيلي ه${i + 1}` })}
                        {probs.length > 0
                          ? <ul className="tk-obj-msgs">{probs.map(x => <li key={x.code}>{x.msg}</li>)}</ul>
                          : r && !r.empty && !(r.problems || []).length && <p className="tk-obj-ok">✓ هدف واحد قابل للقياس{r.hints.length > 0 && <span> — {r.hints[0].msg}</span>}</p>}
                      </div>
                      {rm('card.objectives', i, `حذف الهدف ه${i + 1}`)}
                    </li>
                  );
                })}
              </ol>
              {!locked && <div className="tk-list-foot"><button type="button" className="tk-add" onClick={() => addObjective(g.id)}>＋ هدف تفصيلي</button></div>}
            </div>
          );
        })}
        {!locked && <div className="tk-list-foot"><button type="button" className="tk-add" onClick={addGoal}>＋ هدف عام آخر</button></div>}
      </div>
      <div className="tk-panel">
        {panelHead('الفئة المستهدفة والمدة')}
        <div className="tk-grid">
          {field({ key: 'target', label: 'الفئة المستهدفة', req: 1, wide: 1, for: idOf(`${p}target`), hint: 'مثل: طلبة، معلمون، مبتدئون أو ممارسون.', control: text(`${p}target`) })}
          {field({ key: 'age', label: 'الفئة العمرية', req: 1, for: idOf(`${p}ageMin`), hint: 'الحد الأدنى والأعلى للعمر.', control: <div className="tk-pair">{numIn(`${p}ageMin`, { sfx: 'سنة', ph: 'من' })}<span className="sep">إلى</span>{numIn(`${p}ageMax`, { sfx: 'سنة', ph: 'إلى', label: 'الحد الأعلى للعمر' })}</div> })}
          {field({ key: 'part', label: 'عدد المشاركين', req: 1, for: idOf(`${p}partMin`), hint: 'العدد الإجمالي وتوزيعه حسب الفئات عند الحاجة.', control: <><div className="tk-pair">{numIn(`${p}partMin`, { sfx: 'مشارك', sfxW: 52, ph: 'الأدنى' })}<span className="sep">إلى</span>{numIn(`${p}partMax`, { sfx: 'مشارك', sfxW: 52, ph: 'الأعلى', label: 'الحد الأعلى للمشاركين' })}</div>{text(`${p}partNote`, { ph: 'التوزيع حسب الفئات (اختياري)', label: 'توزيع المشاركين حسب الفئات' })}</> })}
          {field({ key: 'groups', label: 'تقسيم المشاركين', for: idOf(`${p}groupSize`), hint: 'عدد المجموعات وعدد المشاركين في كل مجموعة.', control: <>{numIn(`${p}groupSize`, { sfx: 'مشاركين في كل مجموعة', sfxW: 150, min: 1, ph: '4' })}{text(`${p}groupNote`, { ph: 'تفاصيل التقسيم (اختياري) — مثال: خلط المراحل الدراسية داخل كل مجموعة', label: 'تفاصيل تقسيم المشاركين' })}</>,
            calc: D.gs && D.pmax ? `= ${ar(D.groups(D.pmax), GROUPS)} عند الحد الأعلى${D.pmin ? ` · ${ar(D.groups(D.pmin), GROUPS)} عند الحد الأدنى` : ''}` : '', idle: 'يُحسب عدد المجموعات من عدد المشاركين وحجم المجموعة.' })}
          {field({ key: 'dur', label: 'المدة', req: 1, for: idOf(`${p}days`), hint: 'عدد الأيام × الساعات اليومية، مع إجمالي الساعات.', control: <div className="tk-pair">{numIn(`${p}days`, { sfx: 'أيام', min: 1, ph: '4' })}<span className="sep">×</span>{numIn(`${p}hours`, { sfx: 'ساعات يوميًا', sfxW: 86, step: '0.5', ph: '3', label: 'الساعات اليومية' })}</div>,
            calc: D.d && D.h ? `= ${ar(D.d * D.h, HOURS)} تدريبية إجمالًا` : '', idle: 'يُحسب إجمالي الساعات من عدد الأيام والساعات اليومية.' })}
          {field({ key: 'flex', label: 'امتداد الأيام (اختياري)', wide: 1, hint: 'إن أمكن تقديم الحقيبة على عدد أيام مختلف عن المدة أعلاه — أكثر أو أقل — مع السبب.', control: renderFlexDays() })}
          {field({ key: 'prereq', label: 'شروط الالتحاق', req: 1, wide: 1, for: idOf(`${p}prereq`), hint: 'المعرفة أو البرامج السابقة المطلوبة، أو لا يوجد.', control: text(`${p}prereq`) })}
        </div>
      </div>
      <div className="tk-panel">
        {panelHead('التكلفة')}
        <div className="tk-grid">
          {field({ key: 'cost', label: 'تكلفة المستهلكات', req: 1, wide: 1, labelId: 'tkl-cost', hint: 'التكلفة لكل مشارك أو مجموعة، والإجمالي عند الحدين الأدنى والأعلى.', control: (
            <>
              <div className="tk-pair2">
                <div><label className="tk-mini" htmlFor={idOf(`${p}costPerson`)}>لكل مشارك</label>{numIn(`${p}costPerson`, { sfx: 'ر.س', step: 'any', ph: '0' })}</div>
                <div><label className="tk-mini" htmlFor={idOf(`${p}costGroup`)}>لكل مجموعة</label>{numIn(`${p}costGroup`, { sfx: 'ر.س', step: 'any', ph: '0' })}</div>
              </div>
              <div className="tk-tiles" aria-live="polite">
                {[['الإجمالي عند الحد الأدنى', D.pmin], ['الإجمالي عند الحد الأعلى', D.pmax]].map(([l, pp]) => {
                  const v = D.cost(pp);
                  return <div className="tk-tile" key={l}><span>{l}{pp != null ? ` (${ar(pp, PEOPLE)})` : ''}</span>{v == null || (!D.cp && !D.cg) ? <b className="dim">—</b> : <b>{fmt(v)}<small>ر.س</small></b>}</div>;
                })}
                {D.cg && !D.gs ? <p className="tk-tiles-note">حدد عدد المشاركين في كل مجموعة لاحتساب تكلفة المجموعات.</p> : null}
              </div>
              <AutoArea id={idOf(`${p}costNote`)} value={val(`${p}costNote`)} disabled={locked} placeholder="تفاصيل التكلفة (اختياري) — مثال: كمية الخامة لكل نموذج وسعرها، والإجمالي للدورة" aria-label="تفاصيل التكلفة" onChange={(v) => set(`${p}costNote`, v)} />
            </>
          ) })}
          {field({ key: 'setup', label: 'تكلفة تأسيسية غير متكررة', for: idOf(`${p}setup`), hint: 'قيمة جهاز أو أداة غير متوفرة، أو لا يوجد.', control: text(`${p}setup`) })}
          {field({ key: 'other', label: 'اعتبارات أخرى', for: idOf(`${p}other`), hint: 'أي شرط مؤثر في الفئات أو المقاعد أو التنفيذ.', control: area(`${p}other`, { rows: 2 }) })}
        </div>
      </div>
      <div className="tk-panel">
        {panelHead('الإعداد والإصدار')}
        <div className="tk-grid">
          {field({ key: 'author', label: 'مُعدّ المحتوى العلمي', req: 1, for: idOf(`${p}author`), hint: 'اسم المسؤول أو فريق الإعداد.', control: text(`${p}author`) })}
          {field({ key: 'ver', label: 'رقم الإصدار وتاريخ التحديث', req: 1, for: idOf(`${p}version`), hint: 'رقم النسخة، وتاريخ آخر تحديث معتمد (اختياري).', control: <div className="tk-pair">{text(`${p}version`, { ph: '1.0', cls: 'num ver' })}{dateIn(`${p}versionDate`, 'تاريخ التحديث')}</div> })}
        </div>
      </div>
    </section>
  );

  // «امتداد الأيام»: the other day counts (chips) and why / how to convert.
  const renderFlexDays = () => {
    const f = data.card.flexDays || { enabled: false, options: [], note: '' };
    const addDay = () => {
      const n = Number(flexAdd);
      if (!Number.isInteger(n) || n < 1 || n > 60) { toast.error('اكتب عدد أيام صحيحًا (1 إلى 60)'); return; }
      if (!(f.options || []).includes(n)) update(x => { x.card.flexDays.options = [...(x.card.flexDays.options || []), n].sort((a, b) => a - b); });
      setFlexAdd('');
    };
    return (
      <div className="tk-opt">
        <label className="tk-opt-toggle">
          <input type="checkbox" checked={!!f.enabled} disabled={locked} onChange={(e) => update(x => { x.card.flexDays.enabled = e.target.checked; })} />
          <span>يمكن تقديم هذه الحقيبة على عدد أيام مختلف<small>مثال: تُقدَّم على 3 أيام أو على 5 أيام بدل المدة المحددة.</small></span>
        </label>
        {f.enabled && (
          <>
            <div className="tk-day-chips" aria-label="الأيام الممكنة">
              {(f.options || []).map(n => (
                <span className="chip" key={n}>{ar(n, DAYS)}{!locked && <button type="button" aria-label={`إزالة ${n} أيام`} onClick={() => update(x => { x.card.flexDays.options = x.card.flexDays.options.filter(v => v !== n); })}>✕</button>}</span>
              ))}
              {!locked && (
                <span className="add">
                  <input className="tk-in num" type="number" min={1} max={60} value={flexAdd} placeholder="مثال: 5" aria-label="عدد أيام آخر"
                    onChange={(e) => setFlexAdd(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addDay(); } }} />
                  <button type="button" className="tk-btn sm" onClick={addDay}>＋ أيام</button>
                </span>
              )}
            </div>
            <AutoArea id={idOf('card.flexDays.note')} value={f.note || ''} rows={2} disabled={locked} aria-label="سبب امتداد الأيام"
              placeholder="السبب وكيف تُحوَّل — مثال: على 5 أيام يُقسَّم اليوم الثالث إلى يومين للبرمجة، وعلى يومين يُدمج التصميم والتصنيع"
              onChange={(v) => update(x => { x.card.flexDays.note = v; })} />
          </>
        )}
      </div>
    );
  };

  // «منتج نهائي بأشكال مختلفة»: same content, the final product's look
  // (shape / colours) differs — a design of each possible look (2 or more).
  const addDesigns = async (files) => {
    const list = Array.from(files || []).filter(f => /^image\//.test(f.type));
    if (!list.length) { toast.error('اختر صورة بصيغة PNG أو JPG أو SVG'); return; }
    for (const f of list) {
      markBusy('designs', f.name, true);
      try {
        const small = await compressImage(f);
        const up = await uploadFile(api, kit.kitId, small, 'image');
        update(n => { n.variants.designs.push({ id: up.fileId.slice(0, 8), fileId: up.fileId, name: up.name, caption: '' }); });
      } catch (err) {
        toast.error(errorText(err, `تعذّر رفع التصميم ${f.name}`));
      } finally {
        markBusy('designs', f.name, false);
      }
    }
  };
  const renderVariants = () => {
    const v = data.variants || { enabled: false, note: '', designs: [] };
    return (
      <div className="tk-panel">
        {panelHead('أشكال المنتج النهائي (اختياري)', 'عندما تُنفَّذ الحقيبة بالمحتوى نفسه ويختلف المنتج النهائي في شكله أو ألوانه فقط.')}
        <div className="tk-opt">
          <label className="tk-opt-toggle">
            <input type="checkbox" checked={!!v.enabled} disabled={locked} onChange={(e) => update(x => { x.variants.enabled = e.target.checked; })} />
            <span>يمكن تنفيذ هذه الحقيبة بالمحتوى نفسه بمنتج نهائي مختلف الشكل<small>الاختلاف في الشكل الخارجي أو الألوان فقط. ارفع تصميمًا لكل شكل ممكن (تصميمان على الأقل) ليتضح للمدير وإدارة المشاريع.</small></span>
          </label>
          {v.enabled && (
            <>
              <div className="tk-igrid" id="tk-list-designs">
                {v.designs.map((im, i) => (
                  <figure className="tk-itile" key={im.id || im.fileId}>
                    <div className="ph"><AuthedImage api={api} url={KIT_ROUTES.mine.file(im.fileId)} alt={im.caption || `شكل ${i + 1}`} /></div>
                    <figcaption className="meta">
                      <span className="tk-mini">شكل {i + 1}</span>
                      {text(`variants.designs.${i}.caption`, { ph: 'وصف الشكل — مثال: هيكل دائري باللون الأزرق', label: `وصف الشكل ${i + 1}` })}
                    </figcaption>
                    {!locked && <button type="button" className="tk-ibtn danger over" aria-label={`حذف الشكل ${i + 1}`} title="حذف التصميم" onClick={() => { dropFile(im.fileId); removeItem('variants.designs', i); }}>🗑</button>}
                  </figure>
                ))}
                {(busy.designs || []).map(n => <div key={n} className="tk-drop" aria-busy="true"><span className="big">⏳</span><b>جارٍ رفع التصميم…</b><span>{n}</span></div>)}
                {!locked && (
                  <button type="button" className="tk-drop" onClick={() => designInput.current?.click()}
                    onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('over'); }}
                    onDragLeave={(e) => e.currentTarget.classList.remove('over')}
                    onDrop={(e) => { e.preventDefault(); e.currentTarget.classList.remove('over'); addDesigns(e.dataTransfer.files); }}>
                    <span className="big">🎨</span><b>أضف تصميم شكل نهائي</b><span>صورة لكل شكل أو لون ممكن للمنتج.</span>
                  </button>
                )}
                <input ref={designInput} type="file" accept="image/*" multiple hidden onChange={(e) => { addDesigns(e.target.files); e.target.value = ''; }} />
              </div>
              {v.designs.length < 2 && <p className="tk-hint" style={{ color: 'var(--tk-amber)' }}>⚠️ ارفع تصميمين على الأقل — لا تُرسل الحقيبة بهذا الخيار قبل ذلك.</p>}
              <AutoArea id={idOf('variants.note')} value={v.note || ''} rows={2} disabled={locked} aria-label="ملاحظات الأشكال"
                placeholder="ما الذي يختلف بين الأشكال (اختياري) — مثال: يختار المشارك لون الهيكل وشكل الغطاء، والقطع الداخلية واحدة"
                onChange={(val2) => update(x => { x.variants.note = val2; })} />
            </>
          )}
        </div>
      </div>
    );
  };

  // ── 2. outputs ──
  const renderOutputs = () => (
    <section className="tk-sec" id="tk-s2">
      {secHead('2', 'مخرجات البرنامج وتسليماته', 'ترقم جميع المخرجات، ويستخدم الوصف والصورة المرجعية لمطابقة المنفذ فعليًا بما تم اعتماده.', 'outputs')}
      <div className="tk-panel">
        {panelHead('المخرجات', 'المخرج التقني يحتاج صورة مرجعية في الأسفل.')}
        <div className="tk-items" id="tk-list-outputs">
          {!data.outputs.length && <p className="tk-empty">لا توجد مخرجات بعد.</p>}
          {data.outputs.map((o, i) => {
            const q = `outputs.${i}.`;
            return (
              <div className="tk-item" key={o.id}>
                <div className="tk-code-col"><span className="tk-code out" title="رقم المخرج">م{i + 1}</span>{isTech(o.type) && <span className="tk-tech">تقني</span>}</div>
                <div className="tk-grid g-out">
                  {field({ key: 'n', label: 'اسم المخرج', req: 1, for: idOf(`${q}name`), control: text(`${q}name`) })}
                  {field({ key: 't', label: 'النوع', req: 1, for: idOf(`${q}type`), control: (
                    <select className="tk-in" id={idOf(`${q}type`)} value={o.type} disabled={locked} onChange={(e) => set(`${q}type`, e.target.value)}>
                      <option value="">اختر النوع…</option>
                      <optgroup label="مخرجات تقنية (تتطلب صورة مرجعية)">{OUT_TYPES.filter(t => t.tech).map(t => <option key={t.v} value={t.v}>{t.v}</option>)}</optgroup>
                      <optgroup label="مخرجات أخرى">{OUT_TYPES.filter(t => !t.tech).map(t => <option key={t.v} value={t.v}>{t.v}</option>)}</optgroup>
                    </select>
                  ) })}
                  {field({ key: 'c', label: 'العدد', req: 1, for: idOf(`${q}count`), control: text(`${q}count`, { ph: 'مثال: 1 لكل مشارك' }) })}
                  {field({ key: 'o', label: 'الملكية', req: 1, for: idOf(`${q}owner`), control: select(`${q}owner`, OPT.owner) })}
                  {field({ key: 'd', label: 'الوصف المختصر', req: 1, wide: 1, for: idOf(`${q}desc`), control: area(`${q}desc`, { ph: 'شكله ووظيفته وما الذي ينفذه المشارك بنفسه' }) })}
                </div>
                {rm('outputs', i, `حذف المخرج م${i + 1}`)}
              </div>
            );
          })}
        </div>
        <div className="tk-list-foot">{addBtn('outputs', MAKE.output, 'إضافة مخرج')}</div>
      </div>
      <div className="tk-panel">
        {panelHead('قياس الأهداف عبر المخرجات', 'قياس المخرجات هو قياس الأهداف: لكل هدف تفصيلي المخرج الذي يثبت تحققه، والنتيجة المطلوبة القابلة للقياس، وطريقة إثباتها — وكل مخرج يقيس هدفًا واحدًا على الأقل. بعد كل ورشة يقيّم مسؤول إدارة المشاريع والمدير كل هدف: تحقق بالكامل أو جزئيًا أو لم يتحقق.')}
        <div style={{ '--cols': 'minmax(0,1.3fr) minmax(0,1.2fr) minmax(0,1.3fr) minmax(0,1.3fr)' }}>
          <div className="tk-rt-head"><span>الهدف التفصيلي</span><span>المخرج الذي يثبته</span><span>النتيجة المطلوبة</span><span>كيف نثبت تحققه؟</span></div>
          <div className="tk-rt-body" id="tk-list-measures">
            {c.objectives.map((o, oi) => {
              const i = data.measures.findIndex(m => m.objectiveId === o.id);
              const m = data.measures[i];
              if (!m) return null;
              const q = `measures.${i}.`;
              return (
                <div className="tk-rt-row" key={m.id}>
                  <div className="tk-cell"><span className="tk-cell-lbl">الهدف التفصيلي</span><p className="tk-mobj"><span className="tk-code">ه{oi + 1}</span>{has(o.text) ? o.text : <i>اكتب الهدف في بطاقة البرنامج أولًا</i>}</p></div>
                  <div className="tk-cell"><span className="tk-cell-lbl">المخرج الذي يثبته</span>
                    <div className="tk-picker" id={idOf(`${q}outputIds`)} role="group" aria-label={`المخرجات التي تثبت ه${oi + 1}`}>
                      {!data.outputs.length && <span className="tk-muted-s">أضف المخرجات أعلاه أولًا.</span>}
                      {data.outputs.map((x, j) => (
                        <button key={x.id} type="button" className="tk-pk out" aria-pressed={m.outputIds.includes(x.id)} title={x.name || ''} disabled={locked} onClick={() => toggleIn(`${q}outputIds`, x.id)}>
                          <b>م{j + 1}</b>{x.name && <span className="t">{x.name}</span>}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="tk-cell"><span className="tk-cell-lbl">النتيجة المطلوبة</span>{area(`${q}result`, { label: `النتيجة المطلوبة لـ ه${oi + 1}`, ph: 'ما يجب أن يظهر في المخرج — مثال: يعمل النموذج 20 لفة متصلة دون خروج أي قطعة' })}</div>
                  <div className="tk-cell"><span className="tk-cell-lbl">كيف نثبت تحققه؟</span>{area(`${q}proof`, { label: `كيف نثبت تحقق ه${oi + 1}`, ph: 'مثال: تشغيل أمام المدرب وتسجيل النتيجة في بطاقة الفريق' })}</div>
                </div>
              );
            })}
          </div>
        </div>
        {renderLegacyMeasures()}
      </div>
      <div className="tk-panel">
        {panelHead('الصور المرجعية للمخرجات التقنية', 'تُصغَّر الصور تلقائيًا وتُحفظ مع الحقيبة.')}
        <div className="tk-igrid" id="tk-list-images">
          {data.images.map((im, i) => (
            <figure className="tk-itile" key={im.id}>
              <div className="ph"><AuthedImage api={api} url={KIT_ROUTES.mine.file(im.fileId)} alt={im.caption || 'صورة مرجعية'} /></div>
              <figcaption className="meta">
                <div><label className="tk-mini" htmlFor={idOf(`images.${i}.outputId`)}>رقم المخرج</label>{outputSelect(`images.${i}.outputId`)}</div>
                {text(`images.${i}.caption`, { ph: 'وصف قصير للصورة', label: 'وصف الصورة' })}
              </figcaption>
              {!locked && <button type="button" className="tk-ibtn danger over" aria-label="حذف الصورة" title="حذف الصورة" onClick={() => { dropFile(im.fileId); removeItem('images', i); }}>🗑</button>}
            </figure>
          ))}
          {(busy.images || []).map(n => <div key={n} className="tk-drop" aria-busy="true"><span className="big">⏳</span><b>جارٍ رفع الصورة…</b><span>{n}</span></div>)}
          {!locked && (
            <button type="button" className="tk-drop" onClick={() => imgInput.current?.click()}
              onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('over'); }}
              onDragLeave={(e) => e.currentTarget.classList.remove('over')}
              onDrop={(e) => { e.preventDefault(); e.currentTarget.classList.remove('over'); addImages(e.dataTransfer.files); }}>
              <span className="big">🖼</span><b>أضف صورة مرجعية</b><span>اسحب الصورة إلى هنا أو اضغط للاختيار. PNG أو JPG أو SVG.</span>
            </button>
          )}
          <input ref={imgInput} type="file" accept="image/*" multiple hidden onChange={(e) => { addImages(e.target.files); e.target.value = ''; }} />
        </div>
      </div>
      {renderVariants()}
    </section>
  );

  // ── 3. plan ──
  const picker = (kind, i) => {
    const isObj = kind === 'obj';
    const list = isObj ? c.objectives : data.outputs;
    const sel = data.plan[i][isObj ? 'objectives' : 'outputs'];
    if (!list.length) return <span className="tk-muted-s">{isObj ? 'أضف أهداف البرنامج في بطاقة البرنامج أولًا.' : 'أضف المخرجات في القسم 2 أولًا.'}</span>;
    return list.map((x, j) => {
      const t = isObj ? String(x.text || '').replace(/^أن\s+/, '') : x.name;
      return (
        <button key={x.id} type="button" className={`tk-pk ${kind}`} aria-pressed={sel.includes(x.id)} title={(isObj ? x.text : x.name) || ''}
          disabled={locked} onClick={() => toggleIn(`plan.${i}.${isObj ? 'objectives' : 'outputs'}`, x.id)}>
          <b>{isObj ? 'ه' : 'م'}{j + 1}</b>{t && <span className="t">{t}</span>}
        </button>
      );
    });
  };
  // ── 3b. teaching aids ──
  const aidSelect = (path) => (
    <select className="tk-in" id={idOf(path)} value={val(path)} disabled={locked} onChange={(e) => set(path, e.target.value)}>
      <option value="">اختر الوسيلة أو الأسلوب…</option>
      {AID_CATS.map(g => <optgroup key={g.v} label={g.l}>{g.kinds.map(k => <option key={k} value={k}>{k}</option>)}</optgroup>)}
    </select>
  );
  const aidPicker = (i) => {
    if (!c.objectives.some(o => has(o.text))) return <span className="tk-muted-s">أضف أهداف البرنامج في بطاقة البرنامج أولًا.</span>;
    const sel = data.aids[i].objectives;
    return c.objectives.map((x, j) => (has(x.text) ? (
      <button key={x.id} type="button" className="tk-pk obj" aria-pressed={sel.includes(x.id)} title={x.text || ''}
        disabled={locked} onClick={() => toggleIn(`aids.${i}.objectives`, x.id)}>
        <b>ه{j + 1}</b><span className="t">{String(x.text || '').replace(/^أن\s+/, '')}</span>
      </button>
    ) : null));
  };
  const renderAids = () => {
    const served = new Set(data.aids.flatMap(a => a.objectives));
    const unserved = c.objectives.map((o, j) => (has(o.text) && !served.has(o.id) ? `ه${j + 1}` : null)).filter(Boolean);
    const cats = new Set(data.aids.filter(a => has(a.kind)).map(a => catOf(a.kind)).filter(v => v !== 'other'));
    return (
      <div className="tk-panel tk-aids" id="tk-list-aids">
        {panelHead('الوسائل التعليمية وأساليب التقديم', 'ما الوسائل التي ستستخدمها في تقديم هذه الحقيبة؟ وسيلتان على الأقل، ولكل وسيلة كيف ومتى تُستخدم والأهداف التي تخدمها. بعد كل ورشة تُقدَّم من الحقيبة يتحقق مسؤول إدارة المشاريع والمدير من استخدامها ضمن تقييم الورشة.')}
        {!data.aids.length && <p className="tk-empty">لم تُضف وسائل تعليمية بعد — نوّع بين العرض والتطبيق العملي والتعلم النشط.</p>}
        <div className="tk-days">
          {data.aids.map((a, i) => {
            const q = `aids.${i}.`;
            return (
              <article className="tk-day tk-aid" id={`tk-aid-${a.id}`} key={a.id}>
                <header className="tk-day-head">
                  <h3 className="tk-day-n">الوسيلة<b>و{i + 1}</b>{has(a.kind) && <small className="tk-aid-cat">{CAT_AR[catOf(a.kind)]}</small>}</h3>
                  {rm('aids', i, `حذف الوسيلة ${i + 1}`)}
                </header>
                <div className="tk-day-body tk-grid">
                  {field({ key: 'k', label: 'الوسيلة أو أسلوب التقديم', req: 1, for: idOf(`${q}kind`), control: aidSelect(`${q}kind`) })}
                  {field({ key: 'n', label: a.kind === OTHER_KIND ? 'اسم الوسيلة' : 'اسمها أو وصفها المحدد (اختياري)', req: a.kind === OTHER_KIND, for: idOf(`${q}name`), control: text(`${q}name`, { ph: 'مثال: فيديو «كيف يعمل حساس الحرارة» — 3 دقائق' }) })}
                  {field({ key: 'u', label: 'كيف ومتى تُستخدم؟', req: 1, wide: 1, for: idOf(`${q}use`), control: area(`${q}use`, { rows: 2, ph: 'مثال: اليوم الأول قبل التطبيق — أعرض خطوات التوصيل، ثم يطبقها المتدربون في مجموعات وأتابعهم بقائمة تحقق' }) })}
                  {field({ key: 'o', label: 'الأهداف التي تخدمها', req: 1, wide: 1, labelId: `tkl-ao-${i}`, control: <div className="tk-picker" role="group" aria-labelledby={`tkl-ao-${i}`}>{aidPicker(i)}</div> })}
                </div>
              </article>
            );
          })}
        </div>
        <div className="tk-list-foot">
          {addBtn('aids', MAKE.aid, 'إضافة وسيلة تعليمية')}
          {data.aids.length > 0 && <span className="tk-muted-s">أساليب التعلم المستخدمة: {cats.size} من 5{unserved.length ? ` · أهداف لا تخدمها وسيلة بعد: ${unserved.join('، ')}` : ' · كل الأهداف تخدمها وسيلة'}</span>}
        </div>
      </div>
    );
  };
  const renderPlan = () => (
    <section className="tk-sec" id="tk-s3">
      {secHead('3', 'خطة تنفيذ البرنامج', 'تذكر الأهداف والمخرجات بالرقم أو الاسم المعتمد في بطاقة البرنامج، دون إعادة وصفها كاملًا.', 'plan')}
      <div className="tk-days" id="tk-list-plan">
        {!data.plan.length && <p className="tk-empty">لا توجد أيام في الخطة بعد.</p>}
        {data.plan.map((d, i) => {
          const q = `plan.${i}.`;
          return (
            <article className="tk-day" id={`tk-day-${d.id}`} key={d.id}>
              <header className="tk-day-head"><h3 className="tk-day-n">اليوم<b>{i + 1}</b></h3>{rm('plan', i, `حذف اليوم ${i + 1}`)}</header>
              <div className="tk-day-body tk-grid">
                {field({ key: 'l', label: 'ماذا سنتعلم اليوم؟', req: 1, wide: 1, for: idOf(`${q}learn`), control: area(`${q}learn`) })}
                {field({ key: 't', label: 'المحاور', req: 1, wide: 1, for: idOf(`${q}topics`), control: area(`${q}topics`, { rows: 2, ph: 'افصل بين المحاور بفاصلة' }) })}
                {field({ key: 'o', label: 'الأهداف المرتبطة', req: 1, labelId: `tkl-po-${i}`, control: <div className="tk-picker" role="group" aria-labelledby={`tkl-po-${i}`}>{picker('obj', i)}</div> })}
                {field({ key: 'u', label: 'المخرجات المرتبطة', req: 1, labelId: `tkl-pu-${i}`, control: <div className="tk-picker" role="group" aria-labelledby={`tkl-pu-${i}`}>{picker('out', i)}</div> })}
                {field({ key: 'e', label: 'التنفيذ والمدة', req: 1, for: idOf(`${q}execution`), control: area(`${q}execution`, { ph: 'مثال: فردي · 3 ساعات (ساعة شرح وساعتان تطبيق)' }) })}
                {field({ key: 'v', label: 'التحقق', req: 1, for: idOf(`${q}verify`), control: area(`${q}verify`, { ph: 'كيف نتأكد أن المشارك حقق هدف اليوم؟' }) })}
              </div>
            </article>
          );
        })}
      </div>
      <div className="tk-list-foot" style={{ marginTop: 0 }}>
        {addBtn('plan', MAKE.day, 'إضافة يوم')}
        {D.d ? <span className="tk-muted-s">مدة البرنامج في البطاقة: {ar(D.d, DAYS)} · في الخطة: {ar(data.plan.length, DAYS)}</span> : null}
      </div>
      {renderAids()}
    </section>
  );

  // ── 4. resources ──
  const renderResources = () => (
    <section className="tk-sec" id="tk-s4">
      {secHead('4', 'الاحتياجات والموارد', 'الموارد البشرية والمادية ومتطلبات الجاهزية قبل التنفيذ.', 'resources')}
      <div className="tk-panel">
        {panelHead('الموارد البشرية')}
        <div style={{ '--cols': 'minmax(0,.9fr) 84px minmax(0,1.6fr) minmax(0,1.6fr) 36px' }}>
          <div className="tk-rt-head"><span>المورد البشري</span><span>العدد</span><span>الخبرة أو الشروط المطلوبة</span><span>المهام</span><span /></div>
          <div className="tk-rt-body">
            {data.staff.map((s, i) => {
              const q = `staff.${i}.`;
              return (
                <div className="tk-rt-row" key={s.id}>
                  <div className="tk-cell half"><span className="tk-cell-lbl">المورد البشري</span>{s.fixed ? <span className="tk-role">{s.role}</span> : text(`${q}role`, { ph: 'اسم الدور', label: 'المورد البشري' })}</div>
                  <div className="tk-cell half"><span className="tk-cell-lbl">العدد</span>{numIn(`${q}count`, { label: `العدد: ${s.role || 'الدور'}`, ph: '0' })}</div>
                  <div className="tk-cell"><span className="tk-cell-lbl">الخبرة أو الشروط المطلوبة</span>{area(`${q}expertise`, { label: 'الخبرة أو الشروط المطلوبة' })}</div>
                  <div className="tk-cell"><span className="tk-cell-lbl">المهام</span>{area(`${q}tasks`, { label: 'المهام' })}</div>
                  <div className="tk-cell act">{!s.fixed && rm('staff', i, 'حذف الدور')}</div>
                </div>
              );
            })}
          </div>
        </div>
        <div className="tk-list-foot">{addBtn('staff', MAKE.staff, 'إضافة دور')}</div>
      </div>
      <div className="tk-panel">
        {panelHead('الاحتياجات المادية والتقنية', D.pmax != null ? `تُحسب الكميات على الحد الأعلى: ${ar(D.pmax, PEOPLE)}${D.gmax ? ` في ${ar(D.gmax, GROUPS)}` : ''}` : 'حدد الحد الأعلى للمشاركين في بطاقة البرنامج لحساب الكميات.')}
        <p className="tk-hint" style={{ margin: '-8px 0 14px' }}>المواد والمستهلكات والأجهزة والأدوات والقطع والبرامج والتراخيص.</p>
        <div style={{ '--cols': 'minmax(0,1.3fr) minmax(0,1.5fr) minmax(0,.8fr) minmax(0,1.7fr) minmax(0,.8fr) minmax(0,1.1fr) 36px' }}>
          <div className="tk-rt-head"><span>الاحتياج</span><span>المواصفات</span><span>الوحدة</span><span>الكمية للفرد/المجموعة</span><span>الكمية الإجمالية</span><span>ملاحظات</span><span /></div>
          <div className="tk-rt-body" id="tk-list-needs">
            {!data.needs.length && <p className="tk-empty">لا توجد احتياجات بعد.</p>}
            {data.needs.map((x, i) => {
              const q = `needs.${i}.`;
              const t = D.needTotal(x);
              return (
                <div className="tk-rt-row" key={x.id}>
                  <div className="tk-cell"><span className="tk-cell-lbl">الاحتياج</span>{area(`${q}item`, { label: 'الاحتياج' })}</div>
                  <div className="tk-cell"><span className="tk-cell-lbl">المواصفات</span>{area(`${q}specs`, { label: 'المواصفات' })}</div>
                  <div className="tk-cell half"><span className="tk-cell-lbl">الوحدة</span>{text(`${q}unit`, { list: 'tk-dl-units', label: 'الوحدة' })}</div>
                  <div className="tk-cell half"><span className="tk-cell-lbl">الكمية للفرد/المجموعة</span><div className="tk-qb">{numIn(`${q}qty`, { step: 'any', label: 'الكمية' })}{select(`${q}basis`, OPT.basis, { ph: null, label: 'أساس الحساب' })}</div></div>
                  <div className="tk-cell half"><span className="tk-cell-lbl">الكمية الإجمالية</span><output className="tk-total">{t == null ? <span className="dim">—</span> : <>{fmt(t)}{x.unit && <small>{x.unit}</small>}</>}</output></div>
                  <div className="tk-cell half"><span className="tk-cell-lbl">ملاحظات</span>{area(`${q}notes`, { label: 'ملاحظات' })}</div>
                  <div className="tk-cell act">{rm('needs', i, 'حذف الاحتياج')}</div>
                </div>
              );
            })}
          </div>
        </div>
        <div className="tk-list-foot">{addBtn('needs', MAKE.need, 'إضافة احتياج')}</div>
      </div>
      <div className="tk-panel">
        {panelHead('متطلبات الجاهزية قبل التنفيذ')}
        <div style={{ '--cols': 'minmax(0,.8fr) minmax(0,2.2fr) minmax(0,1fr)' }}>
          <div className="tk-rt-head"><span>بند الجاهزية</span><span>ما يجب تجهيزه أو التحقق منه</span><span>المدة اللازمة قبل التنفيذ</span></div>
          <div className="tk-rt-body">
            {data.readiness.map((r, i) => (
              <div className="tk-rt-row" key={r.label}>
                <div className="tk-cell"><span className="tk-role">{r.label}</span></div>
                <div className="tk-cell"><span className="tk-cell-lbl">ما يجب تجهيزه أو التحقق منه</span>{area(`readiness.${i}.prepare`, { label: `ما يجب تجهيزه: ${r.label}` })}</div>
                <div className="tk-cell"><span className="tk-cell-lbl">المدة اللازمة قبل التنفيذ</span>{text(`readiness.${i}.lead`, { list: 'tk-dl-lead', ph: 'مثال: أسبوع', label: `المدة اللازمة قبل التنفيذ: ${r.label}` })}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );

  // ── 5. attachments ──
  // Seven attachments are forms filled here (kitForms.js); the
  // presentation and the technical files are uploads.
  const renderAttachments = () => (
    <section className="tk-sec" id="tk-s5">
      {secHead('5', 'مرفقات الحقيبة', 'عبّئ نموذج كل مرفق هنا مباشرة — يُحفظ مع الحقيبة ويصل إلى المراجعين، ويُطبع مستندًا مستقلًا. العرض التقديمي وملفات المخرجات التقنية تُرفع كملفات. ويمكن أن يكون محتوى المرفق رابطًا أونلاين (Google Drive، OneDrive، Canva، YouTube…): يتحقق النظام أنه يفتح لكل من لديه الرابط، فيُعتمد ضمن المرفقات. نموذج المالية ونموذج التصميم الإعلامي مطلوبان قبل الإرسال ويُعتمدان مع الحقيبة.', 'attachments')}
      <div className="tk-panel">
        {data.attachments.map((a, i) => {
          const key = FORM_OF[a.label];
          const r = key ? analyzeForm(key, data) : null;
          const viaLink = attLinked(a) && !(key && FORM_META[key].ext);
          const done = r ? (!r.issues.length || viaLink) : (a.files.length > 0 || viaLink);
          const dft = linkDraft[i] || {};
          return (
          <div className={`tk-att${key ? ' tkf-att' : ''}`} id={`tk-att-${i}`} key={a.label}>
            <div className="tk-att-name"><span className={`tk-dot ${done ? 'ok' : ''}`}>✓</span><span>{a.label}{key && <small className="tkf-att-kind">{FORM_META[key].ext ? 'نموذج مطلوب · يُستخدم عند إطلاق ورشة' : 'نموذج في النظام'}</small>}</span></div>
            <p className="tk-att-inc">{ATTACH_DESC[a.label]}</p>
            <div className="tk-files">
              {key && (
                <div className="tkf-att-status">
                  <span className={`tk-pill ${done ? 'mint' : r.started ? 'amber' : 'muted'}`}>{done ? (!r.issues.length ? 'مكتمل' : '🔗 مكتمل عبر رابط أونلاين') : r.started ? `${r.pct}% · ${ar(r.issues.length, NOTES)}` : 'لم يُعبأ بعد'}</span>
                  <button type="button" className={`tk-btn sm ${!locked && !done ? 'primary' : ''}`} onClick={() => { setFormFocus(null); openForm(key); }}>
                    {locked ? '👁 عرض النموذج' : r.started ? '✎ متابعة التعبئة' : '✎ تعبئة النموذج'}
                  </button>
                  {r.started && <button type="button" className="tk-btn sm ghost" onClick={() => printPart(key, FORM_META[key].test ? 'participant' : null)} title="معاينة النموذج للطباعة" aria-label={`طباعة ${a.label}`}>🖨</button>}
                </div>
              )}
              {key && (a.files.length > 0 || !locked) && <span className="tk-mini" style={{ margin: 0 }}>ملفات داعمة (اختياري)</span>}
              {a.files.map((f, j) => (
                <div className="tk-file" key={f.fileId}>
                  <span aria-hidden="true">📎</span>
                  <span className="name" title={f.name}>{f.name}</span>
                  <span className="size">{f.size ? humanSize(f.size) : ''}</span>
                  <button type="button" className="tk-ibtn" title="تنزيل" aria-label={`تنزيل ${f.name}`} onClick={() => download(f)}>⬇</button>
                  {!locked && <button type="button" className="tk-ibtn danger" title="حذف" aria-label={`حذف ${f.name}`} onClick={() => { dropFile(f.fileId); update(n => { n.attachments[i].files.splice(j, 1); }); }}>🗑</button>}
                </div>
              ))}
              {(busy[`att${i}`] || []).map(n => <div className="tk-file busy" key={n}><span>⏳</span><span className="name">{n}</span><span className="size">جارٍ الرفع…</span></div>)}
              {a.links.map((l, j) => (
                <div className={`tk-file tk-link${l.ok ? '' : ' bad'}`} key={l.id}>
                  <span aria-hidden="true">🔗</span>
                  <a className="name" href={/^https?:\/\//i.test(l.url) ? l.url : undefined} target="_blank" rel="noopener noreferrer" title={l.url}>{l.title || l.url}</a>
                  <span className={`tk-pill ${l.ok ? 'mint' : 'red'}`} title={l.checkedAt ? `آخر تحقق ${fmtDay(l.checkedAt)}` : ''}>{l.ok ? '✓ تم التحقق' : '✕ لا يعمل'}</span>
                  {!locked && <button type="button" className="tk-ibtn" title="إعادة التحقق" aria-label={`إعادة التحقق من ${l.title || l.url}`} onClick={() => recheck(i, j)}>↻</button>}
                  {!locked && <button type="button" className="tk-ibtn danger" title="حذف" aria-label={`حذف ${l.title || l.url}`} onClick={() => update(n => { n.attachments[i].links.splice(j, 1); })}>🗑</button>}
                </div>
              ))}
              {!locked && dft.open && (
                <div className="tk-linkadd">
                  <input className="tk-in" dir="ltr" type="url" inputMode="url" placeholder="https://drive.google.com/…" value={dft.url || ''} aria-label={`رابط ${a.label}`} autoFocus
                    onChange={(e) => setDraft(i, { url: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLink(i); } }} />
                  <input className="tk-in" placeholder="وصف الرابط (اختياري)" value={dft.title || ''} aria-label={`وصف رابط ${a.label}`} maxLength={200} onChange={(e) => setDraft(i, { title: e.target.value })} />
                  <button type="button" className="tk-btn sm primary" disabled={dft.busy} onClick={() => addLink(i)}>{dft.busy ? 'جارٍ التحقق…' : '✓ تحقق وأضف'}</button>
                  <button type="button" className="tk-btn sm ghost" disabled={dft.busy} onClick={() => setLinkDraft(d => ({ ...d, [i]: { open: false } }))}>إلغاء</button>
                  <small className="tk-hint">اجعل الرابط متاحًا «لكل من لديه الرابط» — يتحقق النظام أنه يفتح دون تسجيل دخول.</small>
                </div>
              )}
              {!locked && (
                <div className="tk-att-adds">
                  <label className="tk-up">
                    ⬆ {key ? 'إرفاق ملف داعم' : a.files.length ? 'إضافة ملف آخر' : 'رفع الملف'}
                    <input type="file" multiple hidden onChange={(e) => { addAttachments(i, e.target.files); e.target.value = ''; }} />
                  </label>
                  {!dft.open && <button type="button" className="tk-up" onClick={() => setDraft(i, { open: true })}>🔗 {a.links.length ? 'إضافة رابط آخر' : 'المحتوى رابط أونلاين'}</button>}
                </div>
              )}
              <AutoArea value={a.note} disabled={locked} placeholder="ملاحظة (اختياري)" aria-label={`ملاحظة ${a.label}`} onChange={(v) => set(`attachments.${i}.note`, v)} />
            </div>
          </div>
          );
        })}
      </div>
    </section>
  );

  // ── 6. approval + certificate ──
  const lastV = (kit.versions || [])[(kit.versions || []).length - 1];
  const flowRow = (label, who, decision, at) => (
    <div className="tk-flow-row">
      <div><b>{label}</b><small>{who}</small></div>
      {decision === 'approved' ? <span className="tk-pill mint">✓ معتمد · {fmtDay(at)}</span>
        : decision === 'returned' ? <span className="tk-pill red">↩ أُعيدت للتعديل</span>
          : <span className="tk-pill muted">بانتظار المراجعة</span>}
    </div>
  );
  const renderApproval = () => (
    <section className="tk-sec" id="tk-s6">
      {secHead('6', 'المراجعة العلمية والاعتماد', 'يُعتمد إلكترونيًا بالاسم والتاريخ عند موافقة مسؤول إدارة المشاريع ثم المدير.', 'approval')}
      <div className="tk-panel">
        <div className="tk-flow">
          {flowRow('المراجعة العلمية والتقنية', lastV?.pmName || kit.pm || 'مسؤول إدارة المشاريع', lastV?.pmDecision, lastV?.pmAt)}
          {flowRow('اعتماد الحقيبة', lastV?.managerName || 'المدير', lastV?.managerDecision, lastV?.managerAt)}
        </div>
      </div>
      <div className="tk-panel">
        <div className="tk-grid">
          {field({ key: 'ct', label: 'نوع الشهادة', req: 1, wide: 1, labelId: 'tkl-cert', hint: 'ارتباطها بمعايير القياس التابعة للحقيبة واستحقاقها ونوعها، مثل: شهادة حضور أو شهادة اجتياز أو شهادة تميز.', control: seg('cert.type', OPT.cert, 'tkl-cert') })}
          {field({ key: 'cc', label: 'معايير استحقاق الشهادة', req: 1, wide: 1, for: idOf('cert.criteria'), control: area('cert.criteria', { rows: 2, ph: 'مثال: حضور 75٪ من الساعات واجتياز المخرج م3 في العرض النهائي' }) })}
        </div>
      </div>
    </section>
  );

  // ── 7. completion ──
  const issuesList = (list, key) => {
    if (!list.length) return null;
    const open = expanded.has(key);
    const shown = open ? list : list.slice(0, 5);
    return (
      <div className="tk-issues">
        {shown.map((x, i) => <button type="button" key={i} className="tk-issue" onClick={() => goto(x.target)}>{x.text}</button>)}
        {list.length > 5 && <button type="button" className="tk-more" onClick={() => setExpanded(s => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; })}>{open ? 'عرض أقل' : `عرض الكل (${list.length})`}</button>}
      </div>
    );
  };
  const renderDone = () => {
    const others = A.issues.filter(x => ['resources', 'approval'].includes(x.group));
    return (
      <section className="tk-sec" id="tk-s7">
        {secHead('7', 'اكتمال الحقيبة', 'تُفحص البنود آليًا من بيانات الحقيبة، ويبقى التأكيد النهائي لمُعدّ الحقيبة.', 'done')}
        <div className="tk-panel">
          <div className="tk-done-top">
            <b className="tk-big">{A.pct}%</b>
            <div><div className="tk-meter lg"><i style={{ width: `${A.pct}%` }} /></div><p className="tk-done-sum">{A.issues.length ? `عدد الملاحظات المتبقية: ${A.issues.length}. اضغط أي ملاحظة للانتقال إلى موضعها.` : 'اكتملت جميع البنود القابلة للفحص.'}</p></div>
          </div>
          <ol className="tk-checks">
            {CHECKS.map((k, i) => {
              const list = A.issues.filter(x => k.g.includes(x.group));
              const manOk = k.manual ? !!data.manual[k.manual] : true;
              const ok = !list.length && manOk;
              return (
                <li key={k.t} className={`tk-ck ${ok ? 'ok' : ''}`}>
                  <span className="tk-box">✓</span>
                  <div>
                    <div className="tk-ck-t">{k.t}</div>
                    <div className="tk-ck-sub">{k.g.length ? (k.manual ? 'فحص تلقائي وتأكيد من مُعدّ الحقيبة' : 'فحص تلقائي') : 'تأكيد من مُعدّ الحقيبة'}</div>
                    {k.manual && (
                      <label className="tk-manual">
                        <input type="checkbox" checked={!!data.manual[k.manual]} disabled={locked} onChange={(e) => set(`manual.${k.manual}`, e.target.checked)} />
                        <span>{k.ml}</span>
                      </label>
                    )}
                    {issuesList(list, `ck${i}`)}
                  </div>
                  <span className={`tk-pill ${ok ? 'mint' : list.length ? 'amber' : 'muted'}`}>{ok ? 'تم' : list.length ? ar(list.length, NOTES) : 'بانتظار التأكيد'}</span>
                </li>
              );
            })}
          </ol>
          {others.length > 0 && <div className="tk-others"><h4>ملاحظات أخرى في الحقيبة</h4>{issuesList(others, 'others')}</div>}
        </div>
      </section>
    );
  };

  // ── chrome ──
  const ringFor = (key) => {
    if (key === 'done') return A.pct;
    const s = A.sec[key] || { done: 0, total: 0 };
    return s.total ? Math.floor((s.done / s.total) * 100) : 100;
  };
  const amin = c.ageMin; const amax = c.ageMax;
  const chips = [c.type, c.level ? `${c.level}${has(c.sublevel) ? ` ${c.sublevel}` : ''}` : '', D.d && D.h ? `${ar(D.d, DAYS)} × ${ar(D.h, HOURS)}` : '',
    has(amin) && has(amax) ? `من ${amin} إلى ${amax} سنة` : '', c.delivery, c.language].filter(Boolean);
  // A withdrawn approval shows its own note (WithdrawalNote) instead.
  const withdrawn = kit.status === 'returned' && kit.withdrawal && !kit.withdrawal.resentAt;
  const returnedFrom = kit.status === 'returned' && lastV && !withdrawn ? (kit.returnedBy === 'manager'
    ? { who: lastV.managerName || 'المدير', at: lastV.managerAt, text: lastV.managerComment }
    : { who: lastV.pmName || 'مسؤول إدارة المشاريع', at: lastV.pmAt, text: lastV.pmComment }) : null;
  const saveText = save.state === 'pending' ? 'جارٍ الحفظ…' : save.state === 'error' ? (save.msg || 'تعذّر الحفظ') : save.state === 'ok' ? `محفوظ · ${save.at?.toLocaleTimeString('ar-SA-u-nu-latn', { hour: 'numeric', minute: '2-digit' })}` : 'التعديلات تُحفظ تلقائيًا';

  return (
    <Portal target={portalTarget}>
      <div ref={scrollRef} className={`tk tk-overlay ${hints ? '' : 'no-hints'}`} data-theme={theme} dir="rtl" lang="ar">
        <header className="tk-top">
          <button type="button" className="tk-btn ghost" onClick={close}>→ <span className="hide-sm">الحقائب</span></button>
          <div className="tk-top-title"><b>{c.name || 'حقيبة تدريبية جديدة'}</b><span className="mono">{fmtKitNo(kit)}</span></div>
          <span className="tk-sp" />
          <span className={`tk-save ${save.state === 'pending' ? 'pending' : save.state === 'error' ? 'err' : ''}`} role="status"><i aria-hidden="true" /><span className="hide-sm">{saveText}</span></span>
          {(kit.versions || []).length > 0 && <button type="button" className="tk-btn" onClick={() => setHistoryOpen(true)}>🕘 <span className="hide-sm">السجل</span></button>}
          {aiOn && !locked && <button type="button" className="tk-btn ai" onClick={() => excelInput.current?.click()} title="استيراد بيانات الحقيبة من ملف Excel بالذكاء الاصطناعي">📥 <span className="hide-sm">استيراد من Excel</span></button>}
          {aiOn && <button type="button" className={`tk-btn ai${chatOpen ? ' on' : ''}`} onClick={() => setChatOpen(v => !v)} aria-pressed={chatOpen}>🤖 <span className="hide-sm">المساعد</span></button>}
          <button type="button" className="tk-btn" onClick={preview} title="معاينة الحقيبة كمستند وطباعتها">🖨 <span className="hide-sm">معاينة</span></button>
          {!locked && <button type="button" className="tk-btn primary" onClick={() => setSubmitOpen(true)}>📨 <span className="hide-sm">{liveEdit ? 'إرسال التعديلات' : resubmission ? 'إعادة الإرسال' : 'إرسال للمراجعة'}</span></button>}
        </header>

        <section className="tk-band" aria-label="ملخص الحقيبة">
          <div className="tk-band-in">
            <div>
              <p className="tk-eyebrow"><span>{CATEGORY_LABEL[c.category] || 'الحقيبة التدريبية'} · {fmtKitNo(kit)}{kit.levelNo ? ` · 🧩 ${levelText(kit)}` : ''}</span></p>
              <h1 className={c.name ? '' : 'empty'}>{c.name || 'برنامج تدريبي بلا اسم'}</h1>
              {has(c.marketingName) && <p className="tk-band-desc">المسمى التسويقي: <b>{c.marketingName}</b></p>}
              {has(c.description) && <p className="tk-band-desc">{c.description}</p>}
              {chips.length > 0 && <ul className="tk-chips">{chips.map(t => <li key={t}>{t}</li>)}</ul>}
            </div>
            <dl className="tk-tblock">
              <div><dt>رقم الإصدار</dt><dd className="mono">{has(c.version) ? c.version : '—'}</dd></div>
              <div><dt>الحالة</dt><dd>{statusOf(kit).label}</dd></div>
              <div className="span"><dt>إصدارات مُرسلة</dt><dd>{kit.currentVersion ? `${kit.currentVersion} — آخرها ${fmtDay(kit.submittedAt)}` : 'لم تُرسل بعد'}</dd></div>
              <div className="span"><dt>اكتمال الحقيبة</dt><dd className="tk-pct"><span className="mono">{A.pct}%</span><span className="tk-meter"><i style={{ width: `${A.pct}%` }} /></span></dd></div>
            </dl>
          </div>
        </section>

        {Array.isArray(kit.levels) && kit.levels.length > 0 && (
          <div className="tk-wrap" style={{ paddingTop: 12 }}>
            <LevelsStrip levels={kit.levels.map(l => (l.current ? { ...l, levelTopic: lvl.topic, levelName: lvl.name } : l))}
              onOpen={onOpenLevel ? (l) => { persist().catch(() => {}).finally(() => onOpenLevel(l)); } : undefined}
              onAdd={onAddLevel ? () => { persist().catch(() => {}).finally(() => onAddLevel(kit)); } : undefined} />
            {!locked && kit.levelNo > 0 && (
              <div className="tk-lvl-edit">
                <label htmlFor="tk-lvl-topic">مجال المستوى {kit.levelNo}</label>
                <select id="tk-lvl-topic" className="tk-in" value={lvl.topic} onChange={(e) => saveLevel({ ...lvl, topic: e.target.value })}>
                  {LEVEL_TOPICS.map(t => <option key={t.v} value={t.v}>{t.icon} {t.l}</option>)}
                </select>
                <input className="tk-in" value={lvl.name} maxLength={150} aria-label="اسم المستوى"
                  placeholder={lvl.topic === 'other' ? 'اسم المستوى (مطلوب)' : 'اسم مختصر (اختياري)'}
                  onChange={(e) => setLvl({ ...lvl, name: e.target.value })}
                  onBlur={() => { if (lvl.name !== (kit.levelName || '')) saveLevel(lvl); }} />
              </div>
            )}
          </div>
        )}

        {(returnedFrom || withdrawn || locked || liveEdit || kit.activityNote || data.example || (aiOn && A.pct < 25)) && (
          <div className="tk-wrap" style={{ display: 'grid', gap: 10 }}>
            {aiOn && !locked && !data.example && A.pct < 25 && (
              <div className="tk-note cyan">
                <span className="tk-note-ico">📥</span>
                <div style={{ flex: 1 }}>
                  <b>حقيبتك مكتوبة في ملف Excel؟</b>
                  استوردها وسيقرأ الذكاء الاصطناعي الملف ويوزّع محتواه على حقول الحقيبة (البطاقة والأهداف والمخرجات والخطة والاحتياجات والنماذج). تراجع ما سيُضاف قبل تطبيقه، ولا يُغيَّر ما كتبته.
                </div>
                <button type="button" className="tk-btn sm ai" onClick={() => excelInput.current?.click()}>📥 اختيار ملف Excel</button>
              </div>
            )}
            {data.example && !locked && (
              <div className="tk-note cyan">
                <span className="tk-note-ico">📖</span>
                <div style={{ flex: 1 }}>
                  <b>هذه حقيبة مثال مكتملة — «تعلّم الحركة الميكانيكية»</b>
                  تعرض طريقة تعبئة كل قسم والربط بين الأهداف (ه) والمخرجات (م) وأيام الخطة. يمكنك التعديل عليها وإرسالها للمراجعة لتجربة مسار الاعتماد، أو العودة وبدء حقيبة جديدة لبرنامجك.
                </div>
                <button type="button" className="tk-btn sm ghost" onClick={() => set('example', false)}>إخفاء</button>
              </div>
            )}
            {returnedFrom && (
              <div className="tk-note red">
                <span className="tk-note-ico">↩</span>
                <div>
                  <b>أعاد {returnedFrom.who} الحقيبة للتعديل (الإصدار {kit.currentVersion}) · {fmtDay(returnedFrom.at)}</b>
                  <div className="tk-quote">{returnedFrom.text}</div>
                  <div className="tk-muted-s" style={{ marginTop: 6 }}>عدّل ما يلزم ثم اضغط «إعادة الإرسال» — تُحفظ النسخة السابقة في السجل.</div>
                </div>
              </div>
            )}
            {withdrawn && <WithdrawalNote api={api} kit={kit} mine seenUrl={`/training-kits/mine/${kit.kitId}/withdrawal-seen`} />}
            {kit.activityNote && <ActivityNote api={api} kit={kit} mine />}
            {liveEdit && (
              <div className="tk-note amber">
                <span className="tk-note-ico">✏️</span>
                <div>
                  <b>التعديل المؤقت مفتوح — يمكنك تعديل الحقيبة وإعادة إرسالها</b>
                  {kit.status === 'approved'
                    ? `الحقيبة معتمدة (الإصدار ${kit.approvedVersion}). تُحفظ تعديلاتك مسودةً، وعند «إرسال التعديلات» تصل نسخة جديدة لإدارة المشاريع والمدير لاستكمال مراجعتها، ويبقى الإصدار المعتمد مستخدمًا في طلبات الورش حتى يُعتمد الجديد.`
                    : 'الحقيبة قيد المراجعة: يراجع المراجعون الإصدار المرسل، وتُحفظ تعديلاتك مسودةً حتى تضغط «إرسال التعديلات»، فتصلهم نسخة جديدة تحل محل السابقة في المراجعة.'}
                </div>
              </div>
            )}
            {locked && <div className="tk-note cyan"><span className="tk-note-ico">🔒</span><div><b>الحقيبة قيد المراجعة</b>لا يمكن تعديلها حتى يصدر قرار المراجعة.</div></div>}
          </div>
        )}

        <div className="tk-layout">
          <nav className="tk-nav" aria-label="أقسام الحقيبة">
            <ol>
              {SECTIONS.map(s => {
                const pct = ringFor(s.key);
                return (
                  <li key={s.id}>
                    <a className={active === s.id ? 'on' : ''} onClick={(e) => { e.preventDefault(); goto(`tk-${s.id}`); }} href={`#tk-${s.id}`}>
                      <span className="n">{s.n}</span><span>{s.t}</span>
                      {pct >= 100 ? <span className="tk-ring done">✓</span> : <span className="tk-ring part" style={{ '--p': pct }} title={`اكتمال ${pct}%`} />}
                    </a>
                  </li>
                );
              })}
            </ol>
            <div className="tk-nav-foot">
              <div className="row"><span>اكتمال الحقيبة</span><b>{A.pct}%</b></div>
              <div className="tk-meter"><i style={{ width: `${A.pct}%` }} /></div>
              <button type="button" className={`tk-linkbtn ${A.issues.length ? '' : 'ok'}`} onClick={() => goto('tk-s7')}>{A.issues.length ? `${ar(A.issues.length, NOTES)} للمراجعة` : 'الحقيبة مكتملة'}</button>
              <label className="tk-hints-toggle"><input type="checkbox" checked={hints} onChange={(e) => setHints(e.target.checked)} /> إرشادات التعبئة</label>
            </div>
          </nav>
          <main className="tk-main">
            {renderCard()}
            {renderOutputs()}
            {renderPlan()}
            {renderResources()}
            {renderAttachments()}
            {renderApproval()}
            {renderDone()}
          </main>
        </div>

        <datalist id="tk-dl-domains">{DOMAINS.map(x => <option key={x} value={x} />)}</datalist>
        <datalist id="tk-dl-tools">{TOOLS.map(x => <option key={x} value={x} />)}</datalist>
        <datalist id="tk-dl-units">{UNITS.map(x => <option key={x} value={x} />)}</datalist>
        <datalist id="tk-dl-lead">{LEAD.map(x => <option key={x} value={x} />)}</datalist>

        {submitOpen && (
          <Modal onClose={() => !sending && setSubmitOpen(false)} labelledBy="tk-submit-title">
            <h3 id="tk-submit-title">{resubmission ? `إعادة إرسال الحقيبة — الإصدار ${kit.currentVersion + 1}` : 'إرسال الحقيبة للمراجعة'}</h3>
            <p>تُرسل الحقيبة إلى <b>{kit.pm || 'مسؤول إدارة المشاريع'}</b> للمراجعة العلمية والتقنية، ثم إلى المدير للاعتماد.{kit.editOpen ? ' يمكنك تعديلها وإعادة إرسالها ما دام التعديل المؤقت مفتوحًا.' : ' لا يمكن تعديلها أثناء المراجعة.'}</p>
            {objBlocking.length > 0 && (
              <div className="tk-note red">
                <span className="tk-note-ico">!</span>
                <div style={{ minWidth: 0 }}>
                  <b>صحّح صياغة الأهداف قبل الإرسال</b>
                  كل هدف تفصيلي يجب أن يكون هدفًا واحدًا قابلًا للقياس، وكل هدف عام مكتوبًا ومفصّلًا إلى هدفين على الأقل:
                  <ul className="tk-obj-msgs" style={{ marginTop: 8 }}>
                    {A.issues.filter(x => x.group === 'objectives').slice(0, 8).map(x => (
                      <li key={x.text}><button type="button" className="tk-linkbtn" onClick={() => { setSubmitOpen(false); goto(x.target); }}>{x.text}</button></li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
            <div className="tk-stat-row">
              <b>{A.pct}%</b>
              <div>
                <div>اكتمال الحقيبة</div>
                <div className="tk-muted-s">{A.issues.length ? `${ar(A.issues.length, NOTES)} لم تُستكمل بعد — يراها المراجعون أيضًا.` : 'جميع البنود مكتملة.'}</div>
              </div>
            </div>
            {aidsBlock.length > 0 && (
              <div className="tk-note red">
                <span className="tk-note-ico">!</span>
                <div>
                  <b>الوسائل التعليمية مطلوبة قبل الإرسال</b>
                  {aidsBlock[0]}
                  <div style={{ marginTop: 8 }}><button type="button" className="tk-btn sm" onClick={() => { setSubmitOpen(false); goto('tk-list-aids'); }}>الانتقال إلى الوسائل التعليمية</button></div>
                </div>
              </div>
            )}
            {extMissing.length > 0 && (
              <div className="tk-note red">
                <span className="tk-note-ico">!</span>
                <div>
                  <b>نماذج مطلوبة قبل الإرسال</b>
                  تُستخدم هذه النماذج عند إطلاق ورشة من الحقيبة، فلا تُرسل الحقيبة حتى تكتمل:
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                    {extMissing.map(k => (
                      <button type="button" key={k} className="tk-btn sm" onClick={() => { setSubmitOpen(false); setFormFocus(null); openForm(k); }}>
                        {FORM_META[k].icon} {FORM_META[k].label} · {analyzeForm(k, data).pct}%
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
            <div className="tk-field">
              <label className="tk-lbl" htmlFor="tk-submit-note">{resubmission ? <>ما الذي عدّلته في هذا الإصدار؟ <span className="tk-req">*</span></> : 'ملاحظة للمراجِعة (اختياري)'}</label>
              <AutoArea id="tk-submit-note" rows={3} value={note} onChange={setNote} placeholder={resubmission ? 'مثال: أضفت معايير القياس للمخرج م2، وعدّلت خطة اليوم الثالث حسب الملاحظات.' : ''} />
            </div>
            <div className="tk-modal-actions">
              <button type="button" className="tk-btn ghost" onClick={() => setSubmitOpen(false)} disabled={sending}>إلغاء</button>
              <button type="button" className="tk-btn primary" onClick={submit} disabled={sending || objBlocking.length > 0 || extMissing.length > 0 || aidsBlock.length > 0 || (resubmission && !note.trim())}>{sending ? 'جارٍ الإرسال…' : '📨 إرسال'}</button>
            </div>
          </Modal>
        )}

        <input ref={excelInput} type="file" hidden accept=".xlsx,.xlsm,.xls,.csv,.ods,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
          onChange={(e) => { pickExcel(e.target.files?.[0]); e.target.value = ''; }} />
        {aiTask && <AiDialog api={api} kit={kit} data={data} task={aiTask} onApply={applyAi} onClose={() => setAiTask(null)} />}
        {chatOpen && <AiChat api={api} kit={kit} data={data} messages={chat} setMessages={setChat} onClose={() => setChatOpen(false)} />}

        {formOpen === 'finance' && (
          <FinanceRequestEditor api={api} theme={theme}
            embed={{
              data: data.forms.finance, update: updateFinance, kit, kitData: data, locked,
              save: { state: save.state, text: saveText }, focus: formFocus,
              onPrint: () => printPart('finance', null),
              onClose: () => { setFormOpen(null); setFormFocus(null); }
            }} />
        )}
        {formOpen === 'media' && (
          <KitMediaScreen data={data} update={update} locked={locked} api={api} kit={kit} theme={theme}
            focus={formFocus} save={{ state: save.state, text: saveText }}
            onPrint={() => printPart('media', null)}
            onClose={() => { setFormOpen(null); setFormFocus(null); }} />
        )}
        {formOpen && !EXT_FORMS.includes(formOpen) && (
          <KitFormScreen fkey={formOpen} data={data} update={update} locked={locked} api={api} kit={kit} theme={theme}
            focus={formFocus} save={{ state: save.state, text: saveText }}
            onPrint={printPart}
            onAi={aiOn && !locked ? (key) => setAiTask({ mode: 'complete', key }) : null}
            onClose={() => { setFormOpen(null); setFormFocus(null); }} />
        )}

        {historyOpen && (
          <Modal onClose={() => setHistoryOpen(false)} labelledBy="tk-hist-title">
            <h3 id="tk-hist-title">سجل الإصدارات والملاحظات</h3>
            <KitHistory versions={kit.versions} currentVersion={kit.currentVersion}
              onView={(n) => printDocument(api, KIT_ROUTES.mine.doc(kit.kitId), { version: n }).catch(err => toast.error(errorText(err, 'تعذّر فتح الإصدار')))} />
            <div className="tk-modal-actions"><button type="button" className="tk-btn" onClick={() => setHistoryOpen(false)}>إغلاق</button></div>
          </Modal>
        )}
      </div>
    </Portal>
  );
};

export default KitEditor;

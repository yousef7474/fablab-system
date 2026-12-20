import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import {
  MAKE, FEES, METHODS, normalize, analyze, idOf, getPath, setPath, has, num, money, fmtTime, minutesText, lines, fmtMeetingNo, diffData
} from './meetingModel';
import { MEETING_KIND } from './mtKind';
import { fmtDay, humanSize, statusOf, ar, NOTES } from '../../TrainingKits/kitModel';
import { AutoArea, Portal, useBodyLock, Modal, KitHistory } from '../../TrainingKits/KitParts';
import { uploadFile, downloadFile, printDocument, errorText } from '../../TrainingKits/kitApi';
import '../../TrainingKits/TrainingKits.css';
import './Meeting.css';

const clone = (x) => (typeof structuredClone === 'function' ? structuredClone(x) : JSON.parse(JSON.stringify(x)));
const HINTS_KEY = 'tk_hints';
const R = MEETING_KIND.routes.mine;
const docNo = (d) => fmtMeetingNo(d.number != null ? d.number : d.requestNumber);
const PEOPLE = ['شخص واحد', 'شخصان', 'أشخاص', 'شخصًا'];
const ORD = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن'];
const LINES_HINT = 'سطر لكل نقطة.';

/**
 * مقترح لقاء تقني — the employee plans a meeting / talk on the FabLab
 * template: the meeting card, idea and goals, invitations and registration,
 * the programme and script, the dialogue's axes and the specialists'
 * interventions, questions and consultations, the supported ideas, the
 * budget and the team's roles. Saves as you type; «إرسال للمراجعة» freezes
 * a version for the project manager, then the manager's final approval.
 */
const MeetingRequestEditor = ({ api, doc, portalTarget, theme = 'dark', onClose, onSubmitted }) => {
  useBodyLock();
  const [data, setData] = useState(() => normalize(doc.data));
  const [save, setSave] = useState({ state: 'idle', at: null });
  const [hints, setHints] = useState(() => { try { return localStorage.getItem(HINTS_KEY) !== '0'; } catch { return true; } });
  const [active, setActive] = useState('mt-s-card');
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState([]);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const scrollRef = useRef(null);
  const dirty = useRef(false);
  const latest = useRef(data);
  const id = doc.id || doc.requestId;

  const A = useMemo(() => analyze(data), [data]);
  const C = A.C;
  const locked = !['draft', 'returned'].includes(doc.status);
  const h = data.header;

  const update = useCallback((fn) => {
    setData(prev => { const n = clone(prev); fn(n); return n; });
    dirty.current = true;
  }, []);
  const set = useCallback((path, value) => update(n => setPath(n, path, value)), [update]);
  const val = (path) => { const v = getPath(data, path); return v == null ? '' : v; };

  // ── autosave ──
  const persist = useCallback(async () => {
    if (!dirty.current) return true;
    dirty.current = false;
    setSave(s => ({ ...s, state: 'pending' }));
    try {
      await api.put(R.kit(id), { data: latest.current, completion: analyze(latest.current).pct });
      setSave({ state: 'ok', at: new Date() });
      return true;
    } catch (err) {
      dirty.current = true;
      setSave({ state: 'error', at: null, msg: errorText(err, 'تعذّر الحفظ — تحقق من الاتصال') });
      return false;
    }
  }, [api, id]);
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

  // ── section spy ──
  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return undefined;
    const io = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) setActive(en.target.id); }), { root, rootMargin: '-25% 0px -65% 0px' });
    root.querySelectorAll('.tk-sec').forEach(s => io.observe(s));
    return () => io.disconnect();
  }, []);
  const goto = (target) => {
    const el = document.getElementById(target);
    if (!el) return;
    if (el.classList.contains('tk-sec')) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const fe = el.matches('input,select,textarea,button') ? el : el.querySelector('textarea,input,select,button');
    const ring = el.closest('.tk-field,.tk-rt-row,.tk-panel') || el;
    setTimeout(() => {
      if (fe) fe.focus({ preventScroll: true });
      ring.classList.remove('tk-flash'); void ring.offsetWidth; ring.classList.add('tk-flash');
    }, 380);
  };

  // ── files ──
  const upload = async (files) => {
    for (const raw of Array.from(files || [])) {
      setBusy(b => [...b, raw.name]);
      try {
        const up = await uploadFile(api, id, raw, 'attachment', R.upload(id));
        update(n => { n.attachments.push({ fileId: up.fileId, name: up.name, size: up.size, mime: up.mime }); });
      } catch (err) {
        toast.error(errorText(err, `تعذّر رفع الملف ${raw.name}`));
      } finally {
        setBusy(b => b.filter(x => x !== raw.name));
      }
    }
  };
  const dropFile = (j) => {
    const f = data.attachments[j];
    if (f) api.delete(R.dropFile(id, f.fileId)).catch(() => {});
    update(n => { n.attachments.splice(j, 1); });
  };
  const download = (f) => downloadFile(api, R.file(f.fileId), f.name).catch(err => toast.error(errorText(err, 'تعذّر التنزيل')));
  const preview = async () => {
    await persist();
    printDocument(api, R.doc(id), { draft: 1 }).catch(err => toast.error(errorText(err, 'تعذّر تجهيز المعاينة')));
  };

  // ── submit ──
  const resubmission = doc.currentVersion > 0;
  const openSubmit = () => {
    if (!has(h.name)) { toast.error('اكتب اسم اللقاء قبل الإرسال'); goto(idOf('header.name')); return; }
    setSubmitOpen(true);
  };
  const submit = async () => {
    if (resubmission && !note.trim()) { toast.error('اكتب ما الذي عدّلته في هذا الإصدار'); return; }
    setSending(true);
    try {
      if (!(await persist())) throw new Error('save');
      const { data: updated } = await api.post(R.submit(id), { note: note.trim() });
      toast.success(`أُرسل مقترح اللقاء إلى ${doc.pm || 'مسؤول إدارة المشاريع'} — الإصدار ${updated.currentVersion}`);
      setSubmitOpen(false);
      onSubmitted?.(updated);
    } catch (err) {
      toast.error(err.message === 'save' ? 'تعذّر حفظ آخر التعديلات قبل الإرسال' : errorText(err, 'تعذّر الإرسال'));
    } finally {
      setSending(false);
    }
  };

  // ── control builders ──
  const text = (path, o = {}) => (
    <input className={`tk-in ${o.cls || ''}`} type="text" id={idOf(path)} value={val(path)} placeholder={o.ph || ''} list={o.list}
      aria-label={o.label} autoComplete="off" disabled={locked} onChange={(e) => set(path, e.target.value)} />
  );
  const area = (path, o = {}) => (
    <AutoArea id={idOf(path)} value={val(path)} rows={o.rows || 1} placeholder={o.ph || ''} aria-label={o.label} disabled={locked} onChange={(v) => set(path, v)} />
  );
  const numIn = (path, o = {}) => {
    const input = (
      <input className="tk-in num" type="number" inputMode="decimal" id={idOf(path)} value={val(path)} min={0} step={o.step || 'any'}
        placeholder={o.ph == null ? '' : String(o.ph)} aria-label={o.label} disabled={locked}
        onChange={(e) => { const v = e.target.value; set(path, v === '' ? '' : (isFinite(+v) ? +v : '')); }} />
    );
    return o.sfx ? <span className="tk-affix" style={o.sfxW ? { '--sfx': `${o.sfxW}px` } : undefined}>{input}<span className="sfx">{o.sfx}</span></span> : input;
  };
  const dateIn = (path, label) => (
    <input className="tk-in" type="date" id={idOf(path)} value={val(path)} aria-label={label} disabled={locked} onChange={(e) => set(path, e.target.value)} />
  );
  const timeIn = (path, label) => (
    <input className="tk-in" type="time" id={idOf(path)} value={val(path)} aria-label={label} disabled={locked} onChange={(e) => set(path, e.target.value)} />
  );
  const field = (o) => (
    <div className={`tk-field${o.wide ? ' wide' : ''}`} key={o.key}>
      {o.for
        ? <label className="tk-lbl" htmlFor={o.for}>{o.label}{o.req && <span className="tk-req" aria-hidden="true">*</span>}</label>
        : <span className="tk-lbl" id={o.labelId}>{o.label}{o.req && <span className="tk-req" aria-hidden="true">*</span>}</span>}
      {o.hint && <p className="tk-hint">{o.hint}</p>}
      {o.control}
    </div>
  );
  // A field of «•» points, one per line, with a live count.
  const points = (path, o = {}) => {
    const n = lines(val(path)).length;
    return field({ key: path, label: o.label, req: o.req, wide: 1, for: idOf(path), hint: o.hint ? `${o.hint} ${LINES_HINT}` : LINES_HINT,
      control: <div className="mt-points">{area(path, { rows: o.rows || 3, ph: o.ph })}{n > 0 && <span className="mt-count">{n} {n === 1 ? 'نقطة' : n === 2 ? 'نقطتان' : 'نقاط'}</span>}</div> });
  };
  const panelHead = (t, n) => <div className="tk-panel-head"><h3 className="tk-panel-title">{t}</h3>{n && <p className="tk-panel-note">{n}</p>}</div>;
  const rm = (fn, label) => !locked && <button type="button" className="tk-ibtn danger" onClick={fn} aria-label={label} title={label}>🗑</button>;
  const add = (fn, label) => !locked && <div className="tk-list-foot"><button type="button" className="tk-add" onClick={() => update(fn)}>＋ {label}</button></div>;
  const secHead = (n, title, desc, key) => {
    const c = key === 'done' ? A.issues.length : A.issues.filter(x => x.sec === key).length;
    return (
      <header className="tk-sec-head">
        <span className="tk-sec-num">{n}</span>
        <div><h2>{title}</h2>{desc && <p className="tk-sec-desc">{desc}</p>}</div>
        <span className={`tk-pill ${c ? 'amber' : 'mint'}`}>{c ? ar(c, NOTES) : 'مكتمل'}</span>
      </header>
    );
  };
  // Moves a row up or down in a list.
  const move = (list, j, d) => update(n => {
    const arr = getPath(n, list); const k = j + d;
    if (k < 0 || k >= arr.length) return;
    [arr[j], arr[k]] = [arr[k], arr[j]];
  });

  // People named in the proposal — suggestions for «المسؤول» / «المختص».
  const people = useMemo(() => {
    const s = new Set();
    [h.opening, h.speaker, h.moderator, ...String(h.contributors || '').split(/[،,]/), ...data.team.map(t => t.name), ...data.experts.rows.map(r => r.name)]
      .map(x => String(x || '').replace(/\s*[–—-]\s.*$/, '').trim()).filter(Boolean).forEach(x => s.add(x));
    return [...s];
  }, [h.opening, h.speaker, h.moderator, h.contributors, data.team, data.experts.rows]);

  // ── sections ──
  const renderCard = () => (
    <section className="tk-sec" id="mt-s-card">
      {secHead('◆', 'بطاقة اللقاء', 'الاسم والجهة والموعد والمكان، ومن يتحدث ويحاور، والجمهور والسعة والمخرجات.', 'card')}
      <div className="tk-panel">
        <div className="tk-grid">
          {field({ key: 'n', label: 'اسم اللقاء', req: 1, wide: 1, for: idOf('header.name'), control: text('header.name', { ph: 'مثال: لقاء «أصالتك» ASALA TECH 2026' }) })}
          {field({ key: 'st', label: 'المحاور الرئيسة (سطر الغلاف)', wide: 1, for: idOf('header.subtitle'), hint: 'موضوعات اللقاء في سطر واحد — تظهر تحت الاسم في الغلاف.', control: text('header.subtitle', { ph: 'مثال: براءات الاختراع، والبحث العلمي، والمسابقات الابتكارية' }) })}
          {field({ key: 'o', label: 'الجهة المنظِّمة', req: 1, for: idOf('header.organizer'), control: text('header.organizer', { ph: 'مثال: نادي الروبوت والذكاء الاصطناعي – الفاب لاب' }) })}
          {field({ key: 'v', label: 'المكان', req: 1, for: idOf('header.venue'), control: text('header.venue', { ph: 'مثال: الخيمة بمقر المؤسسة' }) })}
          {field({ key: 'd', label: 'تاريخ اللقاء', req: 1, for: idOf('header.date'), hint: h.date ? fmtDay(h.date) : '', control: dateIn('header.date', 'تاريخ اللقاء') })}
          {field({ key: 't', label: 'الوقت', req: 1, labelId: 'mtl-time', hint: C.minutes ? `مدة اللقاء: ${minutesText(C.minutes)}` : '', control: (
            <div className="mt-time" role="group" aria-labelledby="mtl-time">
              <span>من</span>{timeIn('header.timeFrom', 'وقت البداية')}<span>إلى</span>{timeIn('header.timeTo', 'وقت النهاية')}
            </div>
          ) })}
          {field({ key: 'b', label: 'الاستراحة', for: idOf('header.breakNote'), control: text('header.breakNote', { ph: 'مثال: تتضمن استراحة وضيافة 15 دقيقة' }) })}
          {field({ key: 'f', label: 'رسوم الحضور', for: idOf('header.fee'), control: text('header.fee', { list: 'mt-dl-fees' }) })}
          {field({ key: 'op', label: 'كلمة الافتتاح', for: idOf('header.opening'), control: text('header.opening', { ph: 'مثال: أ. زكي اللويم – المدير التنفيذي للفاب لاب' }) })}
          {field({ key: 'sp', label: 'المتحدث الرئيس', req: 1, for: idOf('header.speaker'), control: text('header.speaker', { ph: 'الاسم – الصفة' }) })}
          {field({ key: 'm', label: 'المحاور / المحاورة', req: 1, for: idOf('header.moderator'), control: text('header.moderator', { ph: 'الاسم – الصفة' }) })}
          {field({ key: 'c', label: 'المداخلات', for: idOf('header.contributors'), hint: 'أسماء المتداخلين مفصولة بفاصلة.', control: text('header.contributors', { ph: 'م. نوف، م. سعد، أ. آمال' }) })}
          {field({ key: 'a', label: 'الجمهور', req: 1, wide: 1, for: idOf('header.audience'), control: area('header.audience', { ph: 'مثال: العامة من عمر 13 سنة فأكثر، والجهات الشريكة، ونخبة الفاب لاب' }) })}
          {field({ key: 'cap', label: 'الطاقة الاستيعابية', req: 1, for: idOf('header.capacity'), hint: C.invited ? `مجموع المدعوين في البند 4: ${ar(C.invited, PEOPLE)}` : '', control: numIn('header.capacity', { sfx: 'شخصًا', sfxW: 52, step: '1', ph: '40', label: 'الطاقة الاستيعابية' }) })}
          {field({ key: 'cn', label: 'توزيع المقاعد', for: idOf('header.capacityNote'), control: text('header.capacityNote', { ph: 'مثال: 15 للتسجيل العام و15 للجهات الشريكة' }) })}
          {field({ key: 'out', label: 'مخرجات اللقاء', req: 1, wide: 1, for: idOf('header.outputs'), control: area('header.outputs', { ph: 'مثال: استشارات فردية، واختيار فكرة أو فكرتين للدعم' }) })}
          {field({ key: 'rq', label: 'إعداد', req: 1, for: idOf('header.requester'), control: text('header.requester') })}
          {field({ key: 'rr', label: 'صفة المُعِد', for: idOf('header.requesterRole'), control: text('header.requesterRole', { ph: 'مثال: مسؤولة نادي الروبوت والذكاء الاصطناعي' }) })}
        </div>
      </div>
    </section>
  );

  const renderIdea = () => (
    <section className="tk-sec" id="mt-s-idea">
      {secHead('1', 'فكرة اللقاء ومبرراته والأهداف', 'لماذا هذا اللقاء الآن؟ وما الذي يحققه للحضور وللفاب لاب.', 'idea')}
      <div className="tk-panel">
        <div className="tk-grid">
          {field({ key: 'i', label: 'فكرة اللقاء ومبرراته', req: 1, wide: 1, for: idOf('idea'), hint: 'المشكلة التي يعالجها اللقاء، وكيف يختصرها، وما الذي يخرج به الحضور.', control: area('idea', { rows: 4 }) })}
          {points('goals', { label: 'أهداف اللقاء', req: 1, rows: 5, ph: 'التعريف بمفهوم براءة الاختراع وشروطها\nتوضيح خطوات توثيق الفكرة وحمايتها…' })}
        </div>
      </div>
    </section>
  );

  const renderInvites = () => (
    <section className="tk-sec" id="mt-s-invites">
      {secHead('2', 'الفئات المستهدفة والدعوات، والتسجيل', 'من يُدعى وكيف، والعدد التقديري لكل فئة، وشروط التسجيل والحضور.', 'invites')}
      <div className="tk-panel">
        {panelHead('الفئات المستهدفة والدعوات')}
        <div style={{ '--cols': 'minmax(0,1.2fr) minmax(0,1.6fr) 130px 36px' }} id="mt-invites">
          <div className="tk-rt-head"><span>الفئة</span><span>آلية الدعوة أو التسجيل</span><span>العدد التقديري</span><span /></div>
          <div className="tk-rt-body">
            {!data.invites.length && <p className="tk-empty">لا توجد فئات بعد.</p>}
            {data.invites.map((r, j) => {
              const q = `invites.${j}.`;
              return (
                <div className="tk-rt-row" key={r.id}>
                  <div className="tk-cell"><span className="tk-cell-lbl">الفئة</span>{text(`${q}group`, { ph: 'مثال: العامة (13 سنة فأكثر)', label: `الفئة ${j + 1}` })}</div>
                  <div className="tk-cell"><span className="tk-cell-lbl">آلية الدعوة أو التسجيل</span>{text(`${q}method`, { list: 'mt-dl-methods', ph: 'مثال: خطاب دعوة رسمي (مقعدان)', label: `آلية دعوة الفئة ${j + 1}` })}</div>
                  <div className="tk-cell half"><span className="tk-cell-lbl">العدد التقديري</span>{numIn(`${q}count`, { step: '1', label: `عدد الفئة ${j + 1}` })}</div>
                  <div className="tk-cell act">{rm(() => update(n => { n.invites.splice(j, 1); }), `حذف الفئة ${j + 1}`)}</div>
                </div>
              );
            })}
          </div>
        </div>
        {add(n => { n.invites.push(MAKE.invite()); }, 'إضافة فئة')}
        <div className="mt-total"><span>الإجمالي التقديري</span><b className="mono">{C.invited}</b><span>{has(h.capacity) ? `من ${num(h.capacity)} مقعدًا` : ''}</span></div>
        <div className="tk-field" style={{ marginTop: 12 }}>
          <label className="tk-lbl" htmlFor={idOf('invitesNote')}>ملاحظة على الدعوات</label>
          {area('invitesNote', { rows: 2, ph: 'مثال: يُطلب من الجهات الشريكة تأكيد أسماء ممثليها قبل اللقاء بثلاثة أيام عمل' })}
        </div>
      </div>
      <div className="tk-panel">
        {panelHead('التسجيل وشروط الحضور', 'عنوان قصير لكل شرط ثم تفصيله.')}
        <div className="mt-pairs" id="mt-registration">
          {data.registration.map((r, j) => (
            <div className="mt-pair" key={r.id}>
              {text(`registration.${j}.label`, { ph: 'العنوان', label: `عنوان الشرط ${j + 1}` })}
              {area(`registration.${j}.text`, { ph: 'التفاصيل', label: `تفاصيل الشرط ${j + 1}` })}
              {rm(() => update(n => { n.registration.splice(j, 1); }), `حذف الشرط ${j + 1}`)}
            </div>
          ))}
        </div>
        {add(n => { n.registration.push(MAKE.reg()); }, 'إضافة شرط')}
      </div>
    </section>
  );

  const renderSchedule = () => (
    <section className="tk-sec" id="mt-s-schedule">
      {secHead('3', 'الجدول التنفيذي وسيناريو الافتتاح والختام', 'فقرات اللقاء بأوقاتها ومسؤوليها، ونص الترحيب وكلمة الافتتاح والختام.', 'schedule')}
      <div className="tk-panel">
        {panelHead('الجدول التنفيذي للقاء')}
        <div className="tk-field" style={{ marginBottom: 12 }}>
          <label className="tk-lbl" htmlFor={idOf('schedule.note')}>مقدمة الجدول</label>
          {area('schedule.note', { ph: 'مثال: يبدأ الحضور والتسجيل قبل اللقاء بنصف ساعة…' })}
        </div>
        <div style={{ '--cols': '30px 118px 118px minmax(0,1.1fr) minmax(0,.9fr) minmax(0,1.4fr) 64px' }} id="mt-schedule">
          <div className="tk-rt-head"><span>#</span><span>من</span><span>إلى</span><span>الفقرة</span><span>المسؤول</span><span>التفاصيل</span><span /></div>
          <div className="tk-rt-body">
            {data.schedule.rows.map((r, j) => {
              const q = `schedule.rows.${j}.`;
              return (
                <div className="tk-rt-row" key={r.id}>
                  <div className="tk-cell"><span className="mt-pn">{j + 1}</span></div>
                  <div className="tk-cell half"><span className="tk-cell-lbl">من</span>{timeIn(`${q}from`, `بداية الفقرة ${j + 1}`)}</div>
                  <div className="tk-cell half"><span className="tk-cell-lbl">إلى</span>{timeIn(`${q}to`, `نهاية الفقرة ${j + 1}`)}</div>
                  <div className="tk-cell"><span className="tk-cell-lbl">الفقرة</span>{area(`${q}item`, { label: `الفقرة ${j + 1}` })}</div>
                  <div className="tk-cell"><span className="tk-cell-lbl">المسؤول</span>{text(`${q}owner`, { list: 'mt-dl-people', label: `مسؤول الفقرة ${j + 1}` })}</div>
                  <div className="tk-cell"><span className="tk-cell-lbl">التفاصيل</span>{area(`${q}details`, { label: `تفاصيل الفقرة ${j + 1}` })}</div>
                  <div className="tk-cell act mt-act">
                    {!locked && <button type="button" className="tk-ibtn" onClick={() => move('schedule.rows', j, -1)} disabled={j === 0} aria-label={`تقديم الفقرة ${j + 1}`} title="تقديم">↑</button>}
                    {rm(() => update(n => { n.schedule.rows.splice(j, 1); }), `حذف الفقرة ${j + 1}`)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        {add(n => {
          const rows = n.schedule.rows; const last = rows[rows.length - 1];
          rows.push({ ...MAKE.slot(), from: last?.to || '' });
        }, 'إضافة فقرة')}
      </div>
      <div className="tk-panel">
        {panelHead('سيناريو الافتتاح والختام')}
        <div className="tk-grid">
          {field({ key: 'w', label: 'نص الترحيب المقترح', req: 1, wide: 1, for: idOf('script.welcome'), hint: 'النص الذي تبدأ به المحاورة اللقاء.', control: area('script.welcome', { rows: 4 }) })}
          {points('script.notes', { label: 'تنبيهات عامة تُذكر في الترحيب', rows: 2, ph: 'وضع الجوال على الصامت\nموعد الاستراحة والصلاة' })}
          {points('script.openingSpeech', { label: 'محاور مقترحة لكلمة الافتتاح', rows: 3, ph: 'الترحيب بالمتحدث والجهات الشريكة\nرسالة الفاب لاب في تمكين المبتكرين' })}
          {field({ key: 'cl', label: 'كلمة الختام المقترحة', req: 1, wide: 1, for: idOf('script.closing'), control: area('script.closing', { rows: 2, ph: 'شكر المتحدث والمتداخلين والحضور، ثم التكريم والصورة الجماعية' }) })}
        </div>
      </div>
    </section>
  );

  const renderDialogue = () => (
    <section className="tk-sec" id="mt-s-dialogue">
      {secHead('4', 'محاور الحوار ومداخلات المختصين', `محاور الحوار مع ${h.speaker ? h.speaker.replace(/\s*[–—-]\s.*$/, '') : 'المتحدث'} وأسئلتها، ومداخلات مختصي الفاب لاب.`, 'dialogue')}
      <div className="tk-panel">
        {panelHead('محاور الحوار مع المتحدث')}
        <div className="tk-grid">
          {field({ key: 'ai', label: 'أسلوب إدارة الحوار', wide: 1, for: idOf('axes.intro'), control: area('axes.intro', { rows: 2, ph: 'مثال: يُدار الحوار بأسلوب تفاعلي في أربعة محاور مدة كل منها 20 دقيقة…' }) })}
          {field({ key: 'ao', label: 'سؤال افتتاحي', wide: 1, for: idOf('axes.opener'), control: area('axes.opener') })}
        </div>
        <div className="mt-axes" id="mt-axes">
          {data.axes.list.map((a, j) => {
            const q = `axes.list.${j}.`;
            return (
              <div className="mt-axis" key={a.id}>
                <div className="mt-axis-head">
                  <b>المحور {ORD[j] || j + 1}</b>
                  {text(`${q}title`, { ph: 'عنوان المحور', label: `عنوان المحور ${j + 1}` })}
                  <div className="mt-time">{timeIn(`${q}from`, `بداية المحور ${j + 1}`)}<span>–</span>{timeIn(`${q}to`, `نهاية المحور ${j + 1}`)}</div>
                  {rm(() => update(n => { n.axes.list.splice(j, 1); }), `حذف المحور ${j + 1}`)}
                </div>
                <div className="mt-points">
                  {area(`${q}questions`, { rows: 3, ph: 'أسئلة المحور — سؤال في كل سطر', label: `أسئلة المحور ${j + 1}` })}
                  {lines(a.questions).length > 0 && <span className="mt-count">{lines(a.questions).length} أسئلة</span>}
                </div>
              </div>
            );
          })}
        </div>
        {add(n => { n.axes.list.push(MAKE.axis()); }, 'إضافة محور')}
        <div className="tk-field" style={{ marginTop: 12 }}>
          <label className="tk-lbl" htmlFor={idOf('axes.closing')}>رسالة ختامية من المتحدث</label>
          {area('axes.closing', { ph: 'مثال: نصيحة واحدة لكل صاحب فكرة يريد أن يبدأ غدًا' })}
        </div>
      </div>
      <div className="tk-panel">
        {panelHead('مداخلات مختصي الفاب لاب', 'محور واحد لكل مختص وسؤال تطرحه المحاورة.')}
        <div className="tk-field" style={{ marginBottom: 12 }}>
          <label className="tk-lbl" htmlFor={idOf('experts.intro')}>تنظيم المداخلات</label>
          {area('experts.intro', { ph: 'مثال: 4 دقائق لكل مختص، يربط فيها الفكرة بأدوات التصنيع الرقمي' })}
        </div>
        <div style={{ '--cols': 'minmax(0,1fr) minmax(0,1fr) minmax(0,1.1fr) minmax(0,1.5fr) 36px' }} id="mt-experts">
          <div className="tk-rt-head"><span>المختص</span><span>التخصص</span><span>المحور</span><span>سؤال المحاورة</span><span /></div>
          <div className="tk-rt-body">
            {!data.experts.rows.length && <p className="tk-empty">لا توجد مداخلات.</p>}
            {data.experts.rows.map((r, j) => {
              const q = `experts.rows.${j}.`;
              return (
                <div className="tk-rt-row" key={r.id}>
                  <div className="tk-cell"><span className="tk-cell-lbl">المختص</span>{text(`${q}name`, { list: 'mt-dl-people', label: `المختص ${j + 1}` })}</div>
                  <div className="tk-cell"><span className="tk-cell-lbl">التخصص</span>{text(`${q}specialty`, { label: `تخصص المختص ${j + 1}` })}</div>
                  <div className="tk-cell"><span className="tk-cell-lbl">المحور</span>{area(`${q}topic`, { label: `محور المختص ${j + 1}` })}</div>
                  <div className="tk-cell"><span className="tk-cell-lbl">سؤال المحاورة</span>{area(`${q}question`, { label: `سؤال المختص ${j + 1}` })}</div>
                  <div className="tk-cell act">{rm(() => update(n => { n.experts.rows.splice(j, 1); }), `حذف المختص ${j + 1}`)}</div>
                </div>
              );
            })}
          </div>
        </div>
        {add(n => { n.experts.rows.push(MAKE.expert()); }, 'إضافة مختص')}
      </div>
    </section>
  );

  const renderQa = () => (
    <section className="tk-sec" id="mt-s-qa">
      {secHead('5', 'الأسئلة والاستشارات واختيار الأفكار المدعومة', 'فقرة الأسئلة المفتوحة، ومحطات الاستشارات الفردية، وكيف تُختار الأفكار التي يدعمها الفاب لاب.', 'qa')}
      <div className="tk-panel">
        {panelHead('(أ) الأسئلة المفتوحة')}
        <div className="tk-grid">{points('qa.open', { label: 'تنظيم الأسئلة المفتوحة', rows: 3, ph: 'تُجمع الأسئلة عبر رمز QR\nأولوية لمداخلات الشركاء' })}</div>
      </div>
      <div className="tk-panel">
        {panelHead('(ب) الاستشارات الفردية')}
        <div className="tk-field" style={{ marginBottom: 12 }}>
          <label className="tk-lbl" htmlFor={idOf('qa.consultIntro')}>وصف الاستشارات</label>
          {area('qa.consultIntro', { ph: 'مثال: 5 محطات استشارية متوازية، 5 دقائق لكل مستفيد وفق الحجز المسبق' })}
        </div>
        <div style={{ '--cols': 'minmax(0,1fr) minmax(0,1fr) minmax(0,1.6fr) 36px' }} id="mt-stations">
          <div className="tk-rt-head"><span>المحطة</span><span>المسؤول</span><span>مجال الاستشارة</span><span /></div>
          <div className="tk-rt-body">
            {!data.qa.stations.length && <p className="tk-empty">لا توجد محطات استشارية (اختياري).</p>}
            {data.qa.stations.map((r, j) => {
              const q = `qa.stations.${j}.`;
              return (
                <div className="tk-rt-row" key={r.id}>
                  <div className="tk-cell"><span className="tk-cell-lbl">المحطة</span>{text(`${q}station`, { ph: 'مثال: براءات الاختراع', label: `المحطة ${j + 1}` })}</div>
                  <div className="tk-cell"><span className="tk-cell-lbl">المسؤول</span>{text(`${q}owner`, { list: 'mt-dl-people', label: `مسؤول المحطة ${j + 1}` })}</div>
                  <div className="tk-cell"><span className="tk-cell-lbl">مجال الاستشارة</span>{area(`${q}field`, { label: `مجال المحطة ${j + 1}` })}</div>
                  <div className="tk-cell act">{rm(() => update(n => { n.qa.stations.splice(j, 1); }), `حذف المحطة ${j + 1}`)}</div>
                </div>
              );
            })}
          </div>
        </div>
        {add(n => { n.qa.stations.push(MAKE.station()); }, 'إضافة محطة')}
        <div className="tk-grid" style={{ marginTop: 12 }}>{points('qa.rules', { label: 'تنظيم الاستشارات', rows: 2, ph: 'الأولوية لمن حجز مسبقًا\nيرشّح المتحدث الأفكار المؤهلة للدعم' })}</div>
      </div>
      <div className="tk-panel">
        {panelHead('المخرجات واختيار الأفكار المدعومة')}
        <div className="tk-grid">{points('selection', { label: 'آلية الاختيار والدعم', req: 1, rows: 4, ph: 'تُجمع نماذج الأفكار في صندوق مخصص\nيرشّح المتحدث فكرتين ويُعلن عنهما في الختام\nيرافق الفاب لاب أصحاب الأفكار حتى التنفيذ' })}</div>
      </div>
    </section>
  );

  const renderBudget = () => (
    <section className="tk-sec" id="mt-s-budget">
      {secHead('6', 'الميزانية التقديرية', 'بنود اللقاء وتكلفتها — الضيافة والهدايا والطباعة وغيرها.', 'budget')}
      <div className="tk-panel">
        <div style={{ '--cols': 'minmax(0,1.6fr) 120px 150px 130px 36px' }} id="mt-budget">
          <div className="tk-rt-head"><span>البند</span><span>الكمية</span><span>سعر الوحدة</span><span>الإجمالي</span><span /></div>
          <div className="tk-rt-body">
            {!data.budget.rows.length && <p className="tk-empty">لا توجد بنود.</p>}
            {data.budget.rows.map((r, j) => {
              const q = `budget.rows.${j}.`;
              return (
                <div className="tk-rt-row" key={r.id}>
                  <div className="tk-cell"><span className="tk-cell-lbl">البند</span>{text(`${q}item`, { ph: 'مثال: الضيافة', label: `البند ${j + 1}` })}</div>
                  <div className="tk-cell half"><span className="tk-cell-lbl">الكمية</span>{numIn(`${q}qty`, { label: `كمية البند ${j + 1}` })}</div>
                  <div className="tk-cell half"><span className="tk-cell-lbl">سعر الوحدة</span>{numIn(`${q}unit`, { sfx: 'ر.س', label: `سعر وحدة البند ${j + 1}` })}</div>
                  <div className="tk-cell half"><span className="tk-cell-lbl">الإجمالي</span><span className="mt-sum mono">{money(C.budget[j]?.total || 0)}</span></div>
                  <div className="tk-cell act">{rm(() => update(n => { n.budget.rows.splice(j, 1); }), `حذف البند ${j + 1}`)}</div>
                </div>
              );
            })}
          </div>
        </div>
        {add(n => { n.budget.rows.push(MAKE.budget()); }, 'إضافة بند')}
        <div className="mt-total big"><span>الإجمالي التقديري</span><b className="mono">{money(C.total)}</b><span>ر.س</span></div>
        <div className="tk-field" style={{ marginTop: 12 }}>
          <label className="tk-lbl" htmlFor={idOf('budget.note')}>ملاحظة على الميزانية</label>
          {area('budget.note', { ph: 'اختياري — مثل: الضيافة من بند الفعاليات، أو تُرفع بطلب صرف مالي بعد الاعتماد' })}
        </div>
      </div>
    </section>
  );

  const fromExperts = () => update(n => {
    const have = new Set(n.team.map(t => t.name.trim()).filter(Boolean));
    n.team = n.team.filter(t => has(t.name) || has(t.field) || has(t.tasks));
    n.experts.rows.forEach(r => {
      const name = r.name.trim();
      if (!name || have.has(name)) return;
      have.add(name);
      n.team.push({ ...MAKE.member(), name, field: r.specialty, parts: has(r.topic) ? `مداخلة: ${r.topic}` : '' });
    });
    if (!n.team.length) n.team.push(MAKE.member());
  });
  const renderTeam = () => (
    <section className="tk-sec" id="mt-s-team">
      {secHead('7', 'ملحق: دور فريق الفاب لاب في اللقاء', 'لكل عضو: اختصاصه، والفقرات التي يشارك فيها، ومهامه، والأسئلة المتوقعة، والتحضير قبل اللقاء.', 'team')}
      {!locked && data.experts.rows.some(r => has(r.name) && !data.team.some(t => t.name.trim() === r.name.trim())) && (
        <div className="tk-note cyan" style={{ marginBottom: 12 }}>
          <span className="tk-note-ico">↧</span>
          <div><b>أضف المختصين من البند 4</b>يُنشأ لكل مختص لم يُضف بعد بطاقة باسمه وتخصصه ومحوره، ثم تكمل مهامه.
            <div style={{ marginTop: 8 }}><button type="button" className="tk-btn" onClick={fromExperts}>＋ إضافة المختصين إلى الفريق</button></div>
          </div>
        </div>
      )}
      <div className="mt-team">
        {data.team.map((t, j) => {
          const q = `team.${j}.`;
          return (
            <div className="tk-panel mt-member" key={t.id}>
              <div className="mt-member-head">
                <span className="mt-pn">{j + 1}</span>
                <b>{t.name || 'عضو جديد'}</b>
                <span className="tk-sp" />
                {rm(() => update(n => { n.team.splice(j, 1); }), `حذف العضو ${j + 1}`)}
              </div>
              <div className="tk-grid">
                {field({ key: 'n', label: 'الاسم', for: idOf(`${q}name`), control: text(`${q}name`, { list: 'mt-dl-people' }) })}
                {field({ key: 'r', label: 'الصفة', for: idOf(`${q}role`), control: text(`${q}role`, { ph: 'مثال: مسؤول قسم الإلكترونيات' }) })}
                {field({ key: 'f', label: 'مجال الاختصاص', wide: 1, for: idOf(`${q}field`), control: area(`${q}field`) })}
                {field({ key: 'p', label: 'الفقرات في اللقاء', wide: 1, for: idOf(`${q}parts`), control: area(`${q}parts`, { ph: 'مثال: مداخلة المختصين (4 دقائق)، ومحطة استشارة الإلكترونيات' }) })}
                {points(`${q}tasks`, { label: 'المهام والدور في اللقاء', rows: 3 })}
                {points(`${q}questions`, { label: 'أسئلة متوقعة من الحضور', rows: 2 })}
                {points(`${q}prep`, { label: 'التحضير قبل اللقاء', rows: 2 })}
              </div>
            </div>
          );
        })}
      </div>
      {add(n => { n.team.push(MAKE.member()); }, 'إضافة عضو')}
    </section>
  );

  const renderFiles = () => (
    <section className="tk-sec" id="mt-s-files">
      {secHead('8', 'المرفقات والملاحظات', 'السيرة الذاتية للمتحدث، أو تصميم الدعوة، أو أي مستند داعم.', 'files')}
      <div className="tk-panel">
        <div className="tk-files">
          {data.attachments.map((f, j) => (
            <div className="tk-file" key={f.fileId}>
              <span aria-hidden="true">📎</span>
              <span className="name" title={f.name}>{f.name}</span>
              <span className="size">{f.size ? humanSize(f.size) : ''}</span>
              <button type="button" className="tk-ibtn" title="تنزيل" aria-label={`تنزيل ${f.name}`} onClick={() => download(f)}>⬇</button>
              {!locked && <button type="button" className="tk-ibtn danger" title="حذف" aria-label={`حذف ${f.name}`} onClick={() => dropFile(j)}>🗑</button>}
            </div>
          ))}
          {busy.map(n => <div className="tk-file busy" key={n}><span>⏳</span><span className="name">{n}</span><span className="size">جارٍ الرفع…</span></div>)}
          {!locked && (
            <label className="tk-up">
              ⬆ {data.attachments.length ? 'إضافة ملف آخر' : 'رفع ملف'}
              <input type="file" multiple hidden onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
            </label>
          )}
        </div>
        <div className="tk-field" style={{ marginTop: 16 }}>
          <label className="tk-lbl" htmlFor={idOf('notes')}>ملاحظات للمراجعين</label>
          {area('notes', { rows: 2, ph: 'اختياري' })}
        </div>
      </div>
    </section>
  );

  const renderDone = () => {
    const list = showAll ? A.issues : A.issues.slice(0, 8);
    return (
      <section className="tk-sec" id="mt-done">
        {secHead('✓', 'اكتمال المقترح', 'تُفحص الحقول آليًا. اضغط أي ملاحظة للانتقال إلى موضعها.', 'done')}
        <div className="tk-panel">
          <div className="tk-done-top">
            <b className="tk-big">{A.pct}%</b>
            <div><div className="tk-meter lg"><i style={{ width: `${A.pct}%` }} /></div><p className="tk-done-sum">{A.issues.length ? `عدد الملاحظات المتبقية: ${A.issues.length}.` : 'اكتملت جميع حقول المقترح.'}</p></div>
          </div>
          {A.issues.length > 0 && (
            <div className="tk-issues">
              {list.map((x, k) => <button type="button" key={k} className="tk-issue" onClick={() => goto(x.target)}>{x.text}</button>)}
              {A.issues.length > 8 && <button type="button" className="tk-more" onClick={() => setShowAll(v => !v)}>{showAll ? 'عرض أقل' : `عرض الكل (${A.issues.length})`}</button>}
            </div>
          )}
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
  const navItems = [
    { id: 'mt-s-card', n: '◆', t: 'بطاقة اللقاء', key: 'card' },
    { id: 'mt-s-idea', n: '1', t: 'الفكرة والأهداف', key: 'idea' },
    { id: 'mt-s-invites', n: '2', t: 'الدعوات والتسجيل', key: 'invites' },
    { id: 'mt-s-schedule', n: '3', t: 'الجدول والسيناريو', key: 'schedule' },
    { id: 'mt-s-dialogue', n: '4', t: 'الحوار والمداخلات', key: 'dialogue' },
    { id: 'mt-s-qa', n: '5', t: 'الأسئلة والأفكار', key: 'qa' },
    { id: 'mt-s-budget', n: '6', t: 'الميزانية', key: 'budget' },
    { id: 'mt-s-team', n: '7', t: 'دور الفريق', key: 'team' },
    { id: 'mt-s-files', n: '8', t: 'المرفقات', key: 'files' },
    { id: 'mt-done', n: '✓', t: 'اكتمال المقترح', key: 'done' }
  ];
  const lastV = (doc.versions || [])[(doc.versions || []).length - 1];
  const returnedFrom = doc.status === 'returned' && lastV ? (doc.returnedBy === 'manager'
    ? { who: lastV.managerName || 'المدير', at: lastV.managerAt, text: lastV.managerComment }
    : { who: lastV.pmName || 'مسؤول إدارة المشاريع', at: lastV.pmAt, text: lastV.pmComment }) : null;
  const saveText = save.state === 'pending' ? 'جارٍ الحفظ…' : save.state === 'error' ? (save.msg || 'تعذّر الحفظ') : save.state === 'ok' ? `محفوظ · ${save.at?.toLocaleTimeString('ar-SA-u-nu-latn', { hour: 'numeric', minute: '2-digit' })}` : 'محفوظ';
  const chips = [h.organizer, h.date ? fmtDay(h.date) : '', has(h.timeFrom) ? `${fmtTime(h.timeFrom)}${has(h.timeTo) ? ` – ${fmtTime(h.timeTo)}` : ''}` : '', h.venue, has(h.capacity) ? ar(num(h.capacity), PEOPLE) : ''].filter(Boolean);
  return (
    <Portal target={portalTarget}>
      <div ref={scrollRef} className={`tk tk-overlay mt ${hints ? '' : 'no-hints'}`} data-theme={theme} dir="rtl" lang="ar">
        <header className="tk-top">
          <button type="button" className="tk-btn ghost" onClick={close}>→ <span className="hide-sm">اللقاءات</span></button>
          <div className="tk-top-title"><b>{h.name || 'لقاء جديد'}</b><span className="mono">{docNo(doc)}</span></div>
          <span className="tk-sp" />
          <span className={`tk-save ${save.state === 'pending' ? 'pending' : save.state === 'error' ? 'err' : ''}`} role="status"><i aria-hidden="true" /><span className="hide-sm">{saveText}</span></span>
          {(doc.versions || []).length > 0 && <button type="button" className="tk-btn" onClick={() => setHistoryOpen(true)}>🕘 <span className="hide-sm">السجل</span></button>}
          <button type="button" className="tk-btn" onClick={preview} title="معاينة المقترح كما يُطبع">🖨 <span className="hide-sm">معاينة</span></button>
          {!locked && <button type="button" className="tk-btn primary" onClick={openSubmit}>📨 <span className="hide-sm">{resubmission ? 'إعادة الإرسال' : 'إرسال للمراجعة'}</span></button>}
        </header>
        <section className="tk-band" aria-label="ملخص المقترح">
          <div className="tk-band-in">
            <div>
              <p className="tk-eyebrow"><span>مقترح لقاء تقني · {docNo(doc)}</span></p>
              <h1 className={h.name ? '' : 'empty'}>{h.name || 'لقاء بلا اسم'}</h1>
              <p className="tk-band-desc">{h.subtitle || 'خطّط اللقاء على نموذج الفاب لاب: البطاقة، والفكرة والأهداف، والدعوات، والبرنامج، ومحاور الحوار، والميزانية، ودور الفريق — ثم أرسله لمسؤول إدارة المشاريع، ثم المدير للاعتماد النهائي.'}</p>
              {chips.length > 0 && <ul className="tk-chips">{chips.map(c => <li key={c}>{c}</li>)}</ul>}
            </div>
            <dl className="tk-tblock">
              <div className="span"><dt>الميزانية التقديرية</dt><dd className="mono mt-amount">{money(C.total)} <small>ر.س</small></dd></div>
              <div><dt>الحالة</dt><dd>{statusOf(doc, true).label}</dd></div>
              <div><dt>المدعوون</dt><dd>{C.invited || '—'}</dd></div>
              <div className="span"><dt>اكتمال المقترح</dt><dd className="tk-pct"><span className="mono">{A.pct}%</span><span className="tk-meter"><i style={{ width: `${A.pct}%` }} /></span></dd></div>
            </dl>
          </div>
        </section>
        {(returnedFrom || locked) && (
          <div className="tk-wrap" style={{ display: 'grid', gap: 10 }}>
            {returnedFrom && (
              <div className="tk-note red">
                <span className="tk-note-ico">↩</span>
                <div>
                  <b>أعاد {returnedFrom.who} المقترح للتعديل (الإصدار {doc.currentVersion}) · {fmtDay(returnedFrom.at)}</b>
                  <div className="tk-quote">{returnedFrom.text}</div>
                  <div className="tk-muted-s" style={{ marginTop: 6 }}>عدّل ما يلزم ثم اضغط «إعادة الإرسال» — تُحفظ النسخة السابقة في السجل.</div>
                </div>
              </div>
            )}
            {locked && <div className="tk-note cyan"><span className="tk-note-ico">🔒</span><div><b>المقترح قيد المراجعة</b>لا يمكن تعديله حتى يصدر قرار المراجعة.</div></div>}
          </div>
        )}
        <div className="tk-layout">
          <nav className="tk-nav" aria-label="أقسام المقترح">
            <ol>
              {navItems.map(s => {
                const p = ringFor(s.key);
                return (
                  <li key={s.id}>
                    <a className={active === s.id ? 'on' : ''} onClick={(e) => { e.preventDefault(); goto(s.id); }} href={`#${s.id}`}>
                      <span className="n">{s.n}</span><span>{s.t}</span>
                      {p >= 100 ? <span className="tk-ring done">✓</span> : <span className="tk-ring part" style={{ '--p': p }} title={`اكتمال ${p}%`} />}
                    </a>
                  </li>
                );
              })}
            </ol>
            <div className="tk-nav-foot">
              <div className="row"><span>الميزانية</span><b className="mono">{money(C.total)}</b></div>
              <div className="row"><span>اكتمال المقترح</span><b>{A.pct}%</b></div>
              <div className="tk-meter"><i style={{ width: `${A.pct}%` }} /></div>
              <button type="button" className={`tk-linkbtn ${A.issues.length ? '' : 'ok'}`} onClick={() => goto('mt-done')}>{A.issues.length ? `${ar(A.issues.length, NOTES)} للمراجعة` : 'المقترح مكتمل'}</button>
              <label className="tk-hints-toggle"><input type="checkbox" checked={hints} onChange={(e) => setHints(e.target.checked)} /> إرشادات التعبئة</label>
            </div>
          </nav>
          <main className="tk-main">
            {renderCard()}
            {renderIdea()}
            {renderInvites()}
            {renderSchedule()}
            {renderDialogue()}
            {renderQa()}
            {renderBudget()}
            {renderTeam()}
            {renderFiles()}
            {renderDone()}
          </main>
        </div>
        <datalist id="mt-dl-fees">{FEES.map(x => <option key={x} value={x} />)}</datalist>
        <datalist id="mt-dl-methods">{METHODS.map(x => <option key={x} value={x} />)}</datalist>
        <datalist id="mt-dl-people">{people.map(x => <option key={x} value={x} />)}</datalist>
        {submitOpen && (
          <Modal onClose={() => !sending && setSubmitOpen(false)} labelledBy="mt-submit-title">
            <h3 id="mt-submit-title">{resubmission ? `إعادة إرسال مقترح اللقاء — الإصدار ${doc.currentVersion + 1}` : 'إرسال مقترح اللقاء للمراجعة'}</h3>
            <p>يُرسل مقترح «{h.name}»{h.date ? ` (${fmtDay(h.date)})` : ''} بميزانية <b>{money(C.total)} ر.س</b> إلى <b>{doc.pm || 'مسؤول إدارة المشاريع'}</b> للمراجعة، ثم إلى المدير للاعتماد النهائي. لا يمكن تعديله أثناء المراجعة.</p>
            <div className="tk-stat-row">
              <b>{A.pct}%</b>
              <div>
                <div>اكتمال المقترح</div>
                <div className="tk-muted-s">{A.issues.length ? `${ar(A.issues.length, NOTES)} لم تُستكمل بعد — يراها المراجعون أيضًا.` : 'جميع الحقول مكتملة.'}</div>
              </div>
            </div>
            <div className="tk-field">
              <label className="tk-lbl" htmlFor="mt-submit-note">{resubmission ? <>ما الذي عدّلته في هذا الإصدار؟ <span className="tk-req">*</span></> : 'ملاحظة للمراجِعة (اختياري)'}</label>
              <AutoArea id="mt-submit-note" rows={3} value={note} onChange={setNote} />
            </div>
            <div className="tk-modal-actions">
              <button type="button" className="tk-btn ghost" onClick={() => setSubmitOpen(false)} disabled={sending}>إلغاء</button>
              <button type="button" className="tk-btn primary" onClick={submit} disabled={sending || (resubmission && !note.trim())}>{sending ? 'جارٍ الإرسال…' : '📨 إرسال'}</button>
            </div>
          </Modal>
        )}
        {historyOpen && (
          <Modal onClose={() => setHistoryOpen(false)} labelledBy="mt-hist-title">
            <h3 id="mt-hist-title">سجل الإصدارات والملاحظات</h3>
            <KitHistory versions={doc.versions} currentVersion={doc.currentVersion} diff={diffData} the="المقترح"
              onView={(n) => printDocument(api, R.doc(id), { version: n }).catch(err => toast.error(errorText(err, 'تعذّر فتح الإصدار')))} />
            <div className="tk-modal-actions"><button type="button" className="tk-btn" onClick={() => setHistoryOpen(false)}>إغلاق</button></div>
          </Modal>
        )}
      </div>
    </Portal>
  );
};

export default MeetingRequestEditor;

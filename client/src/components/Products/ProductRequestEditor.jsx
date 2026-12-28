import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import {
  KINDS, SECTIONS, TECHNIQUES, UNITS, MAKE, normalize, analyze, idOf, getPath, setPath, has, num, money, isUrl, fmtProductNo, diffData
} from './productModel';
import { PRODUCT_KIND } from './prKind';
import { fmtDay, humanSize, statusOf, ar, NOTES } from '../TrainingKits/kitModel';
import { AutoArea, Seg, Portal, useBodyLock, Modal, KitHistory, AuthedImage } from '../TrainingKits/KitParts';
import { uploadFile, downloadFile, printDocument, compressImage, errorText } from '../TrainingKits/kitApi';
import '../TrainingKits/TrainingKits.css';
import './Products.css';

const clone = (x) => (typeof structuredClone === 'function' ? structuredClone(x) : JSON.parse(JSON.stringify(x)));
const HINTS_KEY = 'tk_hints';
const R = PRODUCT_KIND.routes.mine;
const docNo = (d) => fmtProductNo(d.number != null ? d.number : d.requestNumber);
const DAYS = ['يوم واحد', 'يومان', 'أيام', 'يومًا'];

/**
 * طلب إنشاء منتج — the employee designs a product to make in the FabLab:
 * what it is and why, the design (images, links), the materials and their
 * cost, and the plan to finish it. Saves as you type; «إرسال للمراجعة»
 * freezes a version for the project manager, then the manager.
 */
const ProductRequestEditor = ({ api, doc, portalTarget, theme = 'dark', onClose, onSubmitted }) => {
  useBodyLock();
  const [data, setData] = useState(() => normalize(doc.data));
  const [save, setSave] = useState({ state: 'idle', at: null });
  const [hints, setHints] = useState(() => { try { return localStorage.getItem(HINTS_KEY) !== '0'; } catch { return true; } });
  const [active, setActive] = useState('pd-s-header');
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState({ images: [], files: [] });
  const [submitOpen, setSubmitOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const scrollRef = useRef(null);
  const imgInput = useRef(null);
  const dirty = useRef(false);
  const latest = useRef(data);
  const id = doc.id || doc.requestId;

  const A = useMemo(() => analyze(data), [data]);
  const C = A.C;
  // A sent / approved request stays editable (doc.editOpen): the edits
  // stay a draft until sent again as a new version.
  const sent = !['draft', 'returned'].includes(doc.status);
  const locked = sent && !doc.editOpen;
  const liveEdit = sent && !!doc.editOpen;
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
  const upload = async (files, kind) => {
    const key = kind === 'image' ? 'images' : 'files';
    for (const raw of Array.from(files || [])) {
      if (kind === 'image' && !/^image\//.test(raw.type)) { toast.error(`«${raw.name}» ليس صورة`); continue; }
      setBusy(b => ({ ...b, [key]: [...b[key], raw.name] }));
      try {
        const file = kind === 'image' ? await compressImage(raw) : raw;
        const up = await uploadFile(api, id, file, kind, R.upload(id));
        const f = { fileId: up.fileId, name: up.name, size: up.size, mime: up.mime };
        update(n => { if (kind === 'image') n.images.push({ ...f, caption: '' }); else n.attachments.push(f); });
      } catch (err) {
        toast.error(errorText(err, `تعذّر رفع الملف ${raw.name}`));
      } finally {
        setBusy(b => ({ ...b, [key]: b[key].filter(x => x !== raw.name) }));
      }
    }
  };
  const dropFile = (list, j) => {
    const f = data[list][j];
    if (f) api.delete(R.dropFile(id, f.fileId)).catch(() => {});
    update(n => { n[list].splice(j, 1); });
  };
  const download = (f) => downloadFile(api, R.file(f.fileId), f.name).catch(err => toast.error(errorText(err, 'تعذّر التنزيل')));
  const preview = async () => {
    await persist();
    printDocument(api, R.doc(id), { draft: 1 }).catch(err => toast.error(errorText(err, 'تعذّر تجهيز المعاينة')));
  };

  // ── submit ──
  const resubmission = doc.currentVersion > 0;
  const openSubmit = () => {
    if (!has(h.name)) { toast.error('اكتب اسم المنتج قبل الإرسال'); goto(idOf('header.name')); return; }
    setSubmitOpen(true);
  };
  const submit = async () => {
    if (resubmission && !note.trim()) { toast.error('اكتب ما الذي عدّلته في هذا الإصدار'); return; }
    setSending(true);
    try {
      if (!(await persist())) throw new Error('save');
      const { data: updated } = await api.post(R.submit(id), { note: note.trim() });
      toast.success(`أُرسل طلب المنتج إلى ${doc.pm || 'مسؤول إدارة المشاريع'} — الإصدار ${updated.currentVersion}`);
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
    <input className={`tk-in ${o.cls || ''}`} type={o.type || 'text'} id={idOf(path)} value={val(path)} placeholder={o.ph || ''} list={o.list} dir={o.dir}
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
  const field = (o) => (
    <div className={`tk-field${o.wide ? ' wide' : ''}`} key={o.key}>
      {o.for
        ? <label className="tk-lbl" htmlFor={o.for}>{o.label}{o.req && <span className="tk-req" aria-hidden="true">*</span>}</label>
        : <span className="tk-lbl" id={o.labelId}>{o.label}{o.req && <span className="tk-req" aria-hidden="true">*</span>}</span>}
      {o.hint && <p className="tk-hint">{o.hint}</p>}
      {o.control}
    </div>
  );
  const panelHead = (t, n) => <div className="tk-panel-head"><h3 className="tk-panel-title">{t}</h3>{n && <p className="tk-panel-note">{n}</p>}</div>;
  const rm = (fn, label) => !locked && <button type="button" className="tk-ibtn danger" onClick={fn} aria-label={label} title={label}>🗑</button>;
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

  // ── sections ──
  const renderHeader = () => (
    <section className="tk-sec" id="pd-s-header">
      {secHead('◆', 'بيانات المنتج', 'ما المنتج الذي ستصممه وتصنعه في الفاب لاب، ولمن، وبأي كمية.', 'header')}
      <div className="tk-panel">
        <div className="tk-grid">
          {field({ key: 'n', label: 'اسم المنتج', req: 1, wide: 1, for: idOf('header.name'), control: text('header.name', { ph: 'مثال: حامل جوال خشبي بشعار فاب لاب' }) })}
          {field({ key: 'k', label: 'نوع المنتج', req: 1, wide: 1, labelId: 'pdl-kind', control: <Seg id={idOf('header.kind')} options={KINDS} value={h.kind} labelledBy="pdl-kind" onChange={(v) => !locked && set('header.kind', v)} /> })}
          {field({ key: 's', label: 'القسم', req: 1, for: idOf('header.section'), control: text('header.section', { list: 'pd-dl-sections' }) })}
          {field({ key: 'r', label: 'مقدم الطلب', req: 1, for: idOf('header.requester'), control: text('header.requester') })}
          {field({ key: 'q', label: 'الكمية المطلوب تصنيعها', req: 1, for: idOf('header.quantity'), control: numIn('header.quantity', { sfx: 'قطعة', sfxW: 44, step: '1', ph: '10', label: 'الكمية' }) })}
          {field({ key: 'a', label: 'الفئة المستفيدة', for: idOf('header.audience'), control: text('header.audience', { ph: 'مثال: زوار المعرض، طلاب الورش، فريق المعمل' }) })}
          {field({ key: 'd', label: 'وصف المنتج وشرح توضيحي', req: 1, wide: 1, for: idOf('idea.description'), hint: 'صف المنتج بوضوح: شكله، مكوناته، كيف يعمل، وما يميّزه.', control: area('idea.description', { rows: 4 }) })}
        </div>
      </div>
    </section>
  );

  const renderIdea = () => (
    <section className="tk-sec" id="pd-s-idea">
      {secHead('1', 'الهدف والغرض وأساس التصنيع', 'لماذا هذا المنتج؟ ما الذي يحققه، وعلى أي أساس سيُصنع.', 'idea')}
      <div className="tk-panel">
        <div className="tk-grid">
          {field({ key: 'g', label: 'الهدف من المنتج', req: 1, wide: 1, for: idOf('idea.goal'), control: area('idea.goal', { rows: 2, ph: 'مثال: تعريف الزوار بقدرات القص بالليزر في الفاب لاب' }) })}
          {field({ key: 'p', label: 'الغرض والاستخدام', req: 1, wide: 1, for: idOf('idea.purpose'), control: area('idea.purpose', { rows: 2, ph: 'كيف وأين سيُستخدم المنتج؟' }) })}
          {field({ key: 'b', label: 'أساس التصنيع', req: 1, wide: 1, for: idOf('idea.basis'), hint: 'على أي أساس سيُصنع: حاجة لدى المعمل، طلب جهة، فعالية قادمة، فرصة تسويقية…', control: area('idea.basis', { rows: 2 }) })}
          {field({ key: 'o', label: 'المخرجات ومؤشرات النجاح', wide: 1, for: idOf('idea.outcomes'), control: area('idea.outcomes', { rows: 2, ph: 'مثال: 10 قطع جاهزة للعرض · تكلفة القطعة أقل من 25 ر.س' }) })}
        </div>
      </div>
    </section>
  );

  const toggleTech = (t) => update(n => {
    const list = n.design.techniques;
    n.design.techniques = list.includes(t) ? list.filter(x => x !== t) : [...list, t];
  });
  const renderDesign = () => (
    <section className="tk-sec" id="pd-s-design">
      {secHead('2', 'التصميم والصور والروابط', 'التقنيات المستخدمة، والمواصفات، وصور التصميم أو نماذج مشابهة، وروابط مرجعية.', 'design')}
      <div className="tk-panel">
        <div className="tk-grid">
          {field({ key: 't', label: 'التقنيات والأجهزة', req: 1, wide: 1, labelId: 'pdl-tech', control: (
            <div className="pd-chips" id={idOf('design.techniques')} role="group" aria-labelledby="pdl-tech">
              {TECHNIQUES.map(t => {
                const on = data.design.techniques.includes(t);
                return <button type="button" key={t} className={`pd-chip${on ? ' on' : ''}`} aria-pressed={on} disabled={locked} onClick={() => toggleTech(t)}>{on ? '✓ ' : ''}{t}</button>;
              })}
            </div>
          ) })}
          {field({ key: 's', label: 'المواصفات والأبعاد', wide: 1, for: idOf('design.specs'), control: area('design.specs', { rows: 2, ph: 'مثال: 12 × 8 سم، خشب MDF 3 مم، حفر بالليزر على الوجه' }) })}
        </div>
      </div>
      <div className="tk-panel">
        {panelHead('صور التصميم', 'صور التصميم أو الرسم أو نموذج مشابه — تُصغَّر تلقائيًا. صورة واحدة على الأقل.')}
        <div className="tk-igrid" id="pd-images">
          {data.images.map((im, i) => (
            <figure className="tk-itile" key={im.fileId}>
              <div className="ph"><AuthedImage api={api} url={R.file(im.fileId)} alt={im.caption || 'صورة التصميم'} /></div>
              <figcaption className="meta">{text(`images.${i}.caption`, { ph: 'وصف قصير للصورة', label: 'وصف الصورة' })}</figcaption>
              {!locked && <button type="button" className="tk-ibtn danger over" aria-label="حذف الصورة" title="حذف الصورة" onClick={() => dropFile('images', i)}>🗑</button>}
            </figure>
          ))}
          {busy.images.map(n => <div key={n} className="tk-drop" aria-busy="true"><span className="big">⏳</span><b>جارٍ رفع الصورة…</b><span>{n}</span></div>)}
          {!locked && (
            <button type="button" className="tk-drop" onClick={() => imgInput.current?.click()}
              onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('over'); }}
              onDragLeave={(e) => e.currentTarget.classList.remove('over')}
              onDrop={(e) => { e.preventDefault(); e.currentTarget.classList.remove('over'); upload(e.dataTransfer.files, 'image'); }}>
              <span className="big">🖼</span><b>أضف صورة</b><span>اسحب الصورة إلى هنا أو اضغط للاختيار.</span>
            </button>
          )}
          <input ref={imgInput} type="file" accept="image/*" multiple hidden onChange={(e) => { upload(e.target.files, 'image'); e.target.value = ''; }} />
        </div>
      </div>
      <div className="tk-panel">
        {panelHead('روابط مرجعية', 'روابط لملف التصميم أو فيديو أو منتج مشابه (اختياري).')}
        <div className="pd-links">
          {!data.links.length && <p className="tk-empty">لا توجد روابط.</p>}
          {data.links.map((l, i) => (
            <div className="pd-link" key={l.id}>
              {text(`links.${i}.label`, { ph: 'وصف الرابط', label: `وصف الرابط ${i + 1}` })}
              {text(`links.${i}.url`, { ph: 'https://', dir: 'ltr', label: `الرابط ${i + 1}`, type: 'url' })}
              {isUrl(l.url) && <a className="tk-ibtn" href={l.url.trim()} target="_blank" rel="noopener noreferrer" title="فتح الرابط" aria-label={`فتح الرابط ${i + 1}`}>↗</a>}
              {rm(() => update(n => { n.links.splice(i, 1); }), `حذف الرابط ${i + 1}`)}
            </div>
          ))}
        </div>
        {!locked && <div className="tk-list-foot"><button type="button" className="tk-add" onClick={() => update(n => { n.links.push(MAKE.link()); })}>＋ إضافة رابط</button></div>}
      </div>
    </section>
  );

  const renderMaterials = () => (
    <section className="tk-sec" id="pd-s-materials">
      {secHead('3', 'المواد والتكلفة', 'المواد التي يحتاجها تصنيع المنتج وتكلفتها — علّم ما هو متوفر في المعمل.', 'materials')}
      <div className="tk-panel">
        {panelHead('المواد المطلوبة')}
        <div style={{ '--cols': 'minmax(0,1.4fr) minmax(0,1.2fr) 150px 120px 130px 104px 36px' }} id="pd-materials">
          <div className="tk-rt-head"><span>المادة</span><span>المواصفات / المصدر</span><span>الكمية</span><span>تكلفة الوحدة</span><span>الإجمالي</span><span>متوفر؟</span><span /></div>
          <div className="tk-rt-body">
            {!data.materials.length && <p className="tk-empty">لا توجد مواد بعد.</p>}
            {data.materials.map((m, j) => {
              const q = `materials.${j}.`;
              const total = (num(m.qty) || 0) * (num(m.unitCost) || 0);
              return (
                <div className="tk-rt-row" key={m.id}>
                  <div className="tk-cell"><span className="tk-cell-lbl">المادة</span>{text(`${q}item`, { ph: 'مثال: لوح MDF 3 مم', label: `المادة ${j + 1}` })}</div>
                  <div className="tk-cell"><span className="tk-cell-lbl">المواصفات / المصدر</span>{text(`${q}specs`, { ph: 'المقاس، اللون…', label: `مواصفات المادة ${j + 1}` })}{!m.fromStock && text(`${q}source`, { ph: 'المورد أو المتجر (اختياري)', label: `مصدر المادة ${j + 1}` })}</div>
                  <div className="tk-cell half"><span className="tk-cell-lbl">الكمية</span>
                    <div className="pd-qty">{numIn(`${q}qty`, { label: `كمية المادة ${j + 1}`, ph: '1' })}
                      <select className="tk-in" value={m.unit} disabled={locked} aria-label={`وحدة المادة ${j + 1}`} onChange={(e) => set(`${q}unit`, e.target.value)}>{UNITS.map(u => <option key={u} value={u}>{u}</option>)}</select>
                    </div>
                  </div>
                  <div className="tk-cell half"><span className="tk-cell-lbl">تكلفة الوحدة</span>{numIn(`${q}unitCost`, { sfx: 'ر.س', label: `تكلفة وحدة المادة ${j + 1}` })}</div>
                  <div className="tk-cell half"><span className="tk-cell-lbl">الإجمالي</span><span className="pd-total mono">{money(total)}</span></div>
                  <div className="tk-cell half"><span className="tk-cell-lbl">متوفر في المعمل؟</span>
                    <label className="pd-stock"><input type="checkbox" checked={!!m.fromStock} disabled={locked} onChange={(e) => set(`${q}fromStock`, e.target.checked)} /> متوفر</label>
                  </div>
                  <div className="tk-cell act">{rm(() => update(n => { n.materials.splice(j, 1); }), `حذف المادة ${j + 1}`)}</div>
                </div>
              );
            })}
          </div>
        </div>
        {!locked && <div className="tk-list-foot"><button type="button" className="tk-add" onClick={() => update(n => { n.materials.push(MAKE.material()); })}>＋ إضافة مادة</button></div>}
      </div>
      <div className="tk-panel">
        {panelHead('تكاليف أخرى', 'مثل التغليف، الطباعة الخارجية، النقل، أو أي خدمة (اختياري).')}
        {!data.otherCosts.length && <p className="tk-empty">لا توجد تكاليف أخرى.</p>}
        {data.otherCosts.map((c, j) => (
          <div className="pd-cost" key={c.id}>
            {text(`otherCosts.${j}.item`, { ph: 'البند', label: `البند ${j + 1}` })}
            {numIn(`otherCosts.${j}.amount`, { sfx: 'ر.س', label: `مبلغ البند ${j + 1}` })}
            {text(`otherCosts.${j}.notes`, { ph: 'ملاحظة', label: `ملاحظة البند ${j + 1}` })}
            {rm(() => update(n => { n.otherCosts.splice(j, 1); }), `حذف البند ${j + 1}`)}
          </div>
        ))}
        {!locked && <div className="tk-list-foot"><button type="button" className="tk-add" onClick={() => update(n => { n.otherCosts.push(MAKE.cost()); })}>＋ إضافة تكلفة</button></div>}
      </div>
      <div className="tk-panel pd-sum">
        <div><span>إجمالي المواد</span><b className="mono">{money(C.materials)}</b></div>
        <div><span>تكاليف أخرى</span><b className="mono">{money(C.other)}</b></div>
        <div className="big"><span>إجمالي تكلفة المنتج</span><b className="mono">{money(C.total)} <small>ر.س</small></b></div>
        <div><span>منها متوفر في المعمل</span><b className="mono">{money(C.stock)}</b></div>
        <div className="big"><span>المطلوب شراؤه وصرفه</span><b className="mono">{money(C.toBuy)} <small>ر.س</small></b></div>
        {C.perUnit != null && <div><span>تكلفة القطعة الواحدة</span><b className="mono">{money(C.perUnit)}</b></div>}
      </div>
    </section>
  );

  const renderPlan = () => (
    <section className="tk-sec" id="pd-s-plan">
      {secHead('4', 'خطة التنفيذ', 'متى يبدأ التصنيع ومتى ينتهي المنتج، ومراحل العمل بينهما.', 'plan')}
      <div className="tk-panel">
        <div className="tk-grid">
          {field({ key: 's', label: 'بداية التنفيذ', req: 1, for: idOf('plan.start'), control: dateIn('plan.start', 'بداية التنفيذ') })}
          {field({ key: 'e', label: 'موعد الانتهاء من المنتج', req: 1, for: idOf('plan.end'), hint: C.days ? `مدة التنفيذ: ${ar(C.days, DAYS)}` : '', control: dateIn('plan.end', 'موعد الانتهاء') })}
        </div>
      </div>
      <div className="tk-panel">
        {panelHead('مراحل التنفيذ')}
        <div style={{ '--cols': '30px minmax(0,1.4fr) 150px 150px minmax(0,1.4fr) 36px' }} id="pd-phases">
          <div className="tk-rt-head"><span>#</span><span>المرحلة</span><span>من</span><span>إلى</span><span>المخرج</span><span /></div>
          <div className="tk-rt-body">
            {data.plan.phases.map((x, j) => {
              const q = `plan.phases.${j}.`;
              return (
                <div className="tk-rt-row" key={x.id}>
                  <div className="tk-cell"><span className="pd-pn">{j + 1}</span></div>
                  <div className="tk-cell"><span className="tk-cell-lbl">المرحلة</span>{area(`${q}task`, { label: `المرحلة ${j + 1}` })}</div>
                  <div className="tk-cell half"><span className="tk-cell-lbl">من</span>{dateIn(`${q}start`, `بداية المرحلة ${j + 1}`)}</div>
                  <div className="tk-cell half"><span className="tk-cell-lbl">إلى</span>{dateIn(`${q}end`, `نهاية المرحلة ${j + 1}`)}</div>
                  <div className="tk-cell"><span className="tk-cell-lbl">المخرج</span>{area(`${q}output`, { label: `مخرج المرحلة ${j + 1}`, ph: 'مثال: ملف تصميم نهائي' })}</div>
                  <div className="tk-cell act">{rm(() => update(n => { n.plan.phases.splice(j, 1); }), `حذف المرحلة ${j + 1}`)}</div>
                </div>
              );
            })}
          </div>
        </div>
        {!locked && <div className="tk-list-foot"><button type="button" className="tk-add" onClick={() => update(n => { n.plan.phases.push(MAKE.phase()); })}>＋ إضافة مرحلة</button></div>}
      </div>
    </section>
  );

  const renderFiles = () => (
    <section className="tk-sec" id="pd-s-files">
      {secHead('5', 'المرفقات والملاحظات', 'ملفات التصميم (CAD، SVG، PDF…) أو أي مستند داعم.', 'files')}
      <div className="tk-panel">
        <div className="tk-files">
          {data.attachments.map((f, j) => (
            <div className="tk-file" key={f.fileId}>
              <span aria-hidden="true">📎</span>
              <span className="name" title={f.name}>{f.name}</span>
              <span className="size">{f.size ? humanSize(f.size) : ''}</span>
              <button type="button" className="tk-ibtn" title="تنزيل" aria-label={`تنزيل ${f.name}`} onClick={() => download(f)}>⬇</button>
              {!locked && <button type="button" className="tk-ibtn danger" title="حذف" aria-label={`حذف ${f.name}`} onClick={() => dropFile('attachments', j)}>🗑</button>}
            </div>
          ))}
          {busy.files.map(n => <div className="tk-file busy" key={n}><span>⏳</span><span className="name">{n}</span><span className="size">جارٍ الرفع…</span></div>)}
          {!locked && (
            <label className="tk-up">
              ⬆ {data.attachments.length ? 'إضافة ملف آخر' : 'رفع ملف'}
              <input type="file" multiple hidden onChange={(e) => { upload(e.target.files, 'attachment'); e.target.value = ''; }} />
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
      <section className="tk-sec" id="pd-done">
        {secHead('✓', 'اكتمال الطلب', 'تُفحص الحقول آليًا. اضغط أي ملاحظة للانتقال إلى موضعها.', 'done')}
        <div className="tk-panel">
          <div className="tk-done-top">
            <b className="tk-big">{A.pct}%</b>
            <div><div className="tk-meter lg"><i style={{ width: `${A.pct}%` }} /></div><p className="tk-done-sum">{A.issues.length ? `عدد الملاحظات المتبقية: ${A.issues.length}.` : 'اكتملت جميع حقول الطلب.'}</p></div>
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
    { id: 'pd-s-header', n: '◆', t: 'بيانات المنتج', key: 'header' },
    { id: 'pd-s-idea', n: '1', t: 'الهدف والغرض', key: 'idea' },
    { id: 'pd-s-design', n: '2', t: 'التصميم والصور', key: 'design' },
    { id: 'pd-s-materials', n: '3', t: 'المواد والتكلفة', key: 'materials' },
    { id: 'pd-s-plan', n: '4', t: 'خطة التنفيذ', key: 'plan' },
    { id: 'pd-s-files', n: '5', t: 'المرفقات', key: 'files' },
    { id: 'pd-done', n: '✓', t: 'اكتمال الطلب', key: 'done' }
  ];
  const lastV = (doc.versions || [])[(doc.versions || []).length - 1];
  const returnedFrom = doc.status === 'returned' && lastV ? (doc.returnedBy === 'manager'
    ? { who: lastV.managerName || 'المدير', at: lastV.managerAt, text: lastV.managerComment }
    : { who: lastV.pmName || 'مسؤول إدارة المشاريع', at: lastV.pmAt, text: lastV.pmComment }) : null;
  const saveText = save.state === 'pending' ? 'جارٍ الحفظ…' : save.state === 'error' ? (save.msg || 'تعذّر الحفظ') : save.state === 'ok' ? `محفوظ · ${save.at?.toLocaleTimeString('ar-SA-u-nu-latn', { hour: 'numeric', minute: '2-digit' })}` : 'التعديلات تُحفظ تلقائيًا';
  const chips = [h.kind, h.section, has(h.quantity) ? `${h.quantity} قطعة` : '', C.days ? ar(C.days, DAYS) : '', ...data.design.techniques.slice(0, 3)].filter(Boolean);

  return (
    <Portal target={portalTarget}>
      <div ref={scrollRef} className={`tk tk-overlay pd ${hints ? '' : 'no-hints'}`} data-theme={theme} dir="rtl" lang="ar">
        <header className="tk-top">
          <button type="button" className="tk-btn ghost" onClick={close}>→ <span className="hide-sm">المنتجات</span></button>
          <div className="tk-top-title"><b>{h.name || 'منتج جديد'}</b><span className="mono">{docNo(doc)}</span></div>
          <span className="tk-sp" />
          <span className={`tk-save ${save.state === 'pending' ? 'pending' : save.state === 'error' ? 'err' : ''}`} role="status"><i aria-hidden="true" /><span className="hide-sm">{saveText}</span></span>
          {(doc.versions || []).length > 0 && <button type="button" className="tk-btn" onClick={() => setHistoryOpen(true)}>🕘 <span className="hide-sm">السجل</span></button>}
          <button type="button" className="tk-btn" onClick={preview} title="معاينة الطلب كما يُطبع">🖨 <span className="hide-sm">معاينة</span></button>
          {!locked && <button type="button" className="tk-btn primary" onClick={openSubmit}>📨 <span className="hide-sm">{resubmission ? 'إعادة الإرسال' : 'إرسال للمراجعة'}</span></button>}
        </header>

        <section className="tk-band" aria-label="ملخص الطلب">
          <div className="tk-band-in">
            <div>
              <p className="tk-eyebrow"><span>طلب إنشاء منتج · {docNo(doc)}</span></p>
              <h1 className={h.name ? '' : 'empty'}>{h.name || 'منتج بلا اسم'}</h1>
              <p className="tk-band-desc">صمّم منتجًا يُصنع في الفاب لاب: الهدف والغرض، والتصميم، والمواد والتكلفة، وخطة التنفيذ — ثم أرسله لمسؤول إدارة المشاريع ثم للمدير.</p>
              {chips.length > 0 && <ul className="tk-chips">{chips.map(c => <li key={c}>{c}</li>)}</ul>}
            </div>
            <dl className="tk-tblock">
              <div className="span"><dt>التكلفة التقديرية</dt><dd className="mono pd-amount">{money(C.total)} <small>ر.س</small></dd></div>
              <div><dt>الحالة</dt><dd>{statusOf(doc, true).label}</dd></div>
              <div><dt>الانتهاء</dt><dd>{data.plan.end ? fmtDay(data.plan.end) : '—'}</dd></div>
              <div className="span"><dt>اكتمال الطلب</dt><dd className="tk-pct"><span className="mono">{A.pct}%</span><span className="tk-meter"><i style={{ width: `${A.pct}%` }} /></span></dd></div>
            </dl>
          </div>
        </section>

        {(returnedFrom || locked || liveEdit) && (
          <div className="tk-wrap" style={{ display: 'grid', gap: 10 }}>
            {returnedFrom && (
              <div className="tk-note red">
                <span className="tk-note-ico">↩</span>
                <div>
                  <b>أعاد {returnedFrom.who} الطلب للتعديل (الإصدار {doc.currentVersion}) · {fmtDay(returnedFrom.at)}</b>
                  <div className="tk-quote">{returnedFrom.text}</div>
                  <div className="tk-muted-s" style={{ marginTop: 6 }}>عدّل ما يلزم ثم اضغط «إعادة الإرسال» — تُحفظ النسخة السابقة في السجل.</div>
                </div>
              </div>
            )}
            {locked && <div className="tk-note cyan"><span className="tk-note-ico">🔒</span><div><b>الطلب قيد المراجعة</b>لا يمكن تعديله حتى يصدر قرار المراجعة.</div></div>}
            {liveEdit && (
              <div className="tk-note cyan">
                <span className="tk-note-ico">✎</span>
                <div>
                  <b>{doc.status === 'approved' ? `تعديل طلب معتمد (الإصدار ${doc.currentVersion})` : `الطلب قيد المراجعة (الإصدار ${doc.currentVersion})`}</b>
                  عدّل ما تريد ثم اضغط «إعادة الإرسال» مع وصف ما عدّلته — يُرسل كإصدار جديد لمسؤول إدارة المشاريع ثم للمدير.
                  {doc.status === 'approved' ? ' يبقى الإصدار المعتمد في السجل حتى يُعتمد الجديد.' : ' يرى المراجِع الإصدار المرسل حتى تعيد الإرسال، فتبدأ مراجعته من جديد.'}
                  {' '}تُحفظ تعديلاتك تلقائيًا كمسودة ولا تصل للمراجعة إلا بعد إعادة الإرسال.
                </div>
              </div>
            )}
          </div>
        )}

        <div className="tk-layout">
          <nav className="tk-nav" aria-label="أقسام الطلب">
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
              <div className="row"><span>التكلفة</span><b className="mono">{money(C.total)}</b></div>
              <div className="row"><span>اكتمال الطلب</span><b>{A.pct}%</b></div>
              <div className="tk-meter"><i style={{ width: `${A.pct}%` }} /></div>
              <button type="button" className={`tk-linkbtn ${A.issues.length ? '' : 'ok'}`} onClick={() => goto('pd-done')}>{A.issues.length ? `${ar(A.issues.length, NOTES)} للمراجعة` : 'الطلب مكتمل'}</button>
              <label className="tk-hints-toggle"><input type="checkbox" checked={hints} onChange={(e) => setHints(e.target.checked)} /> إرشادات التعبئة</label>
            </div>
          </nav>
          <main className="tk-main">
            {renderHeader()}
            {renderIdea()}
            {renderDesign()}
            {renderMaterials()}
            {renderPlan()}
            {renderFiles()}
            {renderDone()}
          </main>
        </div>

        <datalist id="pd-dl-sections">{SECTIONS.map(x => <option key={x} value={x} />)}</datalist>

        {submitOpen && (
          <Modal onClose={() => !sending && setSubmitOpen(false)} labelledBy="pd-submit-title">
            <h3 id="pd-submit-title">{resubmission ? `إعادة إرسال طلب المنتج — الإصدار ${doc.currentVersion + 1}` : 'إرسال طلب المنتج للمراجعة'}</h3>
            <p>يُرسل طلب «{h.name}» بتكلفة <b>{money(C.total)} ر.س</b> إلى <b>{doc.pm || 'مسؤول إدارة المشاريع'}</b> للمراجعة، ثم إلى المدير للاعتماد النهائي. لا يمكن تعديله أثناء المراجعة.</p>
            <div className="tk-stat-row">
              <b>{A.pct}%</b>
              <div>
                <div>اكتمال الطلب</div>
                <div className="tk-muted-s">{A.issues.length ? `${ar(A.issues.length, NOTES)} لم تُستكمل بعد — يراها المراجعون أيضًا.` : 'جميع الحقول مكتملة.'}</div>
              </div>
            </div>
            <div className="tk-field">
              <label className="tk-lbl" htmlFor="pd-submit-note">{resubmission ? <>ما الذي عدّلته في هذا الإصدار؟ <span className="tk-req">*</span></> : 'ملاحظة للمراجِعة (اختياري)'}</label>
              <AutoArea id="pd-submit-note" rows={3} value={note} onChange={setNote} />
            </div>
            <div className="tk-modal-actions">
              <button type="button" className="tk-btn ghost" onClick={() => setSubmitOpen(false)} disabled={sending}>إلغاء</button>
              <button type="button" className="tk-btn primary" onClick={submit} disabled={sending || (resubmission && !note.trim())}>{sending ? 'جارٍ الإرسال…' : '📨 إرسال'}</button>
            </div>
          </Modal>
        )}

        {historyOpen && (
          <Modal onClose={() => setHistoryOpen(false)} labelledBy="pd-hist-title">
            <h3 id="pd-hist-title">سجل الإصدارات والملاحظات</h3>
            <KitHistory versions={doc.versions} currentVersion={doc.currentVersion} diff={diffData} the="الطلب"
              onView={(n) => printDocument(api, R.doc(id), { version: n }).catch(err => toast.error(errorText(err, 'تعذّر فتح الإصدار')))} />
            <div className="tk-modal-actions"><button type="button" className="tk-btn" onClick={() => setHistoryOpen(false)}>إغلاق</button></div>
          </Modal>
        )}
      </div>
    </Portal>
  );
};

export default ProductRequestEditor;

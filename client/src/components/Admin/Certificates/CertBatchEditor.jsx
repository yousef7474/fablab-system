import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'react-toastify';
import api from '../../../config/api';
import CertImport from './CertImport';
import CertDesignPicker, { newestDesign } from './CertDesignPicker';
import { I, PRINTER, EYE, PLUS, TRASH, BACK, UPLOAD, errMsg, fold, dayLabel, newId, openRender } from './certShared';

// Admin «الشهادات» → one workshop / meeting: the event, the wording and
// design, and the people; live preview; print everyone, a selection or one.

// A new set starts with the design chosen from «تصاميم الشهادات», else
// the last uploaded one, else the built-in design.
const blank = (meta, templateId) => ({
  title: '', eventType: 'workshop', eventDay: '',
  certificate: { ...meta.defaults, templateId: templateId || newestDesign(meta.templates)?.templateId || meta.defaults.templateId, kind: 'attendance', title: meta.kinds.find(k => k.key === 'attendance')?.title || 'شهادة حضور', body: meta.kinds.find(k => k.key === 'attendance')?.body || '' },
  people: [], source: { type: 'manual', id: '', label: '' }
});
const snapshot = (d) => JSON.stringify({ title: d.title, eventType: d.eventType, eventDay: d.eventDay || '', certificate: d.certificate, people: d.people, source: d.source });

const CertBatchEditor = ({ batchId, onBack, onCreated, initialTemplateId }) => {
  const [meta, setMeta] = useState(null);
  const [draft, setDraft] = useState(null);
  const [savedJson, setSavedJson] = useState('');
  const [saving, setSaving] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState(null); // Set of ids; null = everyone shown
  const [previewId, setPreviewId] = useState(null);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewBusy, setPreviewBusy] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const bodyRef = useRef(null);
  const backRef = useRef(onBack);
  backRef.current = onBack;

  const load = useCallback(async () => {
    try {
      const [{ data: m }, b] = await Promise.all([
        api.get('/certificates/meta'),
        batchId ? api.get(`/certificates/batches/${batchId}`).then(r => r.data) : Promise.resolve(null)
      ]);
      setMeta(m);
      const d = b ? { title: b.title, eventType: b.eventType, eventDay: b.eventDay || '', certificate: b.certificate, people: b.people || [], source: b.source || {} } : blank(m, initialTemplateId);
      setDraft(d);
      setSavedJson(b ? snapshot(d) : '');
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر التحميل'));
      backRef.current();
    }
  }, [batchId, initialTemplateId]);
  useEffect(() => { load(); }, [load]);
  const setTemplates = useCallback((templates) => setMeta(m => (m ? { ...m, templates } : m)), []);

  const dirty = !!draft && snapshot(draft) !== savedJson;
  const cert = draft?.certificate;
  const set = (k, v) => setDraft(d => ({ ...d, [k]: v }));
  const setC = (k, v) => setDraft(d => ({ ...d, certificate: { ...d.certificate, [k]: v } }));
  const setSigner = (i, k, v) => setDraft(d => ({ ...d, certificate: { ...d.certificate, signers: d.certificate.signers.map((s, j) => (j === i ? { ...s, [k]: v } : s)) } }));
  const setPerson = (id, k, v) => setDraft(d => ({ ...d, people: d.people.map(p => (p.id === id ? { ...p, [k]: v } : p)) }));

  const people = useMemo(() => draft?.people || [], [draft]);
  const shown = useMemo(() => { const n = fold(q); return people.filter(p => !n || fold(p.name).includes(n)); }, [people, q]);
  const isPicked = (id) => (picked ? picked.has(id) : true);
  const chosen = shown.filter(p => isPicked(p.id));
  const allOn = chosen.length === shown.length && shown.length > 0;
  const toggle = (id) => setPicked(prev => { const next = new Set(prev || shown.map(p => p.id)); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const toggleAll = () => setPicked(allOn ? new Set() : null);

  const tpl = (meta?.templates || []).find(t => t.templateId === cert?.templateId);
  const portrait = tpl?.orientation === 'portrait';

  // ── live preview ──
  const previewFor = people.find(p => p.id === previewId) || chosen[0] || people[0] || null;
  const previewKey = JSON.stringify([draft?.title, draft?.eventDay, cert, previewFor]);
  useEffect(() => {
    if (!draft) return undefined;
    let live = true;
    setPreviewBusy(true);
    const t = setTimeout(async () => {
      try {
        const { data } = await api.post('/certificates/render', {
          sample: true, title: draft.title || 'اسم الورشة أو اللقاء', eventDay: draft.eventDay, certificate: cert, people: previewFor ? [previewFor] : []
        }, { responseType: 'text' });
        if (live) setPreviewHtml(data);
      } catch (err) {
        if (live) toast.error(errMsg(err, 'تعذّرت المعاينة'));
      } finally {
        if (live) setPreviewBusy(false);
      }
    }, 450);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey]);

  const save = async (quiet) => {
    if (!draft.title.trim()) { toast.error('اكتب اسم الورشة أو اللقاء'); document.getElementById('crt-title')?.focus(); return null; }
    setSaving(true);
    try {
      const body = { ...draft, eventDay: draft.eventDay || null };
      const { data } = batchId ? await api.put(`/certificates/batches/${batchId}`, body) : await api.post('/certificates/batches', body);
      const d = { title: data.title, eventType: data.eventType, eventDay: data.eventDay || '', certificate: data.certificate, people: data.people, source: data.source };
      setDraft(d); setSavedJson(snapshot(d));
      if (!quiet) toast.success('حُفظت');
      if (!batchId) onCreated(data.batchId);
      return data.batchId;
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر الحفظ'));
      return null;
    } finally {
      setSaving(false);
    }
  };

  const printList = async (list) => {
    if (!list.length) { toast.error('اختر شخصًا واحدًا على الأقل'); return; }
    setPrinting(true);
    try {
      let id = batchId;
      if (dirty || !id) id = await save(true);
      if (!id) return;
      await openRender({ batchId: id, title: draft.title, eventDay: draft.eventDay, certificate: cert, people: draft.people, ids: list.map(p => p.id) });
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر تجهيز الشهادات'));
    } finally {
      setPrinting(false);
    }
  };

  const back = () => {
    if (dirty && !window.confirm('لم تُحفظ التعديلات. الخروج دون حفظ؟')) return;
    onBack();
  };

  const pickKind = (key) => {
    const k = meta.kinds.find(x => x.key === key);
    if (!k || key === cert.kind) return;
    const cur = meta.kinds.find(x => x.key === cert.kind);
    const custom = cur ? cert.body !== cur.body || cert.title !== cur.title : true;
    if (custom && !window.confirm('سيُستبدل عنوان الشهادة ونصها بنص النوع الجديد. متابعة؟')) return;
    setDraft(d => ({ ...d, certificate: { ...d.certificate, kind: key, title: k.title, body: k.body } }));
  };
  const insertToken = (token) => {
    const el = bodyRef.current;
    const text = `{${token}}`;
    if (!el) { setC('body', `${cert.body}${text}`); return; }
    const a = el.selectionStart ?? cert.body.length; const b = el.selectionEnd ?? a;
    setC('body', cert.body.slice(0, a) + text + cert.body.slice(b));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + text.length, a + text.length); });
  };

  const addName = () => {
    const name = newName.trim();
    if (!name) return;
    setDraft(d => ({ ...d, people: [...d.people, { id: newId(), name, gender: '' }] }));
    setNewName('');
  };
  const removePerson = (id) => {
    setDraft(d => ({ ...d, people: d.people.filter(p => p.id !== id) }));
    setPicked(prev => { if (!prev) return prev; const n = new Set(prev); n.delete(id); return n; });
  };
  const onImport = ({ list, mode, source, title, day }) => {
    setDraft(d => {
      const base = mode === 'replace' ? [] : d.people;
      const seen = new Set(base.map(p => fold(p.name)));
      const add = list.filter(p => { const k = fold(p.name); if (seen.has(k)) return false; seen.add(k); return true; }).map(p => ({ id: newId(), name: p.name, gender: p.gender || '' }));
      return {
        ...d,
        people: [...base, ...add],
        title: d.title || title || '',
        eventDay: d.eventDay || day || '',
        source: source || d.source
      };
    });
    setPicked(null);
    setImportOpen(false);
  };

  const usesDate = cert && /\{(تاريخ الفعالية|يوم الفعالية)\}/.test(cert.body);
  const g = (p) => p.gender || cert.defaultGender;

  if (!meta || !draft) return <div className="ffa-loading">جارٍ التحميل…</div>;
  return (
    <motion.div className="ffa-resp" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <div className="ffa-resp-head">
        <button type="button" className="ffa-btn ghost" onClick={back}>{BACK}الشهادات</button>
        <div className="ffa-resp-title">
          <h3>{draft.title || (batchId ? '…' : 'شهادات جديدة')}</h3>
          <span>{people.length} اسمًا · A4 {portrait ? 'طولي' : 'أفقي'} · {tpl?.name || 'التصميم الأساسي'}{dirty ? ' · تعديلات غير محفوظة' : ''}</span>
        </div>
        <div className="ffa-resp-tools">
          <button type="button" className="ffa-btn" onClick={() => save(false)} disabled={saving || (!dirty && !!batchId)}>{saving ? 'جارٍ الحفظ…' : dirty || !batchId ? 'حفظ' : '✓ محفوظة'}</button>
          <button type="button" className="ffa-btn primary" disabled={!chosen.length || printing} onClick={() => printList(chosen)}>
            {PRINTER}{printing ? 'جارٍ التجهيز…' : `طباعة الشهادات (${chosen.length})`}
          </button>
        </div>
      </div>

      <div className="ffa-cert-grid">
        <section className="ffa-cert-card ffa-cert-settings" aria-labelledby="crt-set">
          <header><h4 id="crt-set">الورشة أو اللقاء</h4></header>
          <label className="ffa-field">
            <span>الاسم كما يُطبع في الشهادة <b className="crt-req">*</b></span>
            <input id="crt-title" value={draft.title} maxLength={200} onChange={(e) => set('title', e.target.value)} placeholder="مثال: ورشة تصميم الدوائر الإلكترونية" />
          </label>
          <div className="ffa-field">
            <span>النوع</span>
            <div className="ffa-seg crt-types" role="radiogroup" aria-label="النوع">
              {meta.eventTypes.map(t => (
                <button key={t.key} type="button" role="radio" aria-checked={draft.eventType === t.key} className={draft.eventType === t.key ? 'on' : ''} onClick={() => set('eventType', t.key)}>{t.label}</button>
              ))}
            </div>
          </div>
          <label className="ffa-field">
            <span>التاريخ</span>
            <input type="date" value={draft.eventDay || ''} onChange={(e) => set('eventDay', e.target.value)} />
            <small>{draft.eventDay ? dayLabel(draft.eventDay) : usesDate ? '⚠️ حدّد التاريخ — النص يستخدمه' : 'اختياري'}</small>
          </label>

          <div className="crt-sep" />
          <CertDesignPicker value={cert.templateId} onChange={(id) => setC('templateId', id)} templates={meta.templates} onTemplates={setTemplates}
            label="تصميم الشهادة" hint="تُرفع التصاميم من «تصاميم الشهادات» — أحدثها أولًا." />

          <div className="crt-sep" />
          <div className="ffa-field">
            <span>نوع الشهادة</span>
            <div className="ffa-seg ffa-cert-kinds" role="radiogroup" aria-label="نوع الشهادة">
              {meta.kinds.map(k => (
                <button key={k.key} type="button" role="radio" aria-checked={cert.kind === k.key} className={cert.kind === k.key ? 'on' : ''} onClick={() => pickKind(k.key)}>{k.label}</button>
              ))}
            </div>
          </div>
          <div className="ffa-cert-two">
            <label className="ffa-field"><span>عنوان الشهادة</span><input value={cert.title} maxLength={60} onChange={(e) => setC('title', e.target.value)} /></label>
            <label className="ffa-field"><span>العبارة قبل الاسم</span><input value={cert.intro} maxLength={120} onChange={(e) => setC('intro', e.target.value)} /></label>
          </div>
          <label className="ffa-field">
            <span>نص الشهادة</span>
            <textarea ref={bodyRef} rows={6} value={cert.body} maxLength={1500} onChange={(e) => setC('body', e.target.value)} />
            <small>اضغط لإدراج بيانات في موضع المؤشر. <b>[قام/قامت]</b> يُختار حسب جنس الشخص، والسطر الفارغ يفصل الفقرات.</small>
          </label>
          <div className="ffa-cert-tokens" aria-label="بيانات الشهادة">
            {meta.tokens.filter(t => t !== 'الاسم').map(t => <button key={t} type="button" onClick={() => insertToken(t)}>{`{${t}}`}</button>)}
          </div>

          <div className="ffa-field">
            <span>اللقب قبل الاسم</span>
            <div className="ffa-seg" role="radiogroup" aria-label="اللقب قبل الاسم">
              {[['gender', 'حسب الجنس'], ['none', 'بدون']].map(([k, l]) => (
                <button key={k} type="button" role="radio" aria-checked={(cert.honorific === 'field' ? 'none' : cert.honorific) === k} className={(cert.honorific === 'field' ? 'none' : cert.honorific) === k ? 'on' : ''} onClick={() => setC('honorific', k)}>{l}</button>
              ))}
            </div>
          </div>
          {cert.honorific === 'gender' && (
            <div className="ffa-cert-two">
              <label className="ffa-field"><span>للرجال</span><input value={cert.honorificM} maxLength={30} onChange={(e) => setC('honorificM', e.target.value)} placeholder="الأستاذ" /></label>
              <label className="ffa-field"><span>للنساء</span><input value={cert.honorificF} maxLength={30} onChange={(e) => setC('honorificF', e.target.value)} placeholder="الأستاذة" /></label>
            </div>
          )}
          <div className="ffa-field">
            <span>الصيغة لمن لم يُحدَّد جنسه</span>
            <div className="ffa-seg" role="radiogroup" aria-label="الجنس الافتراضي">
              {[['m', 'مذكر'], ['f', 'مؤنث']].map(([k, l]) => (
                <button key={k} type="button" role="radio" aria-checked={cert.defaultGender === k} className={cert.defaultGender === k ? 'on' : ''} onClick={() => setC('defaultGender', k)}>{l}</button>
              ))}
            </div>
          </div>
          <div className="ffa-cert-signers">
            <span className="ffa-mini-label">التوقيعات <small>— بنفس ترتيبها في الشهادة (اليمين أولًا)</small></span>
            {cert.signers.map((s, i) => (
              <div key={i} className="ffa-cert-two">
                <input value={s.title} maxLength={80} onChange={(e) => setSigner(i, 'title', e.target.value)} aria-label={`المنصب ${i + 1}`} placeholder="المنصب" />
                <input value={s.name} maxLength={80} onChange={(e) => setSigner(i, 'name', e.target.value)} aria-label={`الاسم ${i + 1}`} placeholder="الاسم" />
              </div>
            ))}
            <label className="ffa-field ffa-cert-stamp"><span>عبارة الختم</span><input value={cert.stamp} maxLength={30} onChange={(e) => setC('stamp', e.target.value)} /></label>
          </div>
        </section>

        <div className="ffa-cert-side">
          <section className="ffa-cert-card ffa-cert-preview" aria-label="معاينة الشهادة">
            <header>
              <h4>المعاينة</h4>
              <small>{previewFor ? previewFor.name : 'مثال'}{previewBusy ? ' · …' : ''}</small>
            </header>
            <div className={`ffa-cert-frame${portrait ? ' portrait' : ''}`}>
              {previewHtml ? <iframe title="معاينة الشهادة" srcDoc={previewHtml} /> : <div className="ffa-loading small">جارٍ تجهيز المعاينة…</div>}
            </div>
          </section>

          <section className="ffa-cert-card ffa-cert-people" aria-labelledby="crt-ppl">
            <header>
              <h4 id="crt-ppl">المستفيدون <small className="crt-count">{people.length}</small></h4>
              <button type="button" className="ffa-btn sm" onClick={() => setImportOpen(true)}>{UPLOAD}استيراد أسماء</button>
            </header>
            <form className="crt-add" onSubmit={(e) => { e.preventDefault(); addName(); }}>
              <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="اكتب اسمًا ثم Enter" aria-label="اسم جديد" maxLength={120} />
              <button type="submit" className="ffa-btn sm" disabled={!newName.trim()}>{PLUS}إضافة</button>
            </form>
            {people.length > 6 && (
              <label className="ffa-search">
                <I><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></I>
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث بالاسم" aria-label="بحث" />
              </label>
            )}
            {!people.length ? (
              <div className="ffa-empty small">
                <span>🎓</span><b>لا توجد أسماء بعد</b>
                اكتب الأسماء واحدًا واحدًا، أو «استيراد أسماء» من قائمة ملصوقة أو ملف Excel أو طلاب ورشة أو نموذج فاب لاب.
              </div>
            ) : (
              <>
                <label className="ffa-cert-all">
                  <input type="checkbox" checked={allOn} onChange={toggleAll} />
                  <span>تحديد الكل ({chosen.length} من {shown.length})</span>
                </label>
                <ul className="ffa-cert-list">
                  {shown.map(p => {
                    const on = isPicked(p.id);
                    return (
                      <li key={p.id} className={`${on ? 'on' : ''}${previewFor?.id === p.id ? ' cur' : ''}`}>
                        <input type="checkbox" checked={on} onChange={() => toggle(p.id)} aria-label={`تحديد ${p.name}`} />
                        <div className="who">
                          <input value={p.name} onChange={(e) => setPerson(p.id, 'name', e.target.value)} aria-label="الاسم كما سيُطبع" maxLength={120} />
                        </div>
                        <div className="ffa-cert-g" role="radiogroup" aria-label="الجنس">
                          {[['m', 'ذ'], ['f', 'أ']].map(([k, l]) => (
                            <button key={k} type="button" role="radio" aria-checked={g(p) === k} className={`${g(p) === k ? 'on' : ''}${!p.gender && g(p) === k ? ' auto' : ''}`}
                              title={k === 'm' ? 'مذكر' : 'مؤنث'} onClick={() => setPerson(p.id, 'gender', k)}>{l}</button>
                          ))}
                        </div>
                        <button type="button" className="ffa-btn ghost sm icon" onClick={() => setPreviewId(p.id)} title="معاينة" aria-label={`معاينة شهادة ${p.name}`}>{EYE}</button>
                        <button type="button" className="ffa-btn sm icon" onClick={() => printList([p])} disabled={printing} title="طباعة شهادته" aria-label={`طباعة شهادة ${p.name}`}>{PRINTER}</button>
                        <button type="button" className="ffa-btn ghost sm icon crt-del" onClick={() => removePerson(p.id)} title="حذف من القائمة" aria-label={`حذف ${p.name}`}>{TRASH}</button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </section>
        </div>
      </div>

      <AnimatePresence>
        {importOpen && <CertImport onClose={() => setImportOpen(false)} onImport={onImport} hasPeople={people.length > 0} />}
      </AnimatePresence>
    </motion.div>
  );
};

export default CertBatchEditor;

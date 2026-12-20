import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { toast } from 'react-toastify';
import api from '../../config/api';
import './FabFormCertificates.css';

// Admin "نماذج فاب لاب" → «الشهادات»: the FabLab certificate (the Canva
// design, A4 landscape) for the form's people — each printed with the
// person's name and the form's details. The manager sets the type and
// texts; any admin previews and prints (everyone, those who attended, or
// a selection), and may adjust a name or gender before printing.
// Rendering: server/utils/fabFormCertificate.js. Lives inside FabFormsTab (.ffa).

const I = ({ d, children }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d ? <path d={d} /> : children}</svg>
);
const errMsg = (err, fallback) => {
  const d = err?.response?.data;
  if (typeof d === 'string') { try { const j = JSON.parse(d); return j.messageAr || j.message || fallback; } catch { return fallback; } }
  return d?.messageAr || d?.message || fallback;
};
const NO_ANSWER = ['section', 'note'];
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const fold = (s) => String(s || '').toLowerCase()
  .replace(/[٠-٩]/g, ch => String(AR_DIGITS.indexOf(ch)))
  .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/[ً-ْ]/g, '').trim();
const dayLabel = (day) => (day ? new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`)) : '');
const PRINTER = <I><path d="M6 9V2h12v7" /><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><rect x="6" y="14" width="12" height="8" rx="1" /></I>;
const EYE = <I><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></I>;

// Opens the tab inside the click (popup blockers), then fills it.
const openPrint = async (body, formId) => {
  const w = window.open('', '_blank');
  if (w) w.document.write('<p dir="rtl" style="font-family:sans-serif;padding:24px">جارٍ تجهيز الشهادات للطباعة…</p>');
  try {
    const { data } = await api.post(`/fablab-forms/${formId}/certificates`, { ...body, autoPrint: true }, { responseType: 'text' });
    if (!w) return;
    w.document.open(); w.document.write(data); w.document.close();
  } catch (err) {
    if (w) w.close();
    throw err;
  }
};

const FabFormCertificates = ({ formId, manager, onBack }) => {
  const [data, setData] = useState(null); // { form, responses }
  const [meta, setMeta] = useState(null); // { certificate, kinds, tokens, eventDay, licensedFont }
  const [draft, setDraft] = useState(null);
  const [savedJson, setSavedJson] = useState('');
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState('all'); // all | came | absent
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState(null); // Set of responseIds; null = everyone shown
  const [overrides, setOverrides] = useState({}); // { [responseId]: { name, gender } }
  const [previewId, setPreviewId] = useState(null);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewBusy, setPreviewBusy] = useState(false);
  const [printing, setPrinting] = useState(false);
  const bodyRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const [r, c] = await Promise.all([api.get(`/fablab-forms/${formId}/responses`), api.get(`/fablab-forms/${formId}/certificate`)]);
      setData(r.data);
      setMeta(c.data);
      const { saved, ...cert } = c.data.certificate;
      setDraft(cert);
      setSavedJson(saved ? JSON.stringify(cert) : '');
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر تحميل الشهادات'));
      setData({ form: null, responses: [] });
    }
  }, [formId]);
  useEffect(() => { load(); }, [load]);

  const form = data?.form;
  const fields = useMemo(() => (form?.fields || []).filter(f => !NO_ANSWER.includes(f.type) && f.label), [form]);
  const textFields = fields.filter(f => ['short', 'radio', 'dropdown'].includes(f.type));
  const hasAttendance = (data?.responses || []).some(r => (r.attended || []).length) || (form?.attendDays || []).length > 0;
  const dirty = !!draft && JSON.stringify(draft) !== savedJson;

  const people = useMemo(() => (data?.responses || []).slice().reverse(), [data]); // oldest first, like the register
  const shown = useMemo(() => {
    const needle = fold(q);
    return people.filter(r => (filter === 'came' ? (r.attended || []).length : filter === 'absent' ? !(r.attended || []).length : true)
      && (!needle || fold(`${r.respondentName || ''} ${r.reference} ${overrides[r.responseId]?.name || ''}`).includes(needle)));
  }, [people, filter, q, overrides]);
  const isPicked = (id) => (picked ? picked.has(id) : true);
  const chosen = shown.filter(r => isPicked(r.responseId));
  const counts = useMemo(() => ({
    all: people.length,
    came: people.filter(r => (r.attended || []).length).length,
    absent: people.filter(r => !(r.attended || []).length).length
  }), [people]);

  // ── live preview (debounced) ──
  const previewFor = previewId || chosen[0]?.responseId || people[0]?.responseId || null;
  const previewKey = JSON.stringify([draft, previewFor, previewFor ? overrides[previewFor] : null]);
  useEffect(() => {
    if (!draft || !data) return undefined;
    let live = true;
    setPreviewBusy(true);
    const t = setTimeout(async () => {
      try {
        const { data: html } = await api.post(`/fablab-forms/${formId}/certificates`, {
          sample: true, certificate: draft, responseIds: previewFor ? [previewFor] : [], overrides
        }, { responseType: 'text' });
        if (live) setPreviewHtml(html);
      } catch (err) {
        if (live) toast.error(errMsg(err, 'تعذّرت المعاينة'));
      } finally {
        if (live) setPreviewBusy(false);
      }
    }, 450);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey, formId, !!data]);

  const set = (k, v) => setDraft(d => ({ ...d, [k]: v }));
  const setSigner = (i, k, v) => setDraft(d => ({ ...d, signers: d.signers.map((s, j) => (j === i ? { ...s, [k]: v } : s)) }));
  const pickKind = (key) => {
    const k = meta.kinds.find(x => x.key === key);
    if (!k || key === draft.kind) return;
    const cur = meta.kinds.find(x => x.key === draft.kind);
    const custom = cur ? draft.body !== cur.body || draft.title !== cur.title : true;
    if (custom && !window.confirm('سيُستبدل عنوان الشهادة ونصها بنص النوع الجديد. متابعة؟')) return;
    setDraft(d => ({ ...d, kind: key, title: k.title, body: k.body }));
  };
  const insertToken = (token) => {
    const el = bodyRef.current;
    const text = `{${token}}`;
    if (!el) { set('body', `${draft.body}${text}`); return; }
    const a = el.selectionStart ?? draft.body.length; const b = el.selectionEnd ?? a;
    const next = draft.body.slice(0, a) + text + draft.body.slice(b);
    set('body', next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + text.length, a + text.length); });
  };

  const save = async () => {
    setSaving(true);
    try {
      const { data: d } = await api.put(`/fablab-forms/${formId}/certificate`, { certificate: draft });
      const { saved, ...cert } = d.certificate;
      setDraft(cert); setSavedJson(JSON.stringify(cert));
      toast.success('حُفظت إعدادات الشهادة');
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر الحفظ'));
    } finally {
      setSaving(false);
    }
  };

  const printList = async (list) => {
    if (!list.length) { toast.error('اختر شخصًا واحدًا على الأقل'); return; }
    setPrinting(true);
    try {
      await openPrint({ responseIds: list.map(r => r.responseId), overrides, certificate: draft }, formId);
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر تجهيز الشهادات'));
    } finally {
      setPrinting(false);
    }
  };

  const toggle = (id) => setPicked(prev => {
    const next = new Set(prev || shown.map(r => r.responseId));
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const allOn = chosen.length === shown.length && shown.length > 0;
  const toggleAll = () => setPicked(allOn ? new Set() : null);
  const setOverride = (id, k, v) => setOverrides(o => ({ ...o, [id]: { ...(o[id] || {}), [k]: v } }));

  const usesDate = draft && /\{(تاريخ الفعالية|يوم الفعالية)\}/.test(draft.body);

  return (
    <motion.div className="ffa-resp ffa-cert" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <div className="ffa-resp-head">
        <button type="button" className="ffa-btn ghost" onClick={onBack}>
          <I d="m9 18 6-6-6-6" />الردود
        </button>
        <div className="ffa-resp-title">
          <h3>الشهادات · {form?.title || '…'}</h3>
          <span>{data && meta && draft ? `${people.length} مسجّلًا · مقاس A4 ${(meta.templates || []).find(t => t.templateId === draft.templateId)?.orientation === 'portrait' ? 'طولي' : 'أفقي'} · ${(meta.templates || []).find(t => t.templateId === draft.templateId)?.name || 'التصميم الأساسي'}` : ''}</span>
        </div>
        <div className="ffa-resp-tools">
          <button type="button" className="ffa-btn primary" disabled={!chosen.length || printing || !draft} onClick={() => printList(chosen)}>
            {PRINTER}{printing ? 'جارٍ التجهيز…' : `طباعة الشهادات (${chosen.length})`}
          </button>
        </div>
      </div>

      {!data || !meta || !draft ? <div className="ffa-loading">جارٍ التحميل…</div> : !form ? null : (
        <div className="ffa-cert-grid">
          {/* ── settings ── */}
          <section className="ffa-cert-card ffa-cert-settings" aria-labelledby="ffa-cert-set">
            <header>
              <h4 id="ffa-cert-set">إعدادات الشهادة</h4>
              {manager
                ? <button type="button" className="ffa-btn primary sm" onClick={save} disabled={saving || (!dirty && !!savedJson)}>{saving ? 'جارٍ الحفظ…' : dirty || !savedJson ? 'حفظ الإعدادات' : '✓ محفوظة'}</button>
                : <small>يحفظها المدير — تعديلاتك هنا للطباعة الآن فقط</small>}
            </header>

            <label className="ffa-field">
              <span>التصميم</span>
              <select value={draft.templateId} onChange={(e) => set('templateId', e.target.value)}>
                {(meta.templates || []).map(t => <option key={t.templateId} value={t.templateId}>{t.name}{t.orientation === 'portrait' ? ' · طولي' : ''}</option>)}
                {!(meta.templates || []).some(t => t.templateId === draft.templateId) && <option value={draft.templateId}>التصميم الأساسي (المحفوظ حُذف)</option>}
              </select>
              <small>تُضاف التصاميم من تبويب «الشهادات» ← «تصاميم الشهادات».</small>
            </label>
            <div className="ffa-field">
              <span>نوع الشهادة</span>
              <div className="ffa-seg ffa-cert-kinds" role="radiogroup" aria-label="نوع الشهادة">
                {meta.kinds.map(k => (
                  <button key={k.key} type="button" role="radio" aria-checked={draft.kind === k.key} className={draft.kind === k.key ? 'on' : ''} onClick={() => pickKind(k.key)}>{k.label}</button>
                ))}
              </div>
            </div>
            <div className="ffa-cert-two">
              <label className="ffa-field"><span>عنوان الشهادة</span><input value={draft.title} maxLength={60} onChange={(e) => set('title', e.target.value)} /></label>
              <label className="ffa-field"><span>العبارة قبل الاسم</span><input value={draft.intro} maxLength={120} onChange={(e) => set('intro', e.target.value)} /></label>
            </div>
            <label className="ffa-field">
              <span>نص الشهادة</span>
              <textarea ref={bodyRef} rows={6} value={draft.body} maxLength={1500} onChange={(e) => set('body', e.target.value)} />
              <small>اضغط لإدراج بيانات من النموذج في موضع المؤشر. <b>[قام/قامت]</b> يُختار حسب جنس الشخص، والسطر الفارغ يفصل الفقرات.</small>
            </label>
            <div className="ffa-cert-tokens" aria-label="بيانات النموذج">
              {meta.tokens.filter(t => t !== 'الاسم').map(t => <button key={t} type="button" onClick={() => insertToken(t)}>{`{${t}}`}</button>)}
              {fields.map(f => <button key={f.id} type="button" className="q" onClick={() => insertToken(f.label.trim())} title="إجابة الشخص على هذا السؤال">{`{${f.label.trim()}}`}</button>)}
            </div>

            <div className="ffa-cert-two">
              <label className="ffa-field">
                <span>تاريخ الفعالية</span>
                <input type="date" value={draft.date} onChange={(e) => set('date', e.target.value)} />
                <small>{draft.date ? dayLabel(draft.date) : meta.eventDay ? `من أيام التحضير: ${dayLabel(meta.eventDay)}` : usesDate ? '⚠️ حدّد التاريخ — النص يستخدمه' : 'اختياري'}</small>
              </label>
              <label className="ffa-field">
                <span>الاسم من</span>
                <select value={draft.nameFieldId} onChange={(e) => set('nameFieldId', e.target.value)}>
                  <option value="">الاسم المسجَّل (تلقائيًا)</option>
                  {textFields.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
                </select>
              </label>
            </div>

            <div className="ffa-field">
              <span>اللقب قبل الاسم</span>
              <div className="ffa-seg" role="radiogroup" aria-label="اللقب قبل الاسم">
                {[['gender', 'حسب الجنس'], ['field', 'من سؤال في النموذج'], ['none', 'بدون']].map(([k, l]) => (
                  <button key={k} type="button" role="radio" aria-checked={draft.honorific === k} className={draft.honorific === k ? 'on' : ''} onClick={() => set('honorific', k)}>{l}</button>
                ))}
              </div>
            </div>
            {draft.honorific === 'gender' && (
              <div className="ffa-cert-two">
                <label className="ffa-field"><span>للرجال</span><input value={draft.honorificM} maxLength={30} onChange={(e) => set('honorificM', e.target.value)} placeholder="الأستاذ" /></label>
                <label className="ffa-field"><span>للنساء</span><input value={draft.honorificF} maxLength={30} onChange={(e) => set('honorificF', e.target.value)} placeholder="الأستاذة" /></label>
              </div>
            )}
            {draft.honorific === 'field' && (
              <label className="ffa-field">
                <span>سؤال اللقب</span>
                <select value={draft.honorificFieldId} onChange={(e) => set('honorificFieldId', e.target.value)}>
                  <option value="">— اختر السؤال —</option>
                  {textFields.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
                </select>
              </label>
            )}
            <div className="ffa-cert-two">
              <label className="ffa-field">
                <span>الجنس من</span>
                <select value={draft.genderFieldId} onChange={(e) => set('genderFieldId', e.target.value)}>
                  <option value="">لا يوجد سؤال</option>
                  {textFields.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
                </select>
              </label>
              <div className="ffa-field">
                <span>{draft.genderFieldId ? 'عند عدم الإجابة' : 'الصيغة للجميع'}</span>
                <div className="ffa-seg" role="radiogroup" aria-label="الجنس الافتراضي">
                  {[['m', 'مذكر'], ['f', 'مؤنث']].map(([k, l]) => (
                    <button key={k} type="button" role="radio" aria-checked={draft.defaultGender === k} className={draft.defaultGender === k ? 'on' : ''} onClick={() => set('defaultGender', k)}>{l}</button>
                  ))}
                </div>
              </div>
            </div>

            <div className="ffa-cert-signers">
              <span className="ffa-mini-label">التوقيعات <small>— بنفس ترتيبها في الشهادة (اليمين فوق التوقيع)</small></span>
              {draft.signers.map((s, i) => (
                <div key={i} className="ffa-cert-two">
                  <input value={s.title} maxLength={80} onChange={(e) => setSigner(i, 'title', e.target.value)} aria-label={`المنصب ${i + 1}`} placeholder="المنصب" />
                  <input value={s.name} maxLength={80} onChange={(e) => setSigner(i, 'name', e.target.value)} aria-label={`الاسم ${i + 1}`} placeholder="الاسم" />
                </div>
              ))}
              <label className="ffa-field ffa-cert-stamp"><span>عبارة الختم</span><input value={draft.stamp} maxLength={30} onChange={(e) => set('stamp', e.target.value)} /></label>
            </div>
            {!meta.licensedFont && (
              <p className="ffa-cert-font">الخط: <b>Readex Pro</b> بديلًا عن خط التصميم الأصلي Avenir Next Arabic (خط مرخّص). يُستخدم الأصلي تلقائيًا عند إضافة ملفاته المرخّصة إلى الخادم أو تثبيته على جهاز الطباعة.</p>
            )}
          </section>

          <div className="ffa-cert-side">
            {/* ── preview ── */}
            <section className="ffa-cert-card ffa-cert-preview" aria-label="معاينة الشهادة">
              <header>
                <h4>المعاينة</h4>
                <small>{previewFor ? (overrides[previewFor]?.name || people.find(r => r.responseId === previewFor)?.respondentName || '') : 'مثال'}{previewBusy ? ' · …' : ''}</small>
              </header>
              <div className={`ffa-cert-frame${(meta.templates || []).find(t => t.templateId === draft.templateId)?.orientation === 'portrait' ? ' portrait' : ''}`}>
                {previewHtml
                  ? <iframe title="معاينة الشهادة" srcDoc={previewHtml} />
                  : <div className="ffa-loading small">جارٍ تجهيز المعاينة…</div>}
              </div>
            </section>

            {/* ── people ── */}
            <section className="ffa-cert-card ffa-cert-people" aria-labelledby="ffa-cert-ppl">
              <header>
                <h4 id="ffa-cert-ppl">المستفيدون</h4>
                <label className="ffa-search">
                  <I><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></I>
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث بالاسم أو رقم التسجيل" aria-label="بحث" />
                </label>
              </header>
              {hasAttendance && (
                <div className="ffa-filter" role="tablist" aria-label="من يستلم الشهادة">
                  {[['all', 'الكل'], ['came', 'حضروا'], ['absent', 'لم يحضروا']].map(([k, l]) => (
                    <button key={k} type="button" role="tab" aria-selected={filter === k} className={filter === k ? 'on' : ''} onClick={() => { setFilter(k); setPicked(null); }}>{l}<i>{counts[k]}</i></button>
                  ))}
                </div>
              )}
              {!people.length ? (
                <div className="ffa-empty small"><span>🎓</span><b>لا يوجد مسجّلون بعد</b>تظهر هنا أسماء من سجّلوا في النموذج لطباعة شهاداتهم.</div>
              ) : (
                <>
                  <label className="ffa-cert-all">
                    <input type="checkbox" checked={allOn} onChange={toggleAll} />
                    <span>تحديد الكل ({chosen.length} من {shown.length})</span>
                  </label>
                  <ul className="ffa-cert-list">
                    {shown.map(r => {
                      const o = overrides[r.responseId] || {};
                      const on = isPicked(r.responseId);
                      return (
                        <li key={r.responseId} className={`${on ? 'on' : ''}${previewFor === r.responseId ? ' cur' : ''}`}>
                          <input type="checkbox" checked={on} onChange={() => toggle(r.responseId)} aria-label={`تحديد ${r.respondentName || r.reference}`} />
                          <div className="who">
                            <input value={o.name || ''} onChange={(e) => setOverride(r.responseId, 'name', e.target.value)} placeholder={r.respondentName || 'بدون اسم'}
                              aria-label="الاسم كما سيُطبع" title="اتركه فارغًا ليُطبع الاسم واللقب تلقائيًا" />
                            <small>
                              <span className="ffa-ref" dir="ltr">{r.reference}</span>
                              {hasAttendance && <span className={`ffa-paychip ${(r.attended || []).length ? 'verified' : 'rejected'}`}>{(r.attended || []).length ? 'حضر' : 'لم يحضر'}</span>}
                            </small>
                          </div>
                          <div className="ffa-cert-g" role="radiogroup" aria-label="الجنس">
                            {[['', 'تلقائي'], ['m', 'ذ'], ['f', 'أ']].map(([k, l]) => (
                              <button key={k || 'auto'} type="button" role="radio" aria-checked={(o.gender || '') === k} className={(o.gender || '') === k ? 'on' : ''}
                                title={k === 'm' ? 'مذكر' : k === 'f' ? 'مؤنث' : 'حسب إجابته'} onClick={() => setOverride(r.responseId, 'gender', k)}>{l}</button>
                            ))}
                          </div>
                          <button type="button" className="ffa-btn ghost sm icon" onClick={() => setPreviewId(r.responseId)} title="معاينة" aria-label={`معاينة شهادة ${r.respondentName || r.reference}`}>{EYE}</button>
                          <button type="button" className="ffa-btn sm icon" onClick={() => printList([r])} disabled={printing} title="طباعة شهادته" aria-label={`طباعة شهادة ${r.respondentName || r.reference}`}>{PRINTER}</button>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </section>
          </div>
        </div>
      )}
    </motion.div>
  );
};

export default FabFormCertificates;

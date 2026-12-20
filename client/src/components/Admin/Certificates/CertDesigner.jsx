import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'react-toastify';
import api from '../../../config/api';
import { I, BACK, EYE, PRINTER, UPLOAD, TRASH, errMsg, useArt, googleFont, customFont, fontStack, openRender, SAMPLE, uploadArt, checkArtFile, ART_TYPES } from './certShared';

// «تصاميم الشهادات» → one design: the artwork with a box for each text
// (title, intro, name, body, the two signatories, the stamp). Drag a box
// to move it, its corners to resize; arrows nudge (Shift: ×10). The panel
// sets the size (pt on the printed A4), weight, colour, alignment and the
// font. Positions are kept in the image's own pixels, as the renderer
// (server/utils/fabFormCertificate.js) reads them.

const COLORS = ['#092859', '#fa136e', '#373941', '#000000', '#ffffff', '#b8862b', '#0e7490', '#15803d'];
const SNAP = 6; // screen px
const r1 = (v) => Math.round(v * 10) / 10;

const CertDesigner = ({ tpl, fonts, fields, onBack, onSaved }) => {
  const [t, setT] = useState(tpl);
  const [name, setName] = useState(tpl.name);
  const [font, setFont] = useState(tpl.font);
  const [layout, setLayout] = useState(tpl.layout);
  const [saved, setSaved] = useState(() => JSON.stringify({ name: tpl.name, font: tpl.font, layout: tpl.layout }));
  const [sel, setSel] = useState('name');
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState('');
  const [family, setFamily] = useState('');
  const [guide, setGuide] = useState(false);
  const [over, setOver] = useState('');
  const [preview, setPreview] = useState(null); // html | 'loading'
  const [cw, setCw] = useState(0);
  const wrapRef = useRef(null);
  const artRef = useRef(null);
  const fontRef = useRef({});
  const drag = useRef(null);
  const art = useArt(t.artUrl);

  const W = t.width; const H = t.height;
  const s = cw ? cw / W : 0;
  const sRef = useRef(s); sRef.current = s;
  const dirty = JSON.stringify({ name, font, layout }) !== saved;
  const pageW = (t.orientation === 'portrait' ? 210 : 297) * 96 / 25.4;
  const toPt = (size) => r1(size * (pageW / W) * 0.75);
  const fromPt = (pt) => pt / (0.75 * (pageW / W));

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setCw(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // the design's font, in this page
  useEffect(() => {
    let live = true;
    if (font === 'custom') customFont(t.templateId, t.fonts, new Date(t.updatedAt || 0).getTime()).then(f => { if (live) setFamily(f); });
    else googleFont(font === 'FabCert' ? 'Readex Pro' : font);
    return () => { live = false; };
  }, [font, t]);
  const stack = fontStack({ font }, family);

  // ── drag / resize ──
  useEffect(() => {
    const move = (e) => {
      const d = drag.current;
      if (!d || !sRef.current) return;
      const k = sRef.current;
      const dx = (e.clientX - d.x0) / k; const dy = (e.clientY - d.y0) / k;
      let { x, y, w, h } = d.b0;
      let snapped = false;
      if (d.mode === 'move') {
        x += dx; y += dy;
        if (Math.abs((x + w / 2 - W / 2) * k) < SNAP) { x = W / 2 - w / 2; snapped = true; }
      } else {
        if (d.mode.includes('e')) w += dx;
        if (d.mode.includes('w')) { x += dx; w -= dx; }
        if (d.mode.includes('s')) h += dy;
        if (d.mode.includes('n')) { y += dy; h -= dy; }
        if (w < 12) { if (d.mode.includes('w')) x -= 12 - w; w = 12; }
        if (h < 8) { if (d.mode.includes('n')) y -= 8 - h; h = 8; }
      }
      w = Math.min(w, W); h = Math.min(h, H);
      x = Math.min(Math.max(0, x), W - w); y = Math.min(Math.max(0, y), H - h);
      setGuide(snapped);
      setLayout(l => ({ ...l, [d.key]: { ...l[d.key], x: r1(x), y: r1(y), w: r1(w), h: r1(h) } }));
    };
    const up = () => { drag.current = null; setGuide(false); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
  }, [W, H]);
  const start = (e, key, mode) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    setSel(key);
    drag.current = { key, mode, x0: e.clientX, y0: e.clientY, b0: { ...layout[key] } };
  };
  const nudge = (e) => {
    const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (!dirs[e.key] || !sel) return;
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    const [dx, dy] = dirs[e.key];
    setLayout(l => {
      const b = l[sel];
      return { ...l, [sel]: { ...b, x: r1(Math.min(Math.max(0, b.x + dx * step), W - b.w)), y: r1(Math.min(Math.max(0, b.y + dy * step), H - b.h)) } };
    });
  };
  const setBox = (k, v) => setLayout(l => ({ ...l, [sel]: { ...l[sel], [k]: v } }));

  // text longer than its box (the print shrinks it to fit)
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el || !s) return;
    // as the print measures it: a line by its width, the body by its height, a signatory by each line
    const list = [...el.querySelectorAll('.crt-box')].filter(b => {
      const txt = b.querySelector('.crt-box-text');
      if (!txt) return false;
      if (b.classList.contains('fit-line')) return txt.scrollWidth > txt.clientWidth + 1;
      if (b.classList.contains('fit-box')) return (txt.firstElementChild?.offsetHeight || 0) > txt.clientHeight + 1;
      return [...txt.children].some(x => x.scrollWidth > x.clientWidth + 1);
    }).map(b => b.dataset.key).join(',');
    if (list !== over) setOver(list);
  }, [s, layout, font, family, art, over]);

  const save = useCallback(async (quiet) => {
    if (!name.trim()) { toast.error('اكتب اسم التصميم'); return false; }
    setSaving(true);
    try {
      const { data } = await api.put(`/certificates/templates/${t.templateId}`, { name, font, layout });
      setT(data.template); setLayout(data.template.layout); setName(data.template.name); setFont(data.template.font);
      setSaved(JSON.stringify({ name: data.template.name, font: data.template.font, layout: data.template.layout }));
      if (!quiet) toast.success('حُفظ التصميم');
      onSaved && onSaved();
      return true;
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر الحفظ'));
      return false;
    } finally {
      setSaving(false);
    }
  }, [name, font, layout, t.templateId, onSaved]);

  const replaceArt = async (file) => {
    if (!checkArtFile(file)) return;
    if (dirty && !(await save(true))) return;
    setBusy('art');
    try {
      const { data } = await uploadArt(`/certificates/templates/${t.templateId}/art`, file, 'put');
      setT(data.template); setLayout(data.template.layout);
      setSaved(JSON.stringify({ name, font, layout: data.template.layout }));
      toast.success('تغيّرت صورة التصميم — النصوص في أماكنها');
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر رفع الصورة'));
    } finally {
      setBusy('');
    }
  };
  const uploadFont = async (weight, file) => {
    if (!file) return;
    if (!/\.(ttf|otf|woff2?)$/i.test(file.name)) { toast.error('ارفع ملف خط TTF أو OTF أو WOFF أو WOFF2'); return; }
    setBusy(weight);
    try {
      const { data } = await uploadArt(`/certificates/templates/${t.templateId}/fonts/${weight}`, file, 'put');
      setT(data.template); setFont('custom');
      setSaved(sv => { const o = JSON.parse(sv); return JSON.stringify({ ...o, font: 'custom' }); });
      toast.success('أُضيف الخط');
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر رفع الخط'));
    } finally {
      setBusy('');
    }
  };
  const dropFont = async (weight) => {
    try {
      const { data } = await api.delete(`/certificates/templates/${t.templateId}/fonts/${weight}`);
      setT(data.template); setFont(data.template.font);
      setSaved(sv => { const o = JSON.parse(sv); return JSON.stringify({ ...o, font: data.template.font }); });
    } catch (err) { toast.error(errMsg(err, 'تعذّر الحذف')); }
  };

  const renderBody = () => ({
    title: 'ورشة تصميم الدوائر الإلكترونية', eventDay: '2027-03-10',
    certificate: { templateId: t.templateId, kind: 'attendance' },
    design: { templateId: t.templateId, layout, font },
    people: [{ id: 'sample', name: 'نورة عبدالله الأحمد', gender: 'f' }]
  });
  const showPreview = async () => {
    setPreview('loading');
    try {
      const { data } = await api.post('/certificates/render', { ...renderBody(), sample: true }, { responseType: 'text' });
      setPreview(data);
    } catch (err) {
      toast.error(errMsg(err, 'تعذّرت المعاينة'));
      setPreview(null);
    }
  };
  const back = () => {
    if (dirty && !window.confirm('لم تُحفظ التعديلات على التصميم. الخروج دون حفظ؟')) return;
    onBack();
  };

  const sample = (key) => (key === 'signer1' || key === 'signer2'
    ? SAMPLE[key].map((x, i) => <div key={i}>{x}</div>)
    : key === 'body' ? <div>{SAMPLE.body.split('\n').map((x, i) => <React.Fragment key={i}>{i ? <br /> : null}{x}</React.Fragment>)}</div>
      : SAMPLE[key]);
  const fieldOf = useMemo(() => Object.fromEntries(fields.map(f => [f.key, f])), [fields]);
  const b = sel ? layout[sel] : null;
  const f = sel ? fieldOf[sel] : null;
  const overList = over ? over.split(',') : [];

  return (
    <motion.div className="ffa-resp crt-designer" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <div className="ffa-resp-head">
        <button type="button" className="ffa-btn ghost" onClick={back}>{BACK}التصاميم</button>
        <div className="ffa-resp-title crt-dz-name">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} aria-label="اسم التصميم" />
          <span>A4 {t.orientation === 'portrait' ? 'طولي' : 'أفقي'} · {W} × {H} بكسل{dirty ? ' · تعديلات غير محفوظة' : ''}</span>
        </div>
        <div className="ffa-resp-tools">
          <button type="button" className="ffa-btn" onClick={showPreview}>{EYE}معاينة</button>
          <button type="button" className="ffa-btn primary" onClick={() => save(false)} disabled={saving || !dirty}>{saving ? 'جارٍ الحفظ…' : dirty ? 'حفظ التصميم' : '✓ محفوظ'}</button>
        </div>
      </div>

      <div className="crt-dz">
        <div className="crt-dz-stage">
          <div className="crt-dz-hint">اسحب المربع لتحريكه، وزواياه لتغيير حجمه. الأسهم تحرّك المحدد بدقة (Shift ×10).</div>
          <div ref={wrapRef} className="crt-canvas" style={{ aspectRatio: `${W} / ${H}` }} tabIndex={0} onKeyDown={nudge}
            onPointerDown={(e) => { if (e.target === e.currentTarget || e.target.tagName === 'IMG') setSel(null); }} aria-label="لوحة التصميم">
            {art ? <img src={art} alt="" draggable={false} /> : <div className="ffa-loading small">جارٍ تحميل الصورة…</div>}
            {guide && <span className="crt-guide-v" aria-hidden="true" />}
            {s > 0 && fields.map(fd => {
              const x = layout[fd.key];
              if (!x) return null;
              const on = sel === fd.key;
              const textStyle = {
                fontFamily: stack, fontSize: x.size * s, fontWeight: x.weight, color: x.color, textAlign: x.align,
                lineHeight: fd.fit === 'line' ? `${x.h * s}px` : x.lh
              };
              return (
                <div key={fd.key} data-key={fd.key} role="button" tabIndex={-1} aria-label={fd.label} aria-pressed={on}
                  className={`crt-box fit-${fd.fit}${on ? ' sel' : ''}${x.hidden ? ' off' : ''}${overList.includes(fd.key) ? ' over' : ''}`}
                  style={{ left: x.x * s, top: x.y * s, width: x.w * s, height: x.h * s }}
                  onPointerDown={(e) => start(e, fd.key, 'move')}>
                  <div className="crt-box-text" style={textStyle}>{sample(fd.key)}</div>
                  <span className="crt-box-tag">{fd.label}</span>
                  {on && ['nw', 'ne', 'sw', 'se'].map(h => <span key={h} className={`crt-h h-${h}`} onPointerDown={(e) => start(e, fd.key, h)} aria-hidden="true" />)}
                </div>
              );
            })}
          </div>
        </div>

        <aside className="crt-dz-panel">
          <section className="ffa-cert-card">
            <header><h4>النصوص</h4><small>اضغط لتحديد</small></header>
            <div className="crt-dz-fields" role="listbox" aria-label="النصوص">
              {fields.map(fd => (
                <button key={fd.key} type="button" role="option" aria-selected={sel === fd.key} className={`${sel === fd.key ? 'on' : ''}${layout[fd.key]?.hidden ? ' off' : ''}`} onClick={() => setSel(fd.key)}>
                  {fd.label}{layout[fd.key]?.hidden && <small>مخفي</small>}{overList.includes(fd.key) && <small className="w">أطول من المربع</small>}
                </button>
              ))}
            </div>
          </section>

          {b && f && (
            <section className="ffa-cert-card crt-dz-props" aria-label={`خصائص ${f.label}`}>
              <header>
                <h4>{f.label}</h4>
                <label className="crt-check"><input type="checkbox" checked={!b.hidden} onChange={(e) => setBox('hidden', !e.target.checked)} />يظهر</label>
              </header>
              <div className="ffa-cert-two">
                <label className="ffa-field"><span>حجم الخط (pt)</span>
                  <input id="crt-size" type="number" min={4} max={120} step={0.5} value={toPt(b.size)} onChange={(e) => { const v = Number(e.target.value); if (v > 0) setBox('size', r1(fromPt(v))); }} />
                </label>
                <div className="ffa-field"><span>السُمك</span>
                  <div className="ffa-seg" role="radiogroup" aria-label="السُمك">
                    {[[500, 'عادي'], [700, 'عريض']].map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={b.weight === k} className={b.weight === k ? 'on' : ''} onClick={() => setBox('weight', k)}>{l}</button>)}
                  </div>
                </div>
              </div>
              <div className="ffa-field"><span>المحاذاة</span>
                <div className="ffa-seg" role="radiogroup" aria-label="المحاذاة">
                  {[['right', 'يمين'], ['center', 'وسط'], ['left', 'يسار']].map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={b.align === k} className={b.align === k ? 'on' : ''} onClick={() => setBox('align', k)}>{l}</button>)}
                </div>
              </div>
              <div className="ffa-field"><span>اللون</span>
                <div className="crt-colors">
                  {COLORS.map(c => <button key={c} type="button" className={b.color.toLowerCase() === c ? 'on' : ''} style={{ background: c }} onClick={() => setBox('color', c)} aria-label={`اللون ${c}`} title={c} />)}
                  <label className="crt-color-pick" title="لون آخر"><input type="color" value={/^#[0-9a-f]{6}$/i.test(b.color) ? b.color : '#373941'} onChange={(e) => setBox('color', e.target.value)} aria-label="لون آخر" /></label>
                </div>
              </div>
              {f.fit !== 'line' && (
                <label className="ffa-field"><span>تباعد الأسطر ({b.lh})</span>
                  <input type="range" min={1} max={2.5} step={0.05} value={b.lh} onChange={(e) => setBox('lh', Number(e.target.value))} />
                </label>
              )}
              <div className="crt-dz-pos">
                <button type="button" className="ffa-btn sm" onClick={() => setBox('x', r1(W / 2 - b.w / 2))}>توسيط أفقي</button>
                <small>{Math.round(b.x)}، {Math.round(b.y)} · {Math.round(b.w)} × {Math.round(b.h)}</small>
              </div>
              {overList.includes(sel) && <p className="crt-warn">النص التجريبي أطول من المربع — عند الطباعة يُصغَّر الخط تلقائيًا ليتسع. كبّر المربع إن أردت حجمًا ثابتًا.</p>}
            </section>
          )}

          <section className="ffa-cert-card" aria-label="الخط">
            <header><h4>الخط</h4></header>
            <label className="ffa-field">
              <span>خط التصميم</span>
              <select id="crt-font" value={font} onChange={(e) => setFont(e.target.value)}>
                {(t.fonts?.regular || t.fonts?.bold) && <option value="custom">الخط المرفوع ({(t.fonts.regular || t.fonts.bold).name})</option>}
                <option value="FabCert">خط تصميم فاب لاب (Avenir Next Arabic)</option>
                {fonts.map(x => <option key={x} value={x}>{x}</option>)}
              </select>
            </label>
            <div className="crt-fonts">
              {[['regular', 'الخط العادي'], ['bold', 'الخط العريض']].map(([k, l]) => (
                <div key={k} className="crt-font-row">
                  <span>{l}</span>
                  {t.fonts?.[k] ? (
                    <>
                      <b title={t.fonts[k].name}>{t.fonts[k].name}</b>
                      <button type="button" className="ffa-btn ghost sm icon" onClick={() => dropFont(k)} aria-label={`حذف ${l}`} title="حذف">{TRASH}</button>
                    </>
                  ) : <small>—</small>}
                  <input ref={el => { fontRef.current[k] = el; }} type="file" accept=".ttf,.otf,.woff,.woff2" hidden onChange={(e) => { uploadFont(k, e.target.files?.[0]); e.target.value = ''; }} />
                  <button type="button" className="ffa-btn sm" disabled={busy === k} onClick={() => fontRef.current[k]?.click()}>{busy === k ? '…' : 'رفع'}</button>
                </div>
              ))}
              <small>إن كان للتصميم خط خاص غير موجود في القائمة فارفع ملفه (TTF / OTF / WOFF) — مرة واحدة لكل تصميم.</small>
            </div>
          </section>

          <section className="ffa-cert-card" aria-label="صورة التصميم">
            <header><h4>صورة التصميم</h4></header>
            <input ref={artRef} type="file" accept={ART_TYPES} hidden onChange={(e) => { replaceArt(e.target.files?.[0]); e.target.value = ''; }} />
            <button type="button" className="ffa-btn" disabled={busy === 'art'} onClick={() => artRef.current?.click()}>{UPLOAD}{busy === 'art' ? 'جارٍ الرفع…' : 'تغيير الصورة'}</button>
            <small className="crt-muted">PNG أو JPG بمقاس A4 وبدون النصوص المتغيرة. تبقى النصوص في أماكنها.</small>
          </section>
        </aside>
      </div>

      <AnimatePresence>
        {preview && (
          <motion.div className="ffa-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => { if (e.target === e.currentTarget) setPreview(null); }}>
            <motion.div className="ffa-modal crt-preview" role="dialog" aria-modal="true" aria-label="معاينة التصميم" initial={{ y: 16 }} animate={{ y: 0 }} exit={{ y: 16, opacity: 0 }}>
              <div className="ffa-modal-head">
                <h3 className="ffa-modal-title">معاينة الطباعة</h3>
                <button type="button" className="ffa-btn sm" onClick={() => openRender(renderBody()).catch(err => toast.error(errMsg(err, 'تعذّر الفتح')))}>{PRINTER}طباعة تجريبية</button>
                <button type="button" className="ffa-x" onClick={() => setPreview(null)} aria-label="إغلاق"><I d="M18 6 6 18M6 6l12 12" /></button>
              </div>
              <div className="ffa-modal-body">
                <div className={`ffa-cert-frame${t.orientation === 'portrait' ? ' portrait' : ''}`}>
                  {preview === 'loading' ? <div className="ffa-loading small">جارٍ التجهيز…</div> : <iframe title="معاينة التصميم" srcDoc={preview} />}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};

export default CertDesigner;

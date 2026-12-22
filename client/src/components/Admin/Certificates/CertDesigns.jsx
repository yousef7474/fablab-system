import React, { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import api from '../../../config/api';
import CertDesigner from './CertDesigner';
import { PLUS, TRASH, COPY, PEN, UPLOAD, errMsg, useArt, when, uploadArt, checkArtFile, ART_TYPES } from './certShared';

// «تصاميم الشهادات»: the built-in FabLab design and those the admins
// add — a background image (the artwork without its text) + where each
// text goes. A design is added by uploading its image, then placing the
// texts in the editor (CertDesigner).

const Thumb = ({ t }) => {
  const src = useArt(t.artUrl);
  return (
    <div className={`crt-thumb${t.orientation === 'portrait' ? ' portrait' : ''}`}>
      {src ? <img src={src} alt="" /> : <span className="crt-thumb-ph" />}
    </div>
  );
};

const CertDesigns = ({ onEditing, onUse }) => {
  const [data, setData] = useState(null); // { templates, fonts, fields }
  const [open, setOpen] = useState(null); // templateId
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const { data: d } = await api.get('/certificates/templates');
      setData(d);
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر تحميل التصاميم'));
      setData({ templates: [], fonts: [], fields: [] });
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (onEditing) onEditing(!!open); }, [open, onEditing]);

  const create = async (file) => {
    if (!checkArtFile(file)) return;
    setBusy(true);
    try {
      const { data: r } = await uploadArt(`/certificates/templates?name=${encodeURIComponent(file.name.replace(/\.[a-z0-9]+$/i, ''))}`, file);
      if (r.warning) toast.warn(r.warning, { autoClose: 8000 });
      toast.success('أُضيف التصميم — ضع النصوص في أماكنها ثم احفظ');
      await load();
      setOpen(r.template.templateId);
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر رفع التصميم'));
    } finally {
      setBusy(false);
    }
  };
  const copy = async (t) => {
    setBusy(true);
    try {
      const { data: r } = await api.post(`/certificates/templates/${t.templateId}/copy`);
      toast.success('نُسخ التصميم — عدّله واحفظه');
      await load();
      setOpen(r.template.templateId);
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر النسخ'));
    } finally {
      setBusy(false);
    }
  };
  const remove = async (t) => {
    if (!window.confirm(`حذف التصميم «${t.name}»؟ الشهادات والنماذج التي تستخدمه ستُطبع بالتصميم الأساسي. لا يمكن التراجع.`)) return;
    try {
      await api.delete(`/certificates/templates/${t.templateId}`);
      toast.success('حُذف التصميم');
      load();
    } catch (err) { toast.error(errMsg(err, 'تعذّر الحذف')); }
  };

  if (open && data) {
    const t = data.templates.find(x => x.templateId === open);
    if (t) return <CertDesigner tpl={t} fonts={data.fonts} fields={data.fields} onBack={() => { setOpen(null); load(); }} onSaved={load} />;
  }

  return (
    <div className="crt-designs">
      <section className="crt-guide" aria-labelledby="crt-guide-t">
        <div>
          <h4 id="crt-guide-t">كيف أضيف تصميمًا جديدًا؟</h4>
          <ol>
            <li>صمّم الشهادة في كانفا (أو غيره) بمقاس <b>A4</b> أفقي أو طولي.</li>
            <li><b>احذف النصوص المتغيرة</b> (الاسم ونص الشهادة والتوقيعات) وأبقِ الزخارف والشعارات وخلفية التوقيع.</li>
            <li>نزّله بصيغة <b>PNG</b> بأعلى جودة (أو JPG) — لا يُقبل PDF — ثم ارفعه هنا.</li>
            <li>اسحب مربعات النصوص إلى أماكنها، واختر الخط والحجم واللون. إن كان للتصميم خط خاص فارفع ملفه (TTF / OTF / WOFF) مرة واحدة.</li>
          </ol>
          <p>لا تحتاج رابط كانفا كل مرة: التصميم يُحفظ هنا ويُستخدم في أي شهادات لاحقة.</p>
        </div>
        <div className="crt-guide-act">
          <input ref={fileRef} type="file" accept={ART_TYPES} hidden onChange={(e) => { create(e.target.files?.[0]); e.target.value = ''; }} />
          <button type="button" className="ffa-btn primary big" disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? 'جارٍ الرفع…' : <>{PLUS}تصميم جديد</>}</button>
          <small>PNG أو JPG · حتى 15 ميجابايت</small>
        </div>
      </section>

      {!data ? <div className="ffa-loading">جارٍ التحميل…</div> : (
        <div className="crt-design-grid">
          {data.templates.map(t => (
            <article key={t.templateId} className="crt-design">
              <button type="button" className="crt-design-open" onClick={() => (t.builtIn ? copy(t) : setOpen(t.templateId))} disabled={busy}
                aria-label={t.builtIn ? `نسخ ${t.name} وتعديله` : `تعديل ${t.name}`}>
                <Thumb t={t} />
              </button>
              <div className="crt-design-info">
                <h4>{t.name}</h4>
                <small>
                  {t.orientation === 'portrait' ? 'A4 طولي' : 'A4 أفقي'} · {t.font === 'custom' ? 'خط مرفوع' : t.font === 'FabCert' ? 'خط تصميم فاب لاب' : t.font}
                  {t.builtIn ? ' · أساسي' : t.updatedAt ? ` · ${when(t.updatedAt)}` : ''}
                </small>
              </div>
              <div className="crt-design-tools">
                {onUse && <button type="button" className="ffa-btn primary sm crt-use" onClick={() => onUse(t.templateId)} title="شهادات جديدة تبدأ بهذا التصميم">🎓 إصدار شهادات به</button>}
                {t.builtIn ? (
                  <button type="button" className="ffa-btn sm" onClick={() => copy(t)} disabled={busy}>{COPY}نسخ وتعديل</button>
                ) : (
                  <>
                    <button type="button" className="ffa-btn sm" onClick={() => setOpen(t.templateId)}>{PEN}تعديل</button>
                    <button type="button" className="ffa-btn ghost sm icon" onClick={() => copy(t)} disabled={busy} title="نسخ" aria-label={`نسخ ${t.name}`}>{COPY}</button>
                    <button type="button" className="ffa-btn ghost sm icon" onClick={() => remove(t)} title="حذف" aria-label={`حذف ${t.name}`}>{TRASH}</button>
                  </>
                )}
              </div>
            </article>
          ))}
          <button type="button" className="crt-design crt-design-add" onClick={() => fileRef.current?.click()} disabled={busy}>
            {UPLOAD}<b>رفع تصميم جديد</b><small>صورة الشهادة بدون النصوص</small>
          </button>
        </div>
      )}
    </div>
  );
};

export default CertDesigns;

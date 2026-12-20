import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import { Modal, AutoArea } from '../TrainingKits/KitParts';
import { errMsg, parsePasted, dayText } from './meetShared';

const STATUS_AR = { pending: 'قيد المراجعة', approved: 'مقبول', rejected: 'مرفوض', 'on-hold': 'معلّق' };
const SECTION_AR = {
  'Electronics and Programming': 'الإلكترونيات والبرمجة', 'CNC Laser': 'الليزر CNC', 'CNC Wood': 'الخشب CNC', 'CNC Metal': 'المعادن CNC',
  '3D': 'الطباعة ثلاثية الأبعاد', 'Robotic and AI': 'الروبوتات والذكاء الاصطناعي', "Kid's Club": 'نادي الأطفال', 'Vinyl Cutting': 'قطع الفينيل', 'UV Printing and Sticker Making': 'طباعة UV والملصقات'
};
const fold = (s) => String(s || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');

/**
 * Adds beneficiaries to an online meeting from a list: pasted lines
 * (name, phone, email), the beneficiaries' registrations (طلبات التسجيل —
 * the employee's sections, or all for the admin) or — admin — a FabLab
 * form's respondents. People already on the meeting are marked.
 */
const GuestImport = ({ api, base, scope, existing, onClose, onAdd }) => {
  const tabs = [['paste', 'لصق قائمة'], ['reg', 'طلبات التسجيل'], ...(scope === 'admin' ? [['form', 'نماذج الفاب لاب']] : [])];
  const [tab, setTab] = useState('paste');
  const [text, setText] = useState('');
  const [regs, setRegs] = useState(null);
  const [forms, setForms] = useState(null);
  const [formId, setFormId] = useState('');
  const [people, setPeople] = useState(null);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState(() => new Set());
  const [busy, setBusy] = useState(false);

  const known = useMemo(() => {
    const s = new Set();
    existing.forEach(g => {
      if (g.sourceId) s.add(`${g.source}:${g.sourceId}`);
      if (g.phone) s.add(`p:${String(g.phone).replace(/\D/g, '').slice(-9)}`);
      if (g.email) s.add(`e:${g.email.toLowerCase()}`);
    });
    return s;
  }, [existing]);
  const isKnown = (p, src) => known.has(`${src}:${p.id}`) || (p.phone && known.has(`p:${String(p.phone).replace(/\D/g, '').slice(-9)}`)) || (p.email && known.has(`e:${p.email.toLowerCase()}`));

  useEffect(() => {
    if (tab === 'reg' && !regs) api.get(`${base}/sources/registrations`).then(r => setRegs(r.data || [])).catch(err => { toast.error(errMsg(err, 'تعذّر تحميل طلبات التسجيل')); setRegs([]); });
    if (tab === 'form' && !forms) api.get('/online-meetings/admin/sources/forms').then(r => setForms(r.data || [])).catch(err => { toast.error(errMsg(err, 'تعذّر تحميل النماذج')); setForms([]); });
  }, [tab, regs, forms, api, base]);
  useEffect(() => {
    if (!formId) { setPeople(null); return; }
    setPeople(null);
    api.get(`/online-meetings/admin/sources/forms/${formId}`).then(r => setPeople(r.data || [])).catch(err => { toast.error(errMsg(err, 'تعذّر تحميل المسجلين')); setPeople([]); });
  }, [formId, api]);
  useEffect(() => { setPicked(new Set()); setQ(''); }, [tab, formId]);

  const pasted = useMemo(() => parsePasted(text), [text]);
  const list = tab === 'reg' ? regs : tab === 'form' ? people : null;
  const src = tab === 'reg' ? 'registration' : 'form';
  const shown = (list || []).filter(p => !q || fold(`${p.name} ${p.phone} ${p.email}`).includes(fold(q)));
  const toggle = (id) => setPicked(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const pickAll = () => setPicked(new Set(shown.filter(p => !isKnown(p, src) && (p.phone || p.email)).map(p => p.id)));

  const add = async () => {
    let out;
    if (tab === 'paste') {
      out = pasted.filter(p => p.name);
      if (!out.length) { toast.error('الصق سطرًا لكل مستفيد: الاسم ثم الجوال أو البريد'); return; }
    } else {
      out = (list || []).filter(p => picked.has(p.id)).map(p => ({ name: p.name, phone: p.phone, email: p.email, source: src, sourceId: p.id }));
      if (!out.length) { toast.error('اختر مستفيدًا واحدًا على الأقل'); return; }
    }
    setBusy(true);
    try { await onAdd(out); } finally { setBusy(false); }
  };

  return (
    <Modal onClose={() => !busy && onClose()} labelledBy="om-imp-title">
      <h3 id="om-imp-title">إضافة مستفيدين إلى الاجتماع</h3>
      <div className="om-seg" role="tablist" aria-label="المصدر">
        {tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}
      </div>

      {tab === 'paste' && (
        <div className="om-imp">
          <AutoArea rows={6} value={text} onChange={setText} aria-label="القائمة" placeholder={'سطر لكل مستفيد — الاسم ثم الجوال و/أو البريد:\nأحمد علي، 0551234567، ahmed@mail.com\nسارة محمد	0569876543'} />
          {pasted.length > 0 && (
            <ul className="om-imp-list">
              {pasted.map((p, i) => (
                <li key={i} className={!p.name || (!p.phone && !p.email) ? 'bad' : ''}>
                  <b>{p.name || '— بلا اسم —'}</b><span dir="ltr">{p.phone}</span><span dir="ltr">{p.email}</span>
                  {(!p.name || (!p.phone && !p.email)) && <em>ينقصه {!p.name ? 'الاسم' : 'جوال أو بريد'}</em>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab !== 'paste' && (
        <div className="om-imp">
          {tab === 'form' && (
            <select className="tk-in" value={formId} onChange={(e) => setFormId(e.target.value)} aria-label="النموذج">
              <option value="">{forms ? (forms.length ? '— اختر النموذج —' : 'لا توجد نماذج بها مسجلون') : 'جارٍ التحميل…'}</option>
              {(forms || []).map(f => <option key={f.id} value={f.id}>{f.title} ({f.responses})</option>)}
            </select>
          )}
          {(tab === 'reg' || formId) && (
            <>
              <div className="om-imp-bar">
                <input className="tk-in" placeholder="بحث بالاسم أو الجوال أو البريد" value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث" />
                <button type="button" className="tk-btn sm" onClick={pickAll} disabled={!shown.length}>تحديد الظاهر</button>
                {picked.size > 0 && <button type="button" className="tk-btn sm ghost" onClick={() => setPicked(new Set())}>إلغاء التحديد</button>}
              </div>
              {!list ? <div className="tk-doc-loading">جارٍ التحميل…</div> : !shown.length ? <p className="tk-empty">{tab === 'reg' ? 'لا توجد طلبات تسجيل في أقسامك.' : 'لا يوجد مسجلون.'}</p> : (
                <ul className="om-imp-list pick">
                  {shown.map(p => {
                    const dup = isKnown(p, src); const none = !p.phone && !p.email;
                    return (
                      <li key={p.id} className={dup ? 'dup' : none ? 'bad' : ''}>
                        <label>
                          <input type="checkbox" checked={picked.has(p.id)} disabled={dup || none} onChange={() => toggle(p.id)} />
                          <b>{p.name}</b>
                          <span dir="ltr">{p.phone}</span><span dir="ltr">{p.email}</span>
                          {tab === 'reg' && <small>{SECTION_AR[p.section] || p.section}{p.day ? ` · ${dayText(p.day)}` : ''} · {STATUS_AR[p.status] || p.status}</small>}
                          {tab === 'form' && <small>{p.reference}{p.attendance === 'yes' ? ' · أكّد الحضور' : ''}</small>}
                          {dup && <em>مضاف</em>}{none && !dup && <em>بلا جوال أو بريد</em>}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </div>
      )}

      <div className="tk-modal-actions">
        <button type="button" className="tk-btn ghost" onClick={onClose} disabled={busy}>إلغاء</button>
        <button type="button" className="tk-btn primary" onClick={add} disabled={busy}>
          {busy ? 'جارٍ الإضافة…' : tab === 'paste' ? `إضافة ${pasted.filter(p => p.name && (p.phone || p.email)).length}` : `إضافة المحددين (${picked.size})`}
        </button>
      </div>
    </Modal>
  );
};

export default GuestImport;

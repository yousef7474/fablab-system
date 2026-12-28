import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { toast } from 'react-toastify';
import api from '../../../config/api';
import '../FabFormsTab.css';
import '../FabFormCertificates.css';
import './Certificates.css';
import CertBatchEditor from './CertBatchEditor';
import CertDesigns from './CertDesigns';
import { I, PLUS, TRASH, errMsg, fold, shortDay, when } from './certShared';
import { useActiveYear, inYear } from '../../../config/activeYear';

// Admin «الشهادات»: certificates for any workshop, meeting or event —
// pick the people (typed, pasted, Excel, a workshop's students or a
// FabLab form's respondents), the wording and the design, then print —
// and «تصاميم الشهادات», where admins add designs (a background image +
// where each text goes). Server: controllers/certificateController.js.

const CertificatesTab = () => {
  const [view, setView] = useState(() => (localStorage.getItem('certTabView') === 'designs' ? 'designs' : 'batches'));
  const [batches, setBatches] = useState(null);
  const [open, setOpen] = useState(null); // batchId | 'new'
  const [newTpl, setNewTpl] = useState(null); // «إصدار شهادات بهذا التصميم»
  const [q, setQ] = useState('');
  const [type, setType] = useState('all');
  const [designing, setDesigning] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/certificates/batches');
      setBatches(data);
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر تحميل الشهادات'));
      setBatches([]);
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { localStorage.setItem('certTabView', view); }, [view]);

  const TYPES = { workshop: 'ورشة', meeting: 'لقاء', course: 'دورة', visit: 'زيارة', event: 'فعالية', other: 'أخرى' };
  const shown = useMemo(() => {
    const n = fold(q);
    return (batches || []).filter(b => (type === 'all' || b.eventType === type) && (!n || fold(b.title).includes(n)));
  }, [batches, q, type]);
  // The totals count the platform's active year (a new year starts them
  // from zero); the list keeps every batch.
  const ay = useActiveYear();
  const totals = useMemo(() => {
    const cur = (batches || []).filter(b => inYear([b.eventDay, b.createdAt], ay));
    return {
      batches: cur.length,
      people: cur.reduce((s, b) => s + (b.count || 0), 0),
      printed: cur.filter(b => b.printCount > 0).length
    };
  }, [batches, ay]);

  const remove = async (b) => {
    if (!window.confirm(`حذف شهادات «${b.title}» (${b.count} اسمًا)؟ لا يمكن التراجع.`)) return;
    try {
      await api.delete(`/certificates/batches/${b.batchId}`);
      toast.success('حُذفت');
      load();
    } catch (err) { toast.error(errMsg(err, 'تعذّر الحذف')); }
  };

  if (open) {
    return (
      <div className="ffa ffa-cert crt">
        <CertBatchEditor batchId={open === 'new' ? null : open} initialTemplateId={open === 'new' ? newTpl : null} onBack={() => { setOpen(null); setNewTpl(null); load(); }} onCreated={(id) => { setNewTpl(null); setOpen(id); }} />
      </div>
    );
  }

  return (
    <motion.div className="ffa ffa-cert crt" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      {!designing && (<>
      <header className="ffa-header">
        <div>
          <span className="ffa-kicker"><span className="ffa-live" />الشهادات</span>
          <h2>شهادات الورش واللقاءات</h2>
          <p>شهادات لأي ورشة أو لقاء أو فعالية: أضف الأسماء (كتابة، لصق قائمة، ملف Excel، طلاب ورشة، أو مسجّلي نموذج فاب لاب)، واختر نوع الشهادة وتصميمها، ثم اطبعها كلها أو لشخص واحد.</p>
        </div>
        <div className="ffa-header-actions">
          {view === 'batches' && <button type="button" className="ffa-btn primary big" onClick={() => { setNewTpl(null); setOpen('new'); }}>{PLUS}شهادات جديدة</button>}
        </div>
      </header>

      <div className="crt-switch ffa-seg" role="tablist" aria-label="الشهادات">
        <button type="button" role="tab" aria-selected={view === 'batches'} className={view === 'batches' ? 'on' : ''} onClick={() => setView('batches')}>الشهادات<i>{totals.batches}</i></button>
        <button type="button" role="tab" aria-selected={view === 'designs'} className={view === 'designs' ? 'on' : ''} onClick={() => setView('designs')}>تصاميم الشهادات</button>
      </div>
      </>)}

      {view === 'designs' ? <CertDesigns onEditing={setDesigning} onUse={(id) => { setNewTpl(id); setView('batches'); setOpen('new'); }} /> : (
        <>
          <div className="ffa-kpis">
            <div className="ffa-kpi"><b>{totals.batches}</b><span>ورشة ولقاء{ay ? ` في ${ay.year}` : ''}</span></div>
            <div className="ffa-kpi navy"><b>{totals.people}</b><span>اسمًا في القوائم</span></div>
            <div className="ffa-kpi green"><b>{totals.printed}</b><span>طُبعت شهاداتها</span></div>
          </div>
          <div className="crt-bar">
            <label className="ffa-search">
              <I><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></I>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث باسم الورشة أو اللقاء" aria-label="بحث" />
            </label>
            <div className="ffa-filter" role="tablist" aria-label="النوع">
              {[['all', 'الكل'], ...Object.entries(TYPES)].filter(([k]) => k === 'all' || (batches || []).some(b => b.eventType === k)).map(([k, l]) => (
                <button key={k} type="button" role="tab" aria-selected={type === k} className={type === k ? 'on' : ''} onClick={() => setType(k)}>{l}</button>
              ))}
            </div>
          </div>
          {!batches ? <div className="ffa-loading">جارٍ التحميل…</div> : !shown.length ? (
            <div className="ffa-empty">
              <span>🎓</span>
              <b>{batches.length ? 'لا نتائج' : 'لا توجد شهادات بعد'}</b>
              {batches.length ? 'جرّب بحثًا آخر.' : 'ابدأ بـ«شهادات جديدة» لورشة أو لقاء، وأضف أسماء الحضور.'}
            </div>
          ) : (
            <div className="ffa-cards crt-cards">
              {shown.map(b => (
                <article key={b.batchId} className="ffa-card crt-card">
                  <button type="button" className="crt-card-main" onClick={() => setOpen(b.batchId)} aria-label={`فتح شهادات ${b.title}`}>
                    <div className="crt-card-top">
                      <span className={`crt-type t-${b.eventType}`}>{TYPES[b.eventType] || 'ورشة'}</span>
                      {b.eventDay && <span className="crt-day">{shortDay(b.eventDay)}</span>}
                    </div>
                    <h3>{b.title}</h3>
                    <div className="crt-card-meta">
                      <span><b>{b.count}</b> اسمًا</span>
                      <span>{b.certificate?.title || 'شهادة'}</span>
                      <span className="crt-tpl">{b.templateName}</span>
                    </div>
                  </button>
                  <footer className="crt-card-foot">
                    <small>{b.printCount ? `طُبعت ${b.printCount} ${b.printCount === 1 ? 'مرة' : 'مرات'} · آخرها ${when(b.printedAt)}` : `لم تُطبع بعد · ${b.updatedBy || b.createdBy || ''}`}</small>
                    <button type="button" className="ffa-btn ghost sm icon" onClick={() => remove(b)} aria-label={`حذف شهادات ${b.title}`} title="حذف">{TRASH}</button>
                  </footer>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </motion.div>
  );
};

export default CertificatesTab;

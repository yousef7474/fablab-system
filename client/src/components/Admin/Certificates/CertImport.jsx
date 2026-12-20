import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { toast } from 'react-toastify';
import * as XLSX from 'xlsx';
import api from '../../../config/api';
import { I, UPLOAD, errMsg, fold, genderOf, shortDay } from './certShared';

// «استيراد أسماء» for a certificate list: a pasted list, an Excel / CSV
// file, a workshop's students or a FabLab form's respondents. Calls
// onImport({ list: [{ name, gender }], mode: 'add' | 'replace', source, title, day }).

const SOURCES = [
  ['paste', 'لصق قائمة'],
  ['excel', 'ملف Excel'],
  ['workshop', 'طلاب ورشة'],
  ['form', 'نموذج فاب لاب']
];

// «الاسم، أنثى» / «الاسم<TAB>ذكر» / «الاسم» — one per line.
const parsePaste = (text) => String(text || '').split(/\r?\n/).map(line => {
  const parts = line.split(/\t|،|,|;| - /).map(s => s.trim()).filter(Boolean);
  if (!parts.length) return null;
  const gIdx = parts.findIndex((s, i) => i > 0 && genderOf(s));
  const name = parts[0].replace(/^\d+\s*[-.)]\s*/, '').trim();
  return name ? { name, gender: gIdx > 0 ? genderOf(parts[gIdx]) : '' } : null;
}).filter(Boolean);

const CertImport = ({ onClose, onImport, hasPeople }) => {
  const [tab, setTab] = useState('paste');
  const [mode, setMode] = useState('add');
  const [paste, setPaste] = useState('');
  const [sheet, setSheet] = useState(null); // { name, sheets: { [name]: rows[][] }, current }
  const [hasHeader, setHasHeader] = useState(true);
  const [nameCol, setNameCol] = useState(0);
  const [nameCol2, setNameCol2] = useState(-1);
  const [genderCol, setGenderCol] = useState(-1);
  const [sources, setSources] = useState(null);
  const [pickId, setPickId] = useState('');
  const [found, setFound] = useState(null); // { title, day, people }
  const [onlyCame, setOnlyCame] = useState(false);
  const [sq, setSq] = useState('');
  const fileRef = useRef(null);

  useEffect(() => {
    if ((tab === 'workshop' || tab === 'form') && !sources) {
      api.get('/certificates/sources').then(r => setSources(r.data)).catch(err => { toast.error(errMsg(err, 'تعذّر التحميل')); setSources({ workshops: [], forms: [] }); });
    }
    setPickId(''); setFound(null); setSq('');
  }, [tab, sources]);

  useEffect(() => {
    if (!pickId) { setFound(null); return undefined; }
    let live = true;
    setFound('loading');
    api.get(`/certificates/sources/${tab}/${pickId}`).then(r => {
      if (!live) return;
      setFound(r.data);
      setOnlyCame(r.data.people.some(p => p.attended));
    }).catch(err => { if (live) { toast.error(errMsg(err, 'تعذّر التحميل')); setFound(null); } });
    return () => { live = false; };
  }, [pickId, tab]);

  const readFile = async (file) => {
    if (!file) return;
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const sheets = {};
      wb.SheetNames.forEach(n => { sheets[n] = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: false, defval: '' }).filter(r => r.some(c => String(c).trim())); });
      const current = wb.SheetNames.find(n => sheets[n].length) || wb.SheetNames[0];
      setSheet({ name: file.name, sheets, current });
      guessCols(sheets[current]);
    } catch {
      toast.error('تعذّرت قراءة الملف — ارفع ملف Excel (xlsx / xls) أو CSV');
    }
  };
  const guessCols = (rows) => {
    const head = (rows && rows[0]) || [];
    const find = (re) => head.findIndex(h => re.test(String(h)));
    const full = find(/الاسم الكامل|الاسم الرباعي|الاسم الثلاثي|full ?name/i);
    const first = find(/الاسم الأول|first/i);
    const last = find(/اسم العائلة|العائلة|last/i);
    const any = find(/اسم|name/i);
    const gc = find(/الجنس|النوع|gender|sex/i);
    const header = any >= 0 || gc >= 0;
    setHasHeader(header);
    if (full >= 0) { setNameCol(full); setNameCol2(-1); } else if (first >= 0) { setNameCol(first); setNameCol2(last); } else { setNameCol(any >= 0 ? any : 0); setNameCol2(-1); }
    setGenderCol(gc);
  };
  const rows = useMemo(() => (sheet ? sheet.sheets[sheet.current] || [] : []), [sheet]);
  const cols = useMemo(() => {
    const n = rows.reduce((m, r) => Math.max(m, r.length), 0);
    return Array.from({ length: n }, (_, i) => ({ i, label: hasHeader && String(rows[0]?.[i] || '').trim() ? String(rows[0][i]).trim() : `العمود ${i + 1}` }));
  }, [rows, hasHeader]);

  const list = useMemo(() => {
    if (tab === 'paste') return parsePaste(paste);
    if (tab === 'excel') {
      return rows.slice(hasHeader ? 1 : 0).map(r => {
        const name = [r[nameCol], nameCol2 >= 0 ? r[nameCol2] : ''].map(x => String(x || '').trim()).filter(Boolean).join(' ');
        return name ? { name, gender: genderCol >= 0 ? genderOf(r[genderCol]) : '' } : null;
      }).filter(Boolean);
    }
    if (found && found !== 'loading') return found.people.filter(p => !onlyCame || p.attended);
    return [];
  }, [tab, paste, rows, hasHeader, nameCol, nameCol2, genderCol, found, onlyCame]);
  const dupes = useMemo(() => { const s = new Set(); let d = 0; list.forEach(p => { const k = fold(p.name); if (s.has(k)) d++; else s.add(k); }); return d; }, [list]);

  const options = useMemo(() => {
    if (!sources) return [];
    const all = tab === 'workshop' ? sources.workshops : tab === 'form' ? sources.forms : [];
    const n = fold(sq);
    return all.filter(x => !n || fold(x.title).includes(n));
  }, [sources, tab, sq]);

  const submit = () => {
    if (!list.length) { toast.error('لا توجد أسماء للاستيراد'); return; }
    const picked = (tab === 'workshop' ? sources?.workshops : tab === 'form' ? sources?.forms : [])?.find(x => x.id === pickId);
    onImport({
      list, mode,
      source: tab === 'paste' ? { type: 'manual', id: '', label: '' } : tab === 'excel' ? { type: 'excel', id: '', label: sheet?.name || '' } : { type: tab, id: pickId, label: picked?.title || '' },
      title: found && found !== 'loading' ? found.title : '',
      day: found && found !== 'loading' ? found.day : ''
    });
    toast.success('استُوردت الأسماء');
  };

  return (
    <motion.div className="ffa-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <motion.div className="ffa-modal ffa-cert crt-import" role="dialog" aria-modal="true" aria-labelledby="crt-imp-title" initial={{ y: 16, scale: .98 }} animate={{ y: 0, scale: 1 }} exit={{ y: 16, opacity: 0 }}>
        <div className="ffa-modal-head">
          <h3 id="crt-imp-title" className="ffa-modal-title">استيراد أسماء</h3>
          <div className="ffa-seg" role="tablist" aria-label="المصدر">
            {SOURCES.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
          </div>
          <button type="button" className="ffa-x" onClick={onClose} aria-label="إغلاق"><I d="M18 6 6 18M6 6l12 12" /></button>
        </div>
        <div className="ffa-modal-body crt-imp-body">
          {tab === 'paste' && (
            <label className="ffa-field">
              <span>الأسماء — اسم في كل سطر</span>
              <textarea id="crt-paste" rows={10} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'نورة عبدالله الأحمد، أنثى\nمحمد علي السالم، ذكر\nسارة خالد'} />
              <small>يمكن إضافة الجنس بعد الاسم بفاصلة (ذكر / أنثى). يمكنك النسخ من Excel مباشرة: عمود الاسم ثم عمود الجنس.</small>
            </label>
          )}
          {tab === 'excel' && (
            <div className="crt-imp-excel">
              <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv" hidden onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ''; }} />
              <button type="button" className="crt-drop" onClick={() => fileRef.current?.click()}
                onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); readFile(e.dataTransfer.files?.[0]); }}>
                {UPLOAD}<b>{sheet ? sheet.name : 'اختر ملف Excel أو CSV'}</b><small>{sheet ? 'اضغط لاختيار ملف آخر' : 'أو اسحبه وأفلته هنا'}</small>
              </button>
              {sheet && (
                <>
                  <div className="ffa-cert-two">
                    {Object.keys(sheet.sheets).length > 1 && (
                      <label className="ffa-field"><span>الورقة</span>
                        <select value={sheet.current} onChange={(e) => { setSheet(s => ({ ...s, current: e.target.value })); guessCols(sheet.sheets[e.target.value]); }}>
                          {Object.keys(sheet.sheets).map(n => <option key={n} value={n}>{n} ({sheet.sheets[n].length})</option>)}
                        </select>
                      </label>
                    )}
                    <label className="crt-check"><input type="checkbox" checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} />الصف الأول عناوين الأعمدة</label>
                  </div>
                  <div className="crt-cols">
                    <label className="ffa-field"><span>عمود الاسم</span>
                      <select id="crt-namecol" value={nameCol} onChange={(e) => setNameCol(Number(e.target.value))}>{cols.map(c => <option key={c.i} value={c.i}>{c.label}</option>)}</select>
                    </label>
                    <label className="ffa-field"><span>يُضاف إليه (اختياري)</span>
                      <select value={nameCol2} onChange={(e) => setNameCol2(Number(e.target.value))}><option value={-1}>—</option>{cols.map(c => <option key={c.i} value={c.i}>{c.label}</option>)}</select>
                    </label>
                    <label className="ffa-field"><span>عمود الجنس (اختياري)</span>
                      <select value={genderCol} onChange={(e) => setGenderCol(Number(e.target.value))}><option value={-1}>لا يوجد</option>{cols.map(c => <option key={c.i} value={c.i}>{c.label}</option>)}</select>
                    </label>
                  </div>
                </>
              )}
            </div>
          )}
          {(tab === 'workshop' || tab === 'form') && (
            <div className="crt-imp-src">
              <label className="ffa-search">
                <I><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></I>
                <input value={sq} onChange={(e) => setSq(e.target.value)} placeholder={tab === 'workshop' ? 'بحث باسم الورشة' : 'بحث باسم النموذج'} aria-label="بحث" />
              </label>
              {!sources ? <div className="ffa-loading small">جارٍ التحميل…</div> : !options.length ? (
                <div className="ffa-empty small"><span>🔎</span><b>لا توجد نتائج</b></div>
              ) : (
                <ul className="crt-src-list" role="listbox" aria-label={tab === 'workshop' ? 'الورش' : 'النماذج'}>
                  {options.slice(0, 60).map(x => (
                    <li key={x.id}>
                      <button type="button" role="option" aria-selected={pickId === x.id} className={pickId === x.id ? 'on' : ''} onClick={() => setPickId(x.id)}>
                        <b>{x.title}</b><small>{x.day ? shortDay(x.day) : 'بدون تاريخ'} · {x.count} {tab === 'workshop' ? 'طالبًا' : 'ردًا'}</small>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {found === 'loading' && <div className="ffa-loading small">جارٍ جلب الأسماء…</div>}
              {found && found !== 'loading' && found.people.some(p => p.attended) && (
                <label className="crt-check"><input type="checkbox" checked={onlyCame} onChange={(e) => setOnlyCame(e.target.checked)} />الحاضرون فقط ({found.people.filter(p => p.attended).length} من {found.people.length})</label>
              )}
            </div>
          )}

          <div className="crt-imp-preview" aria-live="polite">
            <b>{list.length ? `${list.length} اسمًا` : 'لا أسماء بعد'}{dupes ? ` · ${dupes} مكرر سيُتجاهل` : ''}</b>
            {list.length > 0 && (
              <ol>
                {list.slice(0, 8).map((p, i) => <li key={i}>{p.name}{p.gender && <i className={`g-${p.gender}`}>{p.gender === 'f' ? 'أنثى' : 'ذكر'}</i>}</li>)}
                {list.length > 8 && <li className="more">و{list.length - 8} غيرهم…</li>}
              </ol>
            )}
          </div>
        </div>
        <div className="ffa-modal-foot crt-imp-foot">
          {hasPeople ? (
            <div className="ffa-seg" role="radiogroup" aria-label="طريقة الإضافة">
              {[['add', 'إضافة إلى القائمة'], ['replace', 'استبدال القائمة']].map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={mode === k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{l}</button>)}
            </div>
          ) : <span />}
          <div className="crt-imp-actions">
            <button type="button" className="ffa-btn ghost" onClick={onClose}>إلغاء</button>
            <button type="button" className="ffa-btn primary" disabled={!list.length} onClick={submit}>استيراد {list.length ? `(${list.length - dupes})` : ''}</button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
};

export default CertImport;

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import { KitFilters } from '../TrainingKits/KitList';
import { errorText } from '../TrainingKits/kitApi';
import CustodyEditor from './CustodyEditor';
import CustodyView from './CustodyView';
import { Photo, Layer } from './CustodyParts';
import { OWNERSHIP, statusOf, fmtDay, isOverdue, itemCount, personKey, searchText, routes, downloadPdf, blobError } from './custodyModel';
import '../TrainingKits/TrainingKits.css';
import './Custody.css';

const MATCH = {
  pending: (r) => ['entry_pending', 'exit_pending'].includes(r.status),
  active: (r) => r.status === 'active',
  overdue: (r) => isOverdue(r),
  closed: (r) => r.status === 'closed',
  rejected: (r) => r.status === 'rejected',
  all: () => true
};
const EMPTY = {
  pending: 'لا توجد عهد بانتظار الاعتماد',
  active: 'لا توجد عهد قائمة',
  overdue: 'لا توجد عهد تجاوزت موعدها',
  closed: 'لا توجد عهد منتهية',
  rejected: 'لا توجد عهد مرفوضة'
};

const Card = ({ api, R, r, onOpen }) => {
  const s = statusOf(r);
  const o = OWNERSHIP[r.ownership];
  const first = (r.files || []).find(f => f.stage === 'entry');
  const names = (r.items || []).map(i => `${i.name}${i.quantity > 1 ? ` ×${i.quantity}` : ''}`).join('، ');
  return (
    <button type="button" className={`cu-card ${r.ownership}`} onClick={() => onOpen(r.recordId)}>
      <span className="cu-thumb">{first ? <Photo api={api} url={R.file(first.fileId)} still /> : <span>{o.icon}</span>}</span>
      <span className="cu-card-main">
        <span className="cu-card-top"><span className="mono">{r.recordNumber}</span><b>{r.beneficiaryName}</b></span>
        <span className="cu-card-items" title={names}>{names}</span>
        <span className="cu-meta">
          <span className={`tk-pill ${s.tone}`}>{s.label}</span>
          <span className={`tk-pill ${r.ownership === 'fablab' ? 'violet' : 'cyan'}`}>{o.short}</span>
          {isOverdue(r) && <span className="tk-pill red">تجاوز الموعد</span>}
          <span>📅 {fmtDay(r.entryDate)}{r.expectedExitDate ? ` ← ${fmtDay(r.expectedExitDate)}` : ''}</span>
          {r.workspaceNumber && <span>🪑 {r.workspaceNumber}</span>}
          {r.location && !r.workspaceNumber && <span>📍 {r.location}</span>}
        </span>
      </span>
    </button>
  );
};

const FILTER_AR = { pending: 'بانتظار الاعتماد', active: 'القائمة', overdue: 'المتجاوزة للموعد', closed: 'المنتهية', rejected: 'المرفوضة', all: 'كل العهد' };
const OWNER_AR = { all: '', personal: ' — ملك المستفيدين', fablab: ' — ملك فاب لاب' };

// PDF of the records on screen: the register table, optionally followed
// by each record's form with its photos.
const PdfDialog = ({ api, R, theme, target, records, defaultTitle, onClose }) => {
  const [title, setTitle] = useState(defaultTitle);
  const [full, setFull] = useState(records.length <= 15);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      await downloadPdf(api, R.bundle, title || 'سجل العهد', { ids: records.map(r => r.recordId), full, title, subtitle: `${records.length} سجل · ${fmtDay(new Date().toISOString())}` });
      onClose();
    } catch (err) {
      toast.error(await blobError(err, 'تعذّر إنشاء ملف PDF'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Layer target={target} theme={theme} wide={false} onClose={() => !busy && onClose()} labelledBy="cu-pdf-title">
      <h3 id="cu-pdf-title">⬇ تصدير العهد PDF</h3>
      <p>يُصدَّر {records.length} سجل كما في القائمة الحالية (حسب التصفية والبحث).</p>
      <div className="tk-field">
        <label className="tk-lbl" htmlFor="cu-pdf-t">عنوان التقرير</label>
        <input id="cu-pdf-t" className="tk-in" value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <label className="cu-check">
        <input type="checkbox" checked={full} disabled={records.length > 40} onChange={(e) => setFull(e.target.checked)} />
        <span><b>إرفاق نموذج كل عهدة بصورها</b><small>{records.length > 40 ? 'متاح حتى 40 سجلًا — صفِّ القائمة أولًا.' : 'صفحة لكل عهدة بعد الجدول، مع صور الدخول والخروج والاعتماد.'}</small></span>
      </label>
      <div className="tk-modal-actions">
        <button type="button" className="tk-btn ghost" onClick={onClose} disabled={busy}>إلغاء</button>
        <button type="button" className="tk-btn primary" onClick={go} disabled={busy || !records.length}>{busy ? 'جارٍ إنشاء الملف…' : 'تنزيل PDF'}</button>
      </div>
    </Layer>
  );
};

/**
 * «العهد» — every custody record: beneficiaries' own items brought into
 * FabLab and FabLab's items handed to beneficiaries, with their photos and
 * the entry / exit approvals. `base` is '/custody' on the admin page and
 * '/custody/pm' on the project manager's board.
 */
// onWaiting(n): awaiting approval; onOpen(n): not closed yet (pending,
// active or leaving) — the Approvals hub's badge.
const OPEN_ST = ['entry_pending', 'active', 'exit_pending'];
const CustodyBoard = ({ api, base = '/custody', theme, target, onWaiting, onOpen }) => {
  const R = useMemo(() => routes(base), [base]);
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('pending');
  const [owner, setOwner] = useState('all');
  const [mode, setMode] = useState('records'); // records | people
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(null);
  const [editor, setEditor] = useState(null); // { record? }
  const [person, setPerson] = useState(null);
  const [pdfOpen, setPdfOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(R.list);
      const list = Array.isArray(data.records) ? data.records : [];
      setRecords(list);
      onWaiting?.(list.filter(MATCH.pending).length);
      onOpen?.(list.filter(r => OPEN_ST.includes(r.status)).length);
    } catch (err) {
      toast.error(errorText(err, 'تعذّر تحميل العهد'));
    } finally {
      setLoading(false);
    }
  }, [api, R, onWaiting, onOpen]);
  useEffect(() => { load(); }, [load]);

  const q = search.trim().toLowerCase();
  const scoped = records.filter(r => (owner === 'all' || r.ownership === owner) && (!q || searchText(r).includes(q)));
  const counts = Object.fromEntries(Object.keys(MATCH).map(k => [k, scoped.filter(MATCH[k]).length]));
  const shown = scoped.filter(MATCH[filter]);

  const stats = useMemo(() => {
    const act = records.filter(r => ['active', 'exit_pending'].includes(r.status));
    return {
      pending: records.filter(MATCH.pending).length,
      inside: act.filter(r => r.ownership === 'personal').reduce((a, r) => a + itemCount(r), 0),
      out: act.filter(r => r.ownership === 'fablab').reduce((a, r) => a + itemCount(r), 0),
      overdue: records.filter(isOverdue).length
    };
  }, [records]);

  // By beneficiary: what of theirs is inside, what of FabLab's they hold.
  const people = useMemo(() => {
    const map = new Map();
    scoped.forEach(r => {
      const k = personKey(r);
      const p = map.get(k) || { key: k, name: r.beneficiaryName, nationalId: r.beneficiary?.nationalId, phone: r.beneficiary?.phone, userId: r.userId, records: [], inside: 0, holds: 0, pending: 0 };
      p.records.push(r);
      if (['active', 'exit_pending'].includes(r.status)) {
        if (r.ownership === 'personal') p.inside += itemCount(r); else p.holds += itemCount(r);
      }
      if (MATCH.pending(r)) p.pending += 1;
      map.set(k, p);
    });
    return [...map.values()].sort((a, b) => (b.holds + b.inside + b.pending) - (a.holds + a.inside + a.pending) || a.name.localeCompare(b.name, 'ar'));
  }, [scoped]);

  // On the records view: the filtered list; by beneficiary: everything in
  // scope (or the opened person's records).
  const shownForPdf = mode === 'records' ? shown : (person ? scoped.filter(r => personKey(r) === person) : scoped);
  const pdfTitle = mode === 'people' && person
    ? `عهد ${shownForPdf[0]?.beneficiaryName || 'المستفيد'}`
    : `سجل العهد — ${mode === 'records' ? FILTER_AR[filter] : 'حسب المستفيد'}${OWNER_AR[owner]}`;

  const afterSave = (id) => { setEditor(null); load(); setOpen(id); };

  return (
    <div className="tk cu" data-theme={theme} dir="rtl">
      <div className="tk-tab-head">
        <div>
          <h3>🧾 العهد</h3>
          <p>توثيق القطع التي يُدخلها المستفيدون معهم إلى فاب لاب أو مساحات العمل (ملكهم)، والقطع التي يسلّمها فاب لاب للمستفيدين (ملك فاب لاب) — بالصور وبيانات المستفيد كاملة. يعتمد المدير كل عهدة جديدة من صفحته (ومسؤول إدارة المشاريع لما يسجّله أو تذكره حجوزات مساحات العمل)، ولا تُطبع قبل اعتمادها؛ ثم يُسجَّل خروجها أو إرجاعها ويُعتمد.</p>
        </div>
        <div className="cu-tools">
          <input className="tk-in" style={{ maxWidth: 280 }} placeholder="بحث بالاسم أو الهوية أو الجوال أو القطعة…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="بحث" />
          <button type="button" className="tk-btn" onClick={() => setPdfOpen(true)} disabled={!shownForPdf.length}>⬇ PDF</button>
          <button type="button" className="tk-btn primary" onClick={() => setEditor({})}>＋ تسجيل عهدة</button>
        </div>
      </div>

      <div className="cu-stats">
        <button type="button" className="cu-stat amber" onClick={() => { setMode('records'); setFilter('pending'); }}><b>{stats.pending}</b><span>بانتظار الاعتماد</span></button>
        <button type="button" className="cu-stat cyan" onClick={() => { setMode('records'); setOwner('personal'); setFilter('active'); }}><b>{stats.inside}</b><span>قطعة للمستفيدين داخل فاب لاب</span></button>
        <button type="button" className="cu-stat violet" onClick={() => { setMode('records'); setOwner('fablab'); setFilter('active'); }}><b>{stats.out}</b><span>قطعة لفاب لاب لدى المستفيدين</span></button>
        <button type="button" className="cu-stat red" onClick={() => { setMode('records'); setOwner('all'); setFilter('overdue'); }}><b>{stats.overdue}</b><span>تجاوزت الموعد المتوقع</span></button>
      </div>

      <div className="cu-bar">
        <div className="tk-seg" role="radiogroup" aria-label="الملكية">
          {[['all', 'الكل'], ['personal', '🎒 ملك المستفيدين'], ['fablab', '🏷 ملك فاب لاب']].map(([k, t]) => (
            <button key={k} type="button" role="radio" aria-checked={owner === k} onClick={() => setOwner(k)}>{t}</button>
          ))}
        </div>
        <div className="tk-seg" role="radiogroup" aria-label="طريقة العرض">
          {[['records', 'السجلات'], ['people', 'حسب المستفيد']].map(([k, t]) => (
            <button key={k} type="button" role="radio" aria-checked={mode === k} onClick={() => setMode(k)}>{t}</button>
          ))}
        </div>
      </div>

      {mode === 'records' && (
        <KitFilters value={filter} onChange={setFilter} options={[
          { key: 'pending', label: 'بانتظار الاعتماد', count: counts.pending },
          { key: 'active', label: 'قائمة', count: counts.active },
          { key: 'overdue', label: 'تجاوزت الموعد', count: counts.overdue },
          { key: 'closed', label: 'منتهية', count: null },
          { key: 'rejected', label: 'مرفوضة', count: null },
          { key: 'all', label: 'الكل', count: null }
        ]} />
      )}

      {loading ? <div className="tk-doc-loading">جارٍ التحميل…</div> : mode === 'records' ? (
        shown.length ? (
          <div className="cu-list">{shown.map(r => <Card key={r.recordId} api={api} R={R} r={r} onOpen={setOpen} />)}</div>
        ) : (
          <div className="tk-blank">
            <span className="big">🧾</span>
            <b>{EMPTY[filter] || 'لا توجد عهد'}</b>
            {filter === 'pending' && <span>تظهر هنا العهد الجديدة وطلبات الخروج والإرجاع، ومنها ما يذكره المستفيد عند حجز مساحة عمل.</span>}
          </div>
        )
      ) : (
        people.length ? (
          <div className="cu-people">
            {people.map(p => (
              <div key={p.key} className={`cu-person${person === p.key ? ' open' : ''}`}>
                <button type="button" className="cu-person-head" onClick={() => setPerson(x => (x === p.key ? null : p.key))} aria-expanded={person === p.key}>
                  <span className="cu-avatar">{(p.name || '؟').trim().charAt(0)}</span>
                  <span className="cu-person-id">
                    <b>{p.name}</b>
                    <small><span className="mono">{p.nationalId || '—'}</span> · <span className="mono">{p.phone || '—'}</span>{p.userId ? <> · <span className="mono">{p.userId}</span></> : ''}</small>
                  </span>
                  <span className="cu-meta">
                    {p.inside > 0 && <span className="tk-pill cyan">🎒 {p.inside} قطعة له داخل فاب لاب</span>}
                    {p.holds > 0 && <span className="tk-pill violet">🏷 {p.holds} قطعة لفاب لاب لديه</span>}
                    {p.pending > 0 && <span className="tk-pill amber">{p.pending} بانتظار الاعتماد</span>}
                    <span className="tk-pill muted">{p.records.length} سجل</span>
                  </span>
                </button>
                {person === p.key && <div className="cu-list">{p.records.map(r => <Card key={r.recordId} api={api} R={R} r={r} onOpen={setOpen} />)}</div>}
              </div>
            ))}
          </div>
        ) : <div className="tk-blank"><span className="big">👤</span><b>لا توجد عهد</b></div>
      )}

      {open && !editor && (
        <CustodyView api={api} base={base} theme={theme} target={target} recordId={open}
          onClose={() => setOpen(null)} onChanged={load}
          onEdit={(rec) => { setEditor({ record: rec }); }} />
      )}
      {pdfOpen && <PdfDialog api={api} R={R} theme={theme} target={target} records={shownForPdf} defaultTitle={pdfTitle} onClose={() => setPdfOpen(false)} />}
      {editor && (
        <CustodyEditor api={api} base={base} theme={theme} target={target} record={editor.record} preset={editor.preset}
          onClose={() => setEditor(null)} onSaved={afterSave} />
      )}
    </div>
  );
};

export default CustodyBoard;

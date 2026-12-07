import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { compressImage, errorText } from '../TrainingKits/kitApi';
import { Layer, Photo, AddPhotos } from './CustodyParts';
import {
  OWNERSHIP, CATEGORIES, CONDITIONS, B_TYPES, blankItem, todayYmd, routes, uploadPhoto
} from './custodyModel';

const blankPerson = () => ({ name: '', nationalId: '', phone: '', email: '', nationality: '', sex: '', type: 'Beneficiary', organization: '', job: '' });

// A member of a workspace booking → beneficiary fields.
const fromMember = (m, ws) => ({
  name: m?.name || `${m?.firstName || ''} ${m?.lastName || ''}`.trim(), nationalId: m?.nationalId || '', phone: m?.phoneNumber || '',
  email: m?.email || '', nationality: m?.nationality || '', sex: m?.sex || '', type: 'Beneficiary', organization: ws?.organization || '', job: m?.currentJob || ''
});
const fromUser = (u) => ({
  name: u.name || '', nationalId: u.nationalId || '', phone: u.phoneNumber || '', email: u.email || '', nationality: u.nationality || '',
  sex: u.sex || '', type: B_TYPES.some(t => t[0] === u.applicationType) ? u.applicationType : 'Beneficiary', organization: u.entityName || '', job: u.currentJob || ''
});

/**
 * New custody record or edit one that is not approved yet. `preset`
 * fills a new one: { ownership, workspace } (from a workspace booking).
 */
const CustodyEditor = ({ api, base, theme, target, record, preset, onClose, onSaved }) => {
  const R = useMemo(() => routes(base), [base]);
  const editing = !!record;
  const [ownership, setOwnership] = useState(record?.ownership || preset?.ownership || '');
  const [person, setPerson] = useState(() => ({ ...blankPerson(), ...(record?.beneficiary || {}) }));
  const [userId, setUserId] = useState(record?.userId || null);
  const [ws, setWs] = useState(() => (record?.workspaceRequestId
    ? { requestId: record.workspaceRequestId, requestNumber: record.workspaceNumber }
    : preset?.workspace || null));
  const [f, setF] = useState(() => ({
    entryDate: record?.entryDate || todayYmd(),
    expectedExitDate: record?.expectedExitDate || '',
    location: record?.location || '',
    purpose: record?.purpose || '',
    entryNote: record?.entryNote || ''
  }));
  const [items, setItems] = useState(() => (record?.items?.length ? record.items.map(i => ({ ...i })) : [blankItem()]));
  const [pending, setPending] = useState({});   // itemKey → [File]
  const [dropped, setDropped] = useState([]);   // fileIds to delete on save
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  // ── registered beneficiaries ──
  const [q, setQ] = useState('');
  const [hits, setHits] = useState([]);
  const tm = useRef(null);
  useEffect(() => {
    clearTimeout(tm.current);
    if (q.trim().length < 2) { setHits([]); return undefined; }
    tm.current = setTimeout(() => {
      api.get(R.users, { params: { q: q.trim() } }).then(({ data }) => setHits(data.users || [])).catch(() => setHits([]));
    }, 300);
    return () => clearTimeout(tm.current);
  }, [q, api, R]);
  const pickUser = (u) => { setPerson(fromUser(u)); setUserId(u.userId); setQ(''); setHits([]); };

  // ── workspace bookings ──
  const [wq, setWq] = useState('');
  const [wsHits, setWsHits] = useState(null);
  const findWs = () => api.get(R.workspaces, { params: { q: wq.trim() } }).then(({ data }) => setWsHits(data.workspaces || [])).catch(err => toast.error(errorText(err, 'تعذّر البحث')));
  const pickWs = (w) => {
    setWs(w); setWsHits(null); setWq('');
    const leader = (w.members || [])[0];
    if (leader && !person.name) { setPerson(fromMember(leader, w)); setUserId(leader.userId || null); }
    setF(x => ({
      ...x,
      location: x.location || `مساحة العمل ${w.unitCode}`,
      entryDate: editing ? x.entryDate : (w.startDate > todayYmd() ? w.startDate : x.entryDate),
      expectedExitDate: x.expectedExitDate || w.endDate || ''
    }));
  };
  // Preset from a booking: fill the leader once.
  useEffect(() => { if (!editing && preset?.workspace) pickWs(preset.workspace); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const setItem = (k, patch) => setItems(list => list.map(i => (i.key === k ? { ...i, ...patch } : i)));
  const removeItem = (k) => {
    setItems(list => list.filter(i => i.key !== k));
    setPending(p => { const n = { ...p }; delete n[k]; return n; });
  };
  const savedPhotos = (k) => (record?.files || []).filter(x => x.stage === 'entry' && x.itemKey === k && !dropped.includes(x.fileId));
  const addPhotos = async (k, files) => {
    const imgs = files.filter(x => /^image\//.test(x.type));
    if (imgs.length < files.length) toast.warn('تُقبل الصور فقط');
    const small = await Promise.all(imgs.map(compressImage));
    setPending(p => ({ ...p, [k]: [...(p[k] || []), ...small] }));
  };

  const o = OWNERSHIP[ownership];
  const setP = (k) => (e) => setPerson(p => ({ ...p, [k]: e.target.value }));
  const setX = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }));
  const missingPhotos = items.filter(i => !savedPhotos(i.key).length && !(pending[i.key] || []).length).length;

  const save = async () => {
    if (busy) return;
    setProblem('');
    if (!ownership) { setProblem('اختر نوع العهدة'); return; }
    setBusy(true);
    try {
      const body = {
        ownership, userId, beneficiary: person, workspaceRequestId: ws?.requestId || null, ...f,
        expectedExitDate: f.expectedExitDate || null,
        items: items.map(({ exitCondition, exitNotes, ...i }) => i)
      };
      const { data } = editing ? await api.put(R.one(record.recordId), body) : await api.post(R.list, body);
      const id = data.record.recordId;
      for (const fileId of dropped) {
        // eslint-disable-next-line no-await-in-loop
        await api.delete(R.removeFile(id, fileId)).catch(() => {});
      }
      let failed = 0;
      for (const [k, list] of Object.entries(pending)) {
        if (!data.record.items.some(i => i.key === k)) continue;
        for (const file of list) {
          // eslint-disable-next-line no-await-in-loop
          try { await uploadPhoto(api, R, id, file, 'entry', k); } catch { failed += 1; }
        }
      }
      if (failed) toast.warn(`تعذّر رفع ${failed} صورة — أضفها من جديد`);
      toast.success(editing ? 'حُفظت التعديلات' : `سُجّلت العهدة ${data.record.recordNumber} — بانتظار الاعتماد`);
      onSaved(id);
    } catch (err) {
      const msg = errorText(err, 'تعذّر الحفظ');
      setProblem(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const field = (lbl, input, req = false, hint) => (
    <div className="tk-field">
      <span className="tk-lbl">{lbl}{req && <span className="cu-req">*</span>}</span>
      {hint && <p className="tk-hint">{hint}</p>}
      {input}
    </div>
  );

  return (
    <Layer target={target} theme={theme} onClose={() => !busy && onClose()} labelledBy="cu-ed-title">
      <div className="cu-head">
        <h3 id="cu-ed-title">{editing ? `تعديل العهدة ${record.recordNumber}` : 'تسجيل عهدة جديدة'}</h3>
        <button type="button" className="tk-btn ghost icon" onClick={onClose} disabled={busy} aria-label="إغلاق">✕</button>
      </div>

      {!editing && (
        <section className="cu-sec">
          <h4><span className="n">1</span> نوع العهدة</h4>
          <div className="cu-kinds" role="radiogroup">
            {Object.entries(OWNERSHIP).map(([k, x]) => (
              <button key={k} type="button" role="radio" aria-checked={ownership === k} className={`cu-kind${ownership === k ? ' on' : ''} ${k}`} onClick={() => setOwnership(k)}>
                <span className="ico">{x.icon}</span>
                <b>{x.label}</b>
                <small>{x.hint}</small>
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="cu-sec">
        <h4><span className="n">{editing ? 1 : 2}</span> بيانات المستفيد</h4>
        <div className="cu-search">
          <input className="tk-in" placeholder="🔍 ابحث في سجل المستفيدين بالاسم أو الهوية أو الجوال لربط العهدة به…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث في سجل المستفيدين" />
          {hits.length > 0 && (
            <ul className="cu-hits">
              {hits.map(u => (
                <li key={u.userId}><button type="button" onClick={() => pickUser(u)}>
                  <b>{u.name}</b><span className="mono">{u.nationalId}</span><span className="mono">{u.phoneNumber}</span><small>{u.userId}</small>
                </button></li>
              ))}
            </ul>
          )}
        </div>
        {userId
          ? <div className="cu-linked">🔗 مرتبط بسجل المستفيد <b className="mono">{userId}</b> <button type="button" className="tk-more" onClick={() => setUserId(null)}>فك الربط</button></div>
          : <p className="tk-hint">إن لم يكن مسجّلًا من قبل، أدخل بياناته كاملة — تبقى محفوظة مع العهدة.</p>}
        <div className="cu-grid">
          {field('الاسم الكامل', <input className="tk-in" value={person.name} onChange={setP('name')} maxLength={200} />, true)}
          {field('رقم الهوية / الإقامة', <input className="tk-in num" value={person.nationalId} onChange={setP('nationalId')} inputMode="numeric" maxLength={20} />, true)}
          {field('رقم الجوال', <input className="tk-in num" value={person.phone} onChange={setP('phone')} inputMode="tel" maxLength={20} />, true)}
          {field('البريد الإلكتروني', <input className="tk-in" dir="ltr" type="email" value={person.email} onChange={setP('email')} maxLength={150} />)}
          {field('الجنسية', <input className="tk-in" value={person.nationality} onChange={setP('nationality')} maxLength={80} />)}
          {field('الجنس', (
            <div className="tk-seg" role="radiogroup">
              {[['Male', 'ذكر'], ['Female', 'أنثى']].map(([v, t]) => <button key={v} type="button" role="radio" aria-checked={person.sex === v} onClick={() => setPerson(p => ({ ...p, sex: v }))}>{t}</button>)}
            </div>
          ))}
          {field('الصفة', <select className="tk-in" value={person.type} onChange={setP('type')}>{B_TYPES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>)}
          {field('الجهة', <input className="tk-in" value={person.organization} onChange={setP('organization')} maxLength={200} placeholder="الجامعة، الشركة، المدرسة…" />)}
          {field('الوظيفة', <input className="tk-in" value={person.job} onChange={setP('job')} maxLength={150} />)}
        </div>
      </section>

      <section className="cu-sec">
        <h4><span className="n">{editing ? 2 : 3}</span> {o ? `بيانات ${o.entry}` : 'التفاصيل'}</h4>
        <div className="cu-ws">
          {ws
            ? <div className="cu-linked">🪑 مرتبطة بحجز مساحة العمل <b className="mono">{ws.requestNumber}</b>{ws.unitCode ? ` · ${ws.unitCode}` : ''} <button type="button" className="tk-more" onClick={() => setWs(null)}>فك الربط</button></div>
            : (
              <div className="cu-ws-find">
                <input className="tk-in" placeholder="ربط بحجز مساحة عمل (اختياري) — رقم الحجز أو اسم القائد" value={wq} onChange={(e) => setWq(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && findWs()} aria-label="بحث في حجوزات مساحات العمل" />
                <button type="button" className="tk-btn sm" onClick={findWs}>بحث</button>
              </div>
            )}
          {wsHits && !ws && (
            wsHits.length ? (
              <ul className="cu-hits static">
                {wsHits.map(w => (
                  <li key={w.requestId}><button type="button" onClick={() => pickWs(w)}>
                    <b className="mono">{w.requestNumber}</b><span>{w.fullName}</span><span className="mono">{w.unitCode}</span><small>{w.startDate} → {w.endDate}</small>
                  </button></li>
                ))}
              </ul>
            ) : <p className="tk-hint">لا توجد حجوزات مطابقة.</p>
          )}
        </div>
        <div className="cu-grid">
          {field(o?.entryDate || 'التاريخ', <input className="tk-in" type="date" value={f.entryDate} onChange={setX('entryDate')} />, true)}
          {field(o?.expected || 'التاريخ المتوقع', <input className="tk-in" type="date" value={f.expectedExitDate} min={f.entryDate} onChange={setX('expectedExitDate')} />)}
          {field('مكان الحفظ / الاستخدام', <input className="tk-in" value={f.location} onChange={setX('location')} maxLength={200} placeholder="مساحة العمل WS3، المستودع، قسم الإلكترونيات…" />)}
        </div>
        {field(ownership === 'fablab' ? 'الغرض من التسليم' : 'الغرض من إدخالها', <textarea className="tk-in" rows={2} value={f.purpose} onChange={setX('purpose')} maxLength={3000} />, ownership === 'fablab')}
        {field('ملاحظات', <textarea className="tk-in" rows={2} value={f.entryNote} onChange={setX('entryNote')} maxLength={3000} placeholder="أي ملاحظة عن الحالة أو الشروط…" />)}
      </section>

      <section className="cu-sec">
        <h4><span className="n">{editing ? 3 : 4}</span> القطع وصورها <small>({items.length})</small></h4>
        <p className="tk-hint">أضف كل قطعة مع صورة واضحة لها (والرقم التسلسلي إن وُجد). لا تُعتمد العهدة إلا بعد إرفاق صورة لكل قطعة.</p>
        <div className="cu-items">
          {items.map((it, n) => (
            <div className="cu-item" key={it.key}>
              <div className="cu-item-head">
                <span className="cu-item-n">{n + 1}</span>
                <input className="tk-in" value={it.name} onChange={(e) => setItem(it.key, { name: e.target.value })} placeholder="اسم القطعة — مثال: مثقاب كهربائي بوش" maxLength={200} aria-label={`اسم القطعة ${n + 1}`} />
                {items.length > 1 && <button type="button" className="tk-btn ghost icon sm" onClick={() => removeItem(it.key)} aria-label="حذف القطعة" title="حذف القطعة">🗑</button>}
              </div>
              <div className="cu-item-grid">
                <select className="tk-in" value={it.category} onChange={(e) => setItem(it.key, { category: e.target.value })} aria-label="النوع">{CATEGORIES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
                <input className="tk-in num" type="number" min={1} max={9999} value={it.quantity} onChange={(e) => setItem(it.key, { quantity: e.target.value })} aria-label="العدد" title="العدد" />
                <input className="tk-in" value={it.brand} onChange={(e) => setItem(it.key, { brand: e.target.value })} placeholder="الماركة / الموديل" maxLength={150} aria-label="الماركة / الموديل" />
                <input className="tk-in" dir="ltr" value={it.serial} onChange={(e) => setItem(it.key, { serial: e.target.value })} placeholder="Serial No." maxLength={150} aria-label="الرقم التسلسلي" />
                <select className="tk-in" value={it.condition} onChange={(e) => setItem(it.key, { condition: e.target.value })} aria-label="الحالة">{CONDITIONS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
              </div>
              <input className="tk-in" value={it.notes} onChange={(e) => setItem(it.key, { notes: e.target.value })} placeholder="ملاحظات / وصف (خدوش، ملحقات مرفقة…)" maxLength={1000} aria-label="ملاحظات القطعة" />
              <div className="cu-photos">
                {savedPhotos(it.key).map(p => <Photo key={p.fileId} api={api} url={R.file(p.fileId)} alt={it.name} onRemove={() => setDropped(d => [...d, p.fileId])} />)}
                {(pending[it.key] || []).map((file, k) => (
                  <Photo key={`p${k}`} file={file} alt={it.name} onRemove={() => setPending(p => ({ ...p, [it.key]: p[it.key].filter((_, j) => j !== k) }))} />
                ))}
                <AddPhotos onPick={(files) => addPhotos(it.key, files)} />
              </div>
            </div>
          ))}
        </div>
        <button type="button" className="tk-btn" onClick={() => setItems(l => [...l, blankItem()])} disabled={items.length >= 50}>＋ إضافة قطعة</button>
      </section>

      {missingPhotos > 0 && <div className="tk-note amber" style={{ margin: 0 }}><span className="tk-note-ico">📷</span><div><b>{missingPhotos === 1 ? 'قطعة بلا صورة' : `${missingPhotos} قطع بلا صور`}</b>يمكن الحفظ الآن، لكن الاعتماد يحتاج صورة لكل قطعة.</div></div>}
      {problem && <div className="tk-note red" style={{ margin: 0 }}><span className="tk-note-ico">!</span><div>{problem}</div></div>}
      <div className="tk-modal-actions">
        <button type="button" className="tk-btn ghost" onClick={onClose} disabled={busy}>إلغاء</button>
        <button type="button" className="tk-btn primary" onClick={save} disabled={busy}>{busy ? 'جارٍ الحفظ…' : editing ? 'حفظ التعديلات' : 'حفظ وإرسال للاعتماد'}</button>
      </div>
    </Layer>
  );
};

export default CustodyEditor;

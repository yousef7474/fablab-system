import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import employeeApi from '../../config/employeeApi';
import KitList, { KitFilters } from './KitList';
import KitEditor from './KitEditor';
import KitReview from './KitReview';
import { AddLevelDialog } from './KitLevels';
import { blankState, analyze } from './kitModel';
import { exampleKitData, exampleImages } from './kitExample';
import { errorText, uploadFile } from './kitApi';
import WorkshopRequestEditor from '../Requests/workshop/WorkshopRequestEditor';
import { createWorkshopRequest } from '../Requests/workshop/wrApi';
import './TrainingKits.css';

// Employee dashboard tab «الحقائب التدريبية»: the employee's kits, a new
// kit, and the editor / review screens.
const EmployeeKitsTab = ({ portalTarget, theme }) => {
  const [kits, setKits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [editing, setEditing] = useState(null); // full kit object
  const [viewing, setViewing] = useState(null); // kitId
  const [creating, setCreating] = useState(false);
  const [wrEditing, setWrEditing] = useState(null); // a workshop request started from an approved kit
  const [trash, setTrash] = useState([]);           // kits the employee deleted (restorable)
  const [addLevelOf, setAddLevelOf] = useState(null); // «＋ مستوى»: a kit of the family

  const load = useCallback(async () => {
    try {
      const [{ data }, t] = await Promise.all([
        employeeApi.get('/training-kits/mine'),
        employeeApi.get('/training-kits/mine/trash').catch(() => ({ data: [] }))
      ]);
      setKits(Array.isArray(data) ? data : []);
      setTrash(Array.isArray(t.data) ? t.data : []);
    } catch (err) {
      toast.error(errorText(err, 'تعذّر تحميل الحقائب'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const openEditor = async (kitId) => {
    try {
      const { data } = await employeeApi.get(`/training-kits/mine/${kitId}`);
      setViewing(null);
      setEditing(data);
    } catch (err) {
      toast.error(errorText(err, 'تعذّر فتح الحقيبة'));
    }
  };

  const create = async () => {
    setCreating(true);
    try {
      const data = blankState();
      const { data: kit } = await employeeApi.post('/training-kits/mine', { data, completion: analyze(data).pct });
      const { data: full } = await employeeApi.get(`/training-kits/mine/${kit.kitId}`);
      setEditing(full);
      load();
    } catch (err) {
      toast.error(errorText(err, 'تعذّر إنشاء حقيبة جديدة'));
    } finally {
      setCreating(false);
    }
  };

  // A copy of the example kit (real FabLab kit, with its reference
  // images) — to see a filled kit and to try the review flow.
  const createExample = async () => {
    setCreating(true);
    try {
      const data = exampleKitData();
      const { data: kit } = await employeeApi.post('/training-kits/mine', { data, completion: analyze(data).pct });
      for (const img of exampleImages()) {
        try {
          const up = await uploadFile(employeeApi, kit.kitId, img.file, 'image');
          data.images.push({ id: up.fileId.slice(0, 8), outputId: data.outputs[img.output].id, fileId: up.fileId, name: up.name, caption: img.caption });
          // The student guide shows the assembled model as the final output.
          if (img.output === 0 && data.forms?.guide?.finalOutput) data.forms.guide.finalOutput.imageFileId = up.fileId;
          // …and the same drawings are the ad images of the media form.
          data.forms?.media?.images?.push({ fileId: up.fileId, name: up.name, size: up.size, mime: up.mime, caption: img.caption });
        } catch { /* the example still works without its pictures */ }
      }
      await employeeApi.put(`/training-kits/mine/${kit.kitId}`, { data, completion: analyze(data).pct });
      const { data: full } = await employeeApi.get(`/training-kits/mine/${kit.kitId}`);
      setEditing(full);
      load();
    } catch (err) {
      toast.error(errorText(err, 'تعذّر إنشاء حقيبة المثال'));
    } finally {
      setCreating(false);
    }
  };

  // «🛠 طلب ورشة من هذه الحقيبة» — a new request prefilled from the kit.
  const requestWorkshop = async (k) => {
    setCreating(true);
    try {
      const full = await createWorkshopRequest(employeeApi, k.id || k.kitId);
      setViewing(null);
      setWrEditing(full);
    } catch (err) {
      toast.error(errorText(err, 'تعذّر إنشاء طلب الورشة'));
    } finally {
      setCreating(false);
    }
  };

  // Any kit — draft, under review or approved — moves to «المحذوفة»,
  // from where it can be restored as it was.
  const remove = async (k) => {
    const name = k.title || 'بلا اسم';
    const note = k.status === 'approved'
      ? 'ستختفي من الحقائب المعتمدة ولن يمكن طلب ورشة منها حتى تستعيدها.'
      : ['pm_review', 'manager_review'].includes(k.status)
        ? 'ستُسحب من المراجعة لدى مسؤول إدارة المشاريع والمدير حتى تستعيدها.'
        : '';
    if (!window.confirm(`نقل الحقيبة «${name}» إلى المحذوفة؟\n${note}\nيمكنك استعادتها من «🗃 المحذوفة» في أي وقت.`)) return;
    try {
      await employeeApi.delete(`/training-kits/mine/${k.kitId}`);
      toast.success(`نُقلت «${name}» إلى المحذوفة — يمكنك استعادتها من هناك`);
      setViewing(null);
      load();
    } catch (err) {
      toast.error(errorText(err, 'تعذّر الحذف'));
    }
  };
  const restore = async (k) => {
    try {
      await employeeApi.post(`/training-kits/mine/${k.kitId}/restore`);
      toast.success(`استُعيدت «${k.title || 'بلا اسم'}» بحالتها السابقة`);
      setFilter('all');
      load();
    } catch (err) {
      toast.error(errorText(err, 'تعذّرت الاستعادة'));
    }
  };

  // Editable kits open in the editor; kits under review or approved open
  // read-only with their history.
  const open = (k) => (['draft', 'returned'].includes(k.status) ? openEditor(k.kitId) : setViewing(k.kitId));

  const counts = useMemo(() => ({
    all: kits.length,
    draft: kits.filter(k => k.status === 'draft').length,
    review: kits.filter(k => ['pm_review', 'manager_review'].includes(k.status)).length,
    returned: kits.filter(k => k.status === 'returned').length,
    approved: kits.filter(k => k.status === 'approved').length
  }), [kits]);
  const shown = filter === 'trash' ? trash : kits.filter(k => filter === 'all'
    || (filter === 'review' ? ['pm_review', 'manager_review'].includes(k.status) : k.status === filter));

  return (
    <div className="tk" data-theme={theme} dir="rtl">
      <div className="tk-tab-head">
        <div>
          <h3>🎒 الحقائب التدريبية</h3>
          <p>عبّئ قالب الحقيبة التدريبية وأرسله لمسؤول إدارة المشاريع ثم للمدير للاعتماد. يُحفظ كل إصدار مع ملاحظات المراجعين، والحقائب المعتمدة تبقى هنا لاستخدامها في طلب ورشة لاحقًا.</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="tk-btn" onClick={createExample} disabled={creating} title="نسخة من حقيبة حقيقية مكتملة لترى طريقة التعبئة وتجرّب مسار الاعتماد">📖 ابدأ من حقيبة مثال</button>
          <button type="button" className="tk-btn primary" onClick={create} disabled={creating}>＋ {creating ? 'جارٍ الإنشاء…' : 'حقيبة جديدة'}</button>
        </div>
      </div>

      <KitFilters value={filter} onChange={setFilter} options={[
        { key: 'all', label: 'الكل', count: counts.all },
        { key: 'draft', label: 'مسودات', count: counts.draft },
        { key: 'returned', label: 'معادة للتعديل', count: counts.returned },
        { key: 'review', label: 'قيد المراجعة', count: counts.review },
        { key: 'approved', label: 'معتمدة', count: counts.approved },
        { key: 'trash', label: '🗃 المحذوفة', count: trash.length }
      ]} />
      {kits.some(k => k.editOpen) && kits.some(k => !['draft', 'returned'].includes(k.status)) && filter !== 'trash' && (
        <div className="tk-note amber" style={{ marginBottom: 12 }}><span className="tk-note-ico">✏️</span><div><b>التعديل المؤقت مفتوح</b>يمكنك تعديل حقائبك المرسلة والمعتمدة وإعادة إرسالها: افتح الحقيبة واضغط «✎ تعديل الحقيبة»، ثم «إرسال التعديلات» — تصل نسخة جديدة لإدارة المشاريع والمدير لاستكمال مراجعتها، ويبقى الإصدار المعتمد مستخدمًا حتى يُعتمد الجديد.</div></div>
      )}
      {kits.some(k => k.withdrawal && !k.withdrawal.resentAt && k.status === 'returned') && filter !== 'trash' && (
        <div className="tk-note red" style={{ marginBottom: 12 }}><span className="tk-note-ico">⛔</span><div><b>سحب المدير اعتماد {kits.filter(k => k.withdrawal && !k.withdrawal.resentAt && k.status === 'returned').length === 1 ? 'إحدى حقائبك' : 'بعض حقائبك'} للتعديل</b>{kits.filter(k => k.withdrawal && !k.withdrawal.resentAt && k.status === 'returned').map(k => `«${k.title || 'بلا اسم'}»`).join('، ')} — افتحها لترى الملاحظات، عدّلها ثم أعد إرسالها. لا تُستخدم في طلب ورشة حتى تُعتمد من جديد.</div></div>
      )}
      {kits.some(k => k.activityNote && !k.activityNote.seenAt) && filter !== 'trash' && (
        <div className="tk-note violet" style={{ marginBottom: 12 }}><span className="tk-note-ico">🎯</span><div><b>حُوّلت {kits.filter(k => k.activityNote && !k.activityNote.seenAt).length === 1 ? 'إحدى حقائبك' : 'بعض حقائبك'} إلى حقيبة أنشطة</b>{kits.filter(k => k.activityNote && !k.activityNote.seenAt).map(k => `«${k.title || 'بلا اسم'}»`).join('، ')} — افتحها لترى السبب والتعديلات المطلوبة.</div></div>
      )}
      {filter === 'trash' && trash.length > 0 && (
        <div className="tk-note cyan" style={{ marginBottom: 12 }}><span className="tk-note-ico">🗃</span><div><b>أرشيف الحقائب المحذوفة</b>الحقائب التي حذفتها تبقى هنا. اضغط «↩ استعادة» لإرجاع أي حقيبة بحالتها ومحتواها وسجل مراجعاتها كما كانت.</div></div>
      )}

      {loading ? <div className="tk-doc-loading">جارٍ التحميل…</div> : (
        <KitList kits={shown} onOpen={filter === 'trash' ? restore : open}
          onAddLevel={filter === 'trash' ? undefined : setAddLevelOf}
          cardAction={(k) => (filter === 'trash'
            ? <button type="button" className="tk-btn sm ok" onClick={() => restore(k)} title="استعادة الحقيبة">↩ استعادة</button>
            : (
              <>
                {!k.levelNo && <button type="button" className="tk-btn sm ghost" onClick={() => setAddLevelOf(k)} title="قسّم الحقيبة إلى مستويات (تصميم، تصنيع، برمجة…) — يُعتمد كل مستوى وحده">＋ مستوى</button>}
                <button type="button" className="tk-btn sm ghost icon tk-card-del" onClick={() => remove(k)} aria-label={`حذف «${k.title || 'بلا اسم'}»`} title="حذف (تُنقل إلى المحذوفة)">🗑</button>
              </>
            ))}
          empty={{
          title: filter === 'trash' ? 'لا توجد حقائب محذوفة' : filter === 'all' ? 'لم تبدأ أي حقيبة بعد' : 'لا توجد حقائب في هذا التصنيف',
          text: filter === 'all' ? 'ابدأ حقيبة جديدة — تُحفظ تلقائيًا ويمكنك إكمالها لاحقًا. أو افتح حقيبة مثال مكتملة لترى طريقة التعبئة.' : '',
          action: filter === 'all' ? (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
              <button type="button" className="tk-btn" onClick={createExample} disabled={creating}>📖 ابدأ من حقيبة مثال</button>
              <button type="button" className="tk-btn primary" onClick={create} disabled={creating}>＋ حقيبة جديدة</button>
            </div>
          ) : null
        }} />
      )}

      {addLevelOf && (
        <AddLevelDialog api={employeeApi} kit={addLevelOf} onClose={() => setAddLevelOf(null)}
          onCreated={(full) => { setAddLevelOf(null); setViewing(null); setEditing(full); load(); }} />
      )}
      {editing && (
        <KitEditor key={editing.kitId} api={employeeApi} kit={editing} portalTarget={portalTarget} theme={theme}
          onOpenLevel={(l) => { setEditing(null); open({ ...l, kitId: l.kitId || l.id }); }}
          onAddLevel={(k) => setAddLevelOf(k)}
          onClose={() => { setEditing(null); load(); }}
          onSubmitted={() => { setEditing(null); load(); }} />
      )}
      {viewing && (
        <KitReview api={employeeApi} scope="mine" kitId={viewing} portalTarget={portalTarget} theme={theme}
          onClose={() => { setViewing(null); load(); }}
          onEdit={(k) => openEditor(k.kitId)}
          onOpenLevel={(l) => open({ ...l, kitId: l.kitId || l.id })}
          extraActions={(k) => (
            <>
              <button type="button" className="tk-btn" onClick={() => setAddLevelOf(k)} title="أضف مستوى جديدًا لهذه الحقيبة (تصميم، تصنيع، برمجة…) — يُعتمد وحده">🧩 <span className="hide-sm">إضافة مستوى</span></button>
              <button type="button" className="tk-btn danger" onClick={() => remove(k)} title="تُنقل إلى «المحذوفة» ويمكن استعادتها">🗑 <span className="hide-sm">حذف</span></button>
              {k.approvedVersion > 0 && (
                <button type="button" className="tk-btn primary" onClick={() => requestWorkshop(k)} disabled={creating} title="ورشة جديدة مبنية على هذه الحقيبة — تمر على مسؤول إدارة المشاريع ثم المدير">
                  🛠 <span className="hide-sm">{creating ? 'جارٍ الإنشاء…' : 'طلب ورشة من هذه الحقيبة'}</span>
                </button>
              )}
            </>
          )} />
      )}
      {wrEditing && (
        <WorkshopRequestEditor api={employeeApi} doc={wrEditing} portalTarget={portalTarget} theme={theme}
          onClose={() => { setWrEditing(null); toast.info('تجد طلب الورشة في تبويب «الطلبات»'); }}
          onSubmitted={() => { setWrEditing(null); toast.info('تابع حالة الطلب من تبويب «الطلبات»'); }} />
      )}
    </div>
  );
};

export default EmployeeKitsTab;

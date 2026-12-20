import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import api from '../../config/api';
import KitList, { KitFilters } from '../TrainingKits/KitList';
import KitReview from '../TrainingKits/KitReview';
import { useHostTheme } from '../TrainingKits/KitParts';
import { errorText } from '../TrainingKits/kitApi';
import { WR_KIND } from './workshop/wrKind';
import { FR_KIND } from './finance/frKind';
import { PRODUCT_KIND } from '../Products/prKind';
import { MEETING_KIND } from './meeting/mtKind';
import { MEDIA_KIND } from './media/mediaKind';
import MediaReview from './media/MediaReview';
import FinanceRequestEditor from './finance/FinanceRequestEditor';
import { managerMissing } from './finance/frModel';
import '../TrainingKits/TrainingKits.css';
import '../ExecutionPlans/Plans.css';
import './workshop/WorkshopRequest.css';

// Manager board: workshop requests (طلبات الورش — approving one creates
// the workshop), financial requests (طلبات الصرف المالي — approved ones
// are printed and signed) and design requests (طلبات التصميم — designer ⇄
// employee first), each after the project manager's review.
export const REQUEST_TYPES = [
  { key: 'workshop', kind: WR_KIND, label: 'طلبات الورش', none: 'لا توجد طلبات ورش' },
  { key: 'finance', kind: FR_KIND, label: 'طلبات الصرف المالي', none: 'لا توجد طلبات صرف' },
  { key: 'product', kind: PRODUCT_KIND, label: 'طلبات إنشاء المنتجات', none: 'لا توجد طلبات منتجات' },
  { key: 'meeting', kind: MEETING_KIND, label: 'اللقاءات التقنية', none: 'لا توجد مقترحات لقاءات' },
  { key: 'media', kind: MEDIA_KIND, label: 'طلبات التصميم', none: 'لا توجد طلبات تصميم' }
];
// The media request names its manager routes `manager`.
const adminRoutes = (kind) => kind.routes.admin || kind.routes.manager;

// An approved workshop request shows that its workshop was created.
const madeWorkshop = (d) => (d.workshopId ? <span className="wr-made">✓ أُنشئت الورشة</span> : null);
const extraFor = (kind) => (kind === WR_KIND ? madeWorkshop : undefined);

// The financial request reaches the manager straight from the employee,
// filled up to «الضيافة والبنود الأخرى»: the manager fills pricing and
// funding (and may edit the human resources) before approving.
const financePart = (theme) => ({
  title: '✏️ بنود المدير — التكلفة والتسعير، والتمويل والصرف',
  note: 'عبّأ الموظف الطلب حتى «الضيافة والبنود الأخرى». حدد نسبة الدخل وقيمة تسجيل المستفيد، ومصدر التمويل وطريقة الصرف ومبرراته — ولك تعديل بنود الموارد البشرية والضيافة (الحفل الختامي والهدايا والسناكات) بالكامل — ثم اعتمد الطلب.',
  missing: (data) => managerMissing(data).map(x => x.text),
  render: ({ doc, data, onDone }) => (
    <FinanceRequestEditor api={api} theme={theme} doc={{ ...doc, data }} onClose={onDone}
      review={{ save: (d) => api.put(`/financial-requests/admin/requests/${doc.id}/data`, { data: d }), onDone }} />
  )
});

// The review screen for a type: the design request has its own.
const Review = ({ kind, id, theme, onClose, onChanged }) => (kind === MEDIA_KIND
  ? <MediaReview api={api} role="manager" requestId={id} theme={theme} onClose={onClose} onChanged={onChanged} />
  : <KitReview api={api} scope="admin" kind={kind} kitId={id} theme={theme} extraActions={extraFor(kind)} onClose={onClose} onChanged={onChanged}
      managerPart={kind === FR_KIND ? financePart(theme) : undefined} />);

const searchText = (kind, d) => `${d.title || ''} ${d.author?.name || ''} ${kind.fmtNo(d.number)}`.toLowerCase();

// Approvals hub: both pending queues on one page.
export const RequestApprovals = () => {
  const theme = useHostTheme();
  const [lists, setLists] = useState({});
  const [open, setOpen] = useState(null); // { kind, id }
  const load = useCallback(async () => {
    const next = {};
    await Promise.all(REQUEST_TYPES.map(async (t) => {
      try {
        const { data } = await api.get(adminRoutes(t.kind).list, { params: { scope: 'pending' } });
        next[t.key] = Array.isArray(data) ? data : [];
      } catch (err) {
        next[t.key] = [];
        toast.error(errorText(err, `تعذّر تحميل ${t.label}`));
      }
    }));
    setLists(next);
  }, []);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="tk" data-theme={theme} dir="rtl">
      <div className="tk-tab-head">
        <div>
          <h3>📨 الطلبات بانتظار الاعتماد</h3>
          <p>طلبات الورش بعد مراجعة مسؤول إدارة المشاريع — واعتمادها يُنشئ الورشة. طلبات الصرف تصلك من الموظف مباشرة: أكمل التسعير والتمويل ثم اعتمدها لتُطبع للتوقيع. وطلب التصميم يصلك بعد موافقة منفذ الطلب على التصميم.</p>
        </div>
      </div>
      {REQUEST_TYPES.map(t => (
        <section key={t.key} style={{ marginBottom: 22 }}>
          <h4 className="tk-panel-title" style={{ margin: '0 0 10px' }}>{t.kind.icon} {t.label} <span className="tk-pill muted">{(lists[t.key] || []).length}</span></h4>
          <KitList kits={lists[t.key] || []} kind={t.kind} showAuthor onOpen={(d) => setOpen({ kind: t.kind, id: d.id })} empty={{ title: `${t.none} بانتظار الاعتماد` }} />
        </section>
      ))}
      {open && <Review kind={open.kind} id={open.id} theme={theme} onClose={() => { setOpen(null); load(); }} onChanged={load} />}
    </div>
  );
};

// kind.managerOnly (طلبات الصرف): older requests still at pm_review wait for the manager too.
const waitsForManager = (d, kind) => ['manager_review', 'brief_manager'].includes(d.status) || (!!kind?.managerOnly && d.status === 'pm_review');
const MATCH = {
  approved: (d) => d.status === 'approved',
  pending: (d, kind) => waitsForManager(d, kind),
  progress: (d, kind) => !waitsForManager(d, kind) && !['approved', 'draft'].includes(d.status),
  all: () => true
};

// Sidebar tab: archive of both request types, with a type switch.
export const ManagerRequestsTab = () => {
  const theme = useHostTheme();
  const [type, setType] = useState(() => { try { const t = localStorage.getItem('mgrRequestsType'); return REQUEST_TYPES.some(x => x.key === t) ? t : 'workshop'; } catch { return 'workshop'; } });
  const [lists, setLists] = useState({});
  const [filter, setFilter] = useState('pending');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(null);
  const T = REQUEST_TYPES.find(t => t.key === type);

  const load = useCallback(async () => {
    const next = {};
    await Promise.all(REQUEST_TYPES.map(async (t) => {
      try {
        const { data } = await api.get(adminRoutes(t.kind).list);
        next[t.key] = Array.isArray(data) ? data : [];
      } catch (err) {
        next[t.key] = [];
        toast.error(errorText(err, `تعذّر تحميل ${t.label}`));
      }
    }));
    setLists(next);
  }, []);
  useEffect(() => { load(); }, [load]);

  const switchType = (key) => { setType(key); setOpen(null); setSearch(''); try { localStorage.setItem('mgrRequestsType', key); } catch { /* ignore */ } };
  const docs = useMemo(() => lists[type] || [], [lists, type]);
  const counts = useMemo(() => Object.fromEntries(Object.keys(MATCH).map(f => [f, docs.filter(d => MATCH[f](d, T.kind)).length])), [docs, T.kind]);
  const q = search.trim().toLowerCase();
  const shown = docs.filter(d => MATCH[filter](d, T.kind) && (!q || searchText(T.kind, d).includes(q)));

  return (
    <div className="tk" data-theme={theme} dir="rtl">
      <div className="tk-tab-head">
        <div className="ep-kindswitch" role="tablist" aria-label="نوع الطلبات">
          {REQUEST_TYPES.map(t => {
            const waiting = (lists[t.key] || []).filter(d => waitsForManager(d, t.kind)).length;
            return (
              <button key={t.key} type="button" role="tab" aria-selected={type === t.key} onClick={() => switchType(t.key)}>
                <span aria-hidden="true">{t.kind.icon}</span> {t.label}
                {waiting > 0 && <span className="c" title="بانتظار اعتمادك">{waiting}</span>}
              </button>
            );
          })}
        </div>
        <input className="tk-in" style={{ maxWidth: 280 }} placeholder="بحث بالعنوان أو الموظف أو الرقم…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="بحث" />
      </div>
      <p className="tk-muted-s" style={{ margin: '0 0 12px' }}>
        {type === 'workshop'
          ? 'طلبات إقامة ورشة من حقيبة تدريبية معتمدة. اعتمادك النهائي يُنشئ الورشة تلقائيًا في نظام الورش.'
          : type === 'finance'
            ? 'طلبات الصرف المالي للبرامج والمشاريع تصلك من الموظف مباشرة بعد «الضيافة والبنود الأخرى»: عبّئ التكلفة والتسعير والتمويل والصرف — ولك تعديل الموارد البشرية — ثم اعتمد الطلب واطبعه للتوقيع والختم.'
            : type === 'product'
              ? 'منتجات يصممها الموظفون لتُصنع في الفاب لاب: الهدف والغرض، والتصميم، والمواد والتكلفة، وخطة التنفيذ — بعد مراجعة مسؤول إدارة المشاريع.'
              : type === 'meeting'
                ? 'مقترحات اللقاءات التقنية على نموذج الفاب لاب: بطاقة اللقاء، والأهداف، والدعوات، والجدول والسيناريو، ومحاور الحوار، والميزانية، ودور الفريق — تصلك بعد مراجعة مسؤول إدارة المشاريع للاعتماد النهائي.'
                : 'طلبات تصميم الإعلانات: تعتمد الطلب مبدئيًا بعد مسؤول إدارة المشاريع فيُحوَّل لصفحة الإدارة والمشرف العام على الإعلام، ثم يعود إليك التصميم النهائي بعد مراجعة الإدارة ومسؤول إدارة المشاريع للاعتماد والتنزيل. يظهر سجل المسار كاملًا مع كل نسخة تصميم.'}
      </p>
      <KitFilters value={filter} onChange={setFilter} options={[
        { key: 'pending', label: 'بانتظار اعتمادي', count: counts.pending },
        { key: 'approved', label: 'المعتمدة', count: counts.approved },
        { key: 'progress', label: 'قيد المراجعة والتعديل', count: counts.progress },
        { key: 'all', label: 'الكل', count: counts.all }
      ]} />
      <KitList kits={shown} kind={T.kind} showAuthor onOpen={(d) => setOpen(d.id)} empty={{ title: T.none }} />
      {open && <Review kind={T.kind} id={open} theme={theme} onClose={() => { setOpen(null); load(); }} onChanged={load} />}
    </div>
  );
};

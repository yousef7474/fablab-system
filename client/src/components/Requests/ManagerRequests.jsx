import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

// Manager board («الاعتمادات والطلبات» → «الطلبات»): workshop requests
// (طلبات الورش — approving one creates the workshop; sending one from a
// kit issues the kit's finance form as a financial request), financial
// requests (طلبات الصرف المالي — straight to the manager; approving one
// opens its design request; approved ones are printed and signed), design
// requests (طلبات التصميم), product requests and technical meetings.
export const REQUEST_TYPES = [
  { key: 'workshop', kind: WR_KIND, label: 'طلبات الورش', none: 'لا توجد طلبات ورش' },
  { key: 'finance', kind: FR_KIND, label: 'طلبات الصرف المالي', none: 'لا توجد طلبات صرف' },
  { key: 'product', kind: PRODUCT_KIND, label: 'طلبات إنشاء المنتجات', none: 'لا توجد طلبات منتجات' },
  { key: 'meeting', kind: MEETING_KIND, label: 'اللقاءات التقنية', none: 'لا توجد مقترحات لقاءات' },
  { key: 'media', kind: MEDIA_KIND, label: 'طلبات التصميم', none: 'لا توجد طلبات تصميم' }
];
// The media request names its manager routes `manager`.
const adminRoutes = (kind) => kind.routes.admin || kind.routes.manager;
// Not finally closed: waiting for the manager, at the PM or back with the
// employee for edits (an approved request is closed).
const isOpen = (d) => !['approved', 'draft'].includes(d.status);
const openCount = (key) => {
  const t = REQUEST_TYPES.find(x => x.key === key);
  return { url: adminRoutes(t.kind).list, pick: (d) => (Array.isArray(d) ? d.filter(isOpen).length : 0) };
};
// The Approvals hub's badges: «الطلبات» (every type but the products) and
// «طلبات إنشاء المنتجات» — the requests not closed yet.
export const OTHER_REQUEST_TYPES = REQUEST_TYPES.filter(t => t.key !== 'product').map(t => t.key);
export const REQUEST_OPEN = OTHER_REQUEST_TYPES.map(openCount);
export const PRODUCT_OPEN = openCount('product');

// A workshop request shows the finance form it issued, and once approved
// that its workshop was created.
const madeWorkshop = (d) => (
  <>
    {d.financeRequest?.no && <span className="wr-made fin" title="صدر تلقائيًا عند اعتماد طلب الورشة — تجده في «طلبات الصرف المالي»">💰 نموذج المالية {d.financeRequest.no}</span>}
    {d.workshopId && <span className="wr-made">✓ أُنشئت الورشة</span>}
  </>
);
const extraFor = (kind) => (kind === WR_KIND ? madeWorkshop : undefined);

// The financial request reaches the manager straight from the employee —
// or issued from a kit when its workshop request is sent — filled up to
// «الضيافة والبنود الأخرى»: the manager completes pricing and funding (the
// fee, date and justification come prefilled from the workshop request)
// and may edit the human resources, then approves.
const financePart = (theme) => ({
  title: '✏️ بنود المدير — التكلفة والتسعير، والتمويل والصرف',
  note: 'عبّأ الموظف الطلب حتى «الضيافة والبنود الأخرى» — أو صدر تلقائيًا من نموذج المالية للحقيبة عند اعتماد طلب ورشة منها وتحويلها إلى ورشة (وفيه قيمة التسجيل وتاريخ الحاجة والمبررات من طلب الورشة). أكمل ما بقي من التسعير والتمويل، ولك تعديل بنود الموارد البشرية والضيافة بالكامل — ثم اعتمد الطلب: يصبح طلب تصميم الإعلان جاهزًا لمنفذ الطلب، معبأً بتكلفة البرنامج المعتمدة، فيرسله إلى صفحة الإدارة.',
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

// pm_review is the project manager's (also a workshop's finance form).
const waitsForManager = (d, kind) => ['manager_review', 'brief_manager'].includes(d.status) || (!!kind?.managerOnly && d.status === 'pm_review');
const MATCH = {
  approved: (d) => d.status === 'approved',
  pending: (d, kind) => waitsForManager(d, kind),
  progress: (d, kind) => !waitsForManager(d, kind) && !['approved', 'draft'].includes(d.status),
  all: () => true
};

// Request types (`types`: their keys; every type by default) with a type
// switch — pending first. onCount(n): the requests not closed yet across
// the types (the hub's badge).
export const ManagerRequestsTab = ({ onCount, types }) => {
  const countRef = useRef(onCount);
  countRef.current = onCount;
  const theme = useHostTheme();
  const TYPES = useMemo(() => (types ? REQUEST_TYPES.filter(t => types.includes(t.key)) : REQUEST_TYPES), [types]);
  const storeKey = TYPES.length === 1 ? null : 'mgrRequestsType';
  const [type, setType] = useState(() => {
    if (!storeKey) return TYPES[0].key;
    try { const t = localStorage.getItem(storeKey); return TYPES.some(x => x.key === t) ? t : TYPES[0].key; } catch { return TYPES[0].key; }
  });
  const [lists, setLists] = useState({});
  const [filter, setFilter] = useState('pending');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(null);
  const T = TYPES.find(t => t.key === type) || TYPES[0];

  const load = useCallback(async () => {
    const next = {};
    await Promise.all(TYPES.map(async (t) => {
      try {
        const { data } = await api.get(adminRoutes(t.kind).list);
        next[t.key] = Array.isArray(data) ? data : [];
      } catch (err) {
        next[t.key] = [];
        toast.error(errorText(err, `تعذّر تحميل ${t.label}`));
      }
    }));
    setLists(next);
    if (countRef.current) countRef.current(TYPES.reduce((a, t) => a + (next[t.key] || []).filter(isOpen).length, 0));
  }, [TYPES]);
  useEffect(() => { load(); }, [load]);

  const switchType = (key) => { setType(key); setOpen(null); setSearch(''); try { if (storeKey) localStorage.setItem(storeKey, key); } catch { /* ignore */ } };
  const docs = useMemo(() => lists[type] || [], [lists, type]);
  const counts = useMemo(() => Object.fromEntries(Object.keys(MATCH).map(f => [f, docs.filter(d => MATCH[f](d, T.kind)).length])), [docs, T.kind]);
  const q = search.trim().toLowerCase();
  const shown = docs.filter(d => MATCH[filter](d, T.kind) && (!q || searchText(T.kind, d).includes(q)));

  return (
    <div className="tk" data-theme={theme} dir="rtl">
      <div className="tk-tab-head">
        {TYPES.length > 1 ? (
          <div className="ep-kindswitch" role="tablist" aria-label="نوع الطلبات">
            {TYPES.map(t => {
              const open = (lists[t.key] || []).filter(isOpen).length;
              return (
                <button key={t.key} type="button" role="tab" aria-selected={type === t.key} onClick={() => switchType(t.key)}>
                  <span aria-hidden="true">{t.kind.icon}</span> {t.label}
                  {open > 0 && <span className="c" title="مفتوحة — بانتظار اعتمادك أو قيد المراجعة والتعديل">{open}</span>}
                </button>
              );
            })}
          </div>
        ) : <h3 style={{ margin: 0 }}><span aria-hidden="true">{T.kind.icon}</span> {T.label}</h3>}
        <input className="tk-in" style={{ maxWidth: 280 }} placeholder="بحث بالعنوان أو الموظف أو الرقم…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="بحث" />
      </div>
      <p className="tk-muted-s" style={{ margin: '0 0 12px' }}>
        {type === 'workshop'
          ? 'طلبات إقامة ورشة من حقيبة تدريبية معتمدة — اعتمادك النهائي يُنشئ الورشة تلقائيًا في نظام الورش، ويُصدر نموذج المالية للحقيبة إليك في «طلبات الصرف المالي».'
          : type === 'finance'
            ? 'طلبات الصرف المالي تصلك من الموظف مباشرة، أو تصدر تلقائيًا من نموذج المالية للحقيبة عند اعتمادك طلب ورشة منها (تحويل الحقيبة إلى ورشة). أكمل التسعير والتمويل — ولك تعديل الموارد البشرية — ثم اعتمد الطلب: يُفتح طلب تصميم الإعلان للمشرف العام على الإعلام، ويُطبع الطلب للتوقيع والختم.'
            : type === 'product'
              ? 'منتجات يصممها الموظفون لتُصنع في الفاب لاب: الهدف والغرض، والتصميم، والمواد والتكلفة، وخطة التنفيذ — بعد مراجعة مسؤول إدارة المشاريع.'
              : type === 'meeting'
                ? 'مقترحات اللقاءات التقنية على نموذج الفاب لاب: بطاقة اللقاء، والأهداف، والدعوات، والجدول والسيناريو، ومحاور الحوار، والميزانية، ودور الفريق — تصلك بعد مراجعة مسؤول إدارة المشاريع للاعتماد النهائي.'
                : 'طلبات تصميم الإعلانات: تعتمد الطلب مبدئيًا بعد مسؤول إدارة المشاريع فيُحوَّل لصفحة الإدارة والمشرف العام على الإعلام، ثم يعود إليك التصميم النهائي بعد مراجعة الإدارة ومسؤول إدارة المشاريع للاعتماد والتنزيل. يظهر سجل المسار كاملًا مع كل نسخة تصميم.'}
      </p>
      <KitFilters value={filter} onChange={setFilter} options={[
        { key: 'pending', label: 'بانتظار اعتمادي', count: counts.pending },
        { key: 'progress', label: 'قيد المراجعة والتعديل', count: counts.progress },
        { key: 'approved', label: 'المعتمدة', count: null },
        { key: 'all', label: 'الكل', count: null }
      ]} />
      <KitList kits={shown} kind={T.kind} showAuthor onOpen={(d) => setOpen(d.id)} empty={{ title: T.none }} />
      {open && <Review kind={T.kind} id={open} theme={theme} onClose={() => { setOpen(null); load(); }} onChanged={load} />}
    </div>
  );
};

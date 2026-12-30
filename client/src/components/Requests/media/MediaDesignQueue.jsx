import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import api from '../../../config/api';
import KitList, { KitFilters } from '../../TrainingKits/KitList';
import { useHostTheme, Modal } from '../../TrainingKits/KitParts';
import { errorText } from '../../TrainingKits/kitApi';
import MediaReview from './MediaReview';
import { MEDIA_KIND, MEDIA_ROUTES } from './mediaKind';
import '../../TrainingKits/TrainingKits.css';
import './Media.css';

const R = MEDIA_ROUTES.designer;
const MATCH = {
  intake: (x) => x.status === 'intake' || (x.status === 'design' && !x.forwardedAt),
  design: (x) => x.status === 'design' && !!x.forwardedAt,
  check: (x) => x.status === 'admin_check',
  review: (x) => ['brief_pm', 'brief_manager', 'pm_review', 'manager_review', 'returned_employee', 'employee_check'].includes(x.status),
  approved: (x) => x.status === 'approved',
  all: () => true
};
const EMPTY = {
  intake: ['لا توجد فرص تصميم جديدة', 'يصل الطلب هنا حين يرسله مسؤول القسم بعد الاعتماد النهائي لنموذج المالية (مرتبطًا به ومعبأً بتكلفته)، أو بعد اعتماد المدير المبدئي، مع بريد تذكير.'],
  design: ['لا توجد طلبات لدى المشرف العام على الإعلام', ''],
  check: ['لا توجد تصاميم بانتظار مراجعتك', 'يعود الطلب هنا فور رفع المشرف التصميم النهائي.'],
  approved: ['لا توجد تصاميم جاهزة للنشر', 'يعود الطلب هنا بعد الاعتماد النهائي من المدير، جاهزًا للنشر على وسائل التواصل الاجتماعي.']
};
const searchText = (x) => `${x.title || ''} ${x.author?.name || ''} ${MEDIA_KIND.fmtNo(x.number)}`.toLowerCase();
const deskUrl = (token) => `${window.location.origin}/media-desk/${token}`;

/** Emails for the reminders and the media supervisor's link. */
const FlowSettings = ({ onClose }) => {
  const [s, setS] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.get(R.settings).then(({ data }) => setS(data)).catch(err => { toast.error(errorText(err, 'تعذّر تحميل الإعدادات')); onClose(); });
  }, [onClose]);
  const save = async (rotate = false) => {
    if (rotate && !window.confirm('سيتوقف الرابط الحالي عن العمل ويُنشأ رابط جديد للمشرف. متابعة؟')) return;
    setBusy(true);
    try {
      const { data } = await api.put(R.settings, { ...s, siteUrl: window.location.origin, rotate });
      setS(data);
      toast.success(rotate ? 'أُنشئ رابط جديد للمشرف — أرسله له' : 'حُفظت الإعدادات');
      if (!rotate) onClose();
    } catch (err) {
      toast.error(errorText(err, 'تعذّر الحفظ'));
    } finally {
      setBusy(false);
    }
  };
  const copy = () => navigator.clipboard?.writeText(deskUrl(s.token)).then(() => toast.success('نُسخ الرابط'), () => toast.error('تعذّر النسخ'));
  const field = (k, label, hint, type = 'text') => (
    <div className="tk-field">
      <label className="tk-lbl" htmlFor={`mf-${k}`}>{label}</label>
      {hint && <p className="tk-hint">{hint}</p>}
      <input id={`mf-${k}`} className="tk-in" type={type} dir={type === 'email' ? 'ltr' : undefined} value={s[k] || ''} onChange={(e) => setS(v => ({ ...v, [k]: e.target.value }))} />
    </div>
  );
  return (
    <Modal onClose={() => !busy && onClose()} labelledBy="mf-title">
      <h3 id="mf-title">⚙ إعدادات مسار طلبات التصميم</h3>
      {!s ? <div className="tk-doc-loading">جارٍ التحميل…</div> : (
        <div style={{ display: 'grid', gap: 12 }}>
          {!s.mailEnabled && <div className="tk-note amber" style={{ margin: 0 }}><span className="tk-note-ico">!</span><div><b>إرسال البريد غير مفعّل على الخادم</b>تُحفظ العناوين، لكن لن تُرسل رسائل حتى يُضبط SendGrid.</div></div>}
          {field('adminEmail', 'بريد صفحة الإدارة', 'يصله تذكير «فرصة تصميم إعلان متاحة» عند وصول طلب، و«التصميم النهائي جاهز» عند رفعه. يمكن كتابة أكثر من بريد مفصولة بفاصلة.', 'email')}
          {field('supervisorName', 'اسم المشرف العام على الإعلام', 'يظهر في صفحته وفي مسار الطلب.')}
          {field('supervisorEmail', 'بريد المشرف العام على الإعلام', 'يصله كل طلب تحوّله له، مع رابط صفحته الخاصة.', 'email')}
          <div className="tk-field">
            <span className="tk-lbl">رابط المشرف الخاص</span>
            <p className="tk-hint">صفحة بلا تسجيل دخول يستلم عليها كل طلبات التصميم ويرفع منها التصميم النهائي. لا تشاركه مع غيره.</p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input className="tk-in" dir="ltr" readOnly value={deskUrl(s.token)} aria-label="رابط المشرف" style={{ flex: '1 1 280px' }} onFocus={(e) => e.target.select()} />
              <button type="button" className="tk-btn" onClick={copy}>📋 نسخ</button>
              <a className="tk-btn ghost" href={deskUrl(s.token)} target="_blank" rel="noopener noreferrer">↗ فتح</a>
              <button type="button" className="tk-btn warn" disabled={busy} onClick={() => save(true)}>↻ رابط جديد</button>
            </div>
          </div>
          <div className="tk-modal-actions">
            <button type="button" className="tk-btn ghost" onClick={onClose} disabled={busy}>إلغاء</button>
            <button type="button" className="tk-btn primary" onClick={() => save(false)} disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
          </div>
        </div>
      )}
    </Modal>
  );
};

// Admin dashboard tab «طلبات التصميم» — the admin page of the design line.
// A request arrives when the section head sends it (linked to an approved
// financial request, or after the manager's approval of the brief); the
// admin forwards it to the media supervisor (email + his link), then checks
// the final design he uploads: approve → the same section head confirms it
// → project manager → manager → back here, ready for social media; or back
// to him. Old requests can be deleted here (soft delete).
const MediaDesignQueue = () => {
  const theme = useHostTheme();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('intake');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [unset, setUnset] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(R.list);
      setItems(Array.isArray(data) ? data : []);
    } catch (err) {
      toast.error(errorText(err, 'تعذّر تحميل طلبات التصميم'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  const checkSettings = useCallback(() => {
    api.get(R.settings).then(({ data }) => setUnset(!data.adminEmail || !data.supervisorEmail)).catch(() => {});
  }, []);
  useEffect(() => { checkSettings(); }, [checkSettings]);
  const closeSettings = useCallback(() => { setSettingsOpen(false); checkSettings(); }, [checkSettings]);

  const remove = async (x) => {
    if (!window.confirm(`حذف طلب التصميم ${MEDIA_KIND.fmtNo(x.number)} «${x.title || 'بلا عنوان'}»؟ يختفي من كل الصفحات (الموظف، الإعلام، إدارة المشاريع، المدير).`)) return;
    try {
      await api.delete(R.kit(x.id));
      toast.success('حُذف طلب التصميم');
      load();
    } catch (err) {
      toast.error(errorText(err, 'تعذّر حذف الطلب'));
    }
  };

  const counts = useMemo(() => Object.fromEntries(Object.keys(MATCH).map(k => [k, items.filter(MATCH[k]).length])), [items]);
  const q = search.trim().toLowerCase();
  const shown = items.filter(x => MATCH[filter](x) && (!q || searchText(x).includes(q)));

  return (
    <div className="tk" data-theme={theme} dir="rtl">
      <div className="tk-tab-head">
        <div>
          <h3>📣 طلبات التصميم</h3>
          <p>يرسل مسؤول القسم طلب التصميم بعد الاعتماد النهائي لنموذج المالية (مرتبطًا به ومعبأً بتكلفة البرنامج). اطّلع عليه ثم حوّله إلى المشرف العام على الإعلام؛ يرفع التصميم من صفحته أو رابطه الخاص فيعود إليك للمراجعة، ثم تُرسله لمسؤول القسم للتأكد من صلاحيته، فيُرسله لمسؤول إدارة المشاريع ثم المدير. بعد الاعتماد النهائي يعود هنا في «جاهزة للنشر».</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input className="tk-in" style={{ maxWidth: 260 }} placeholder="بحث بالنشاط أو الموظف أو الرقم…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="بحث" />
          <button type="button" className="tk-btn" onClick={() => setSettingsOpen(true)}>⚙ الإعدادات</button>
        </div>
      </div>
      {unset && (
        <div className="tk-note amber" style={{ marginBottom: 12 }}>
          <span className="tk-note-ico">✉</span>
          <div><b>أكمل إعدادات البريد</b>أضف بريد صفحة الإدارة وبريد المشرف العام على الإعلام لتصل التذكيرات والطلبات. <button type="button" className="tk-more" onClick={() => setSettingsOpen(true)}>فتح الإعدادات</button></div>
        </div>
      )}
      <KitFilters value={filter} onChange={setFilter} options={[
        { key: 'intake', label: 'فرص تصميم جديدة', count: counts.intake },
        { key: 'design', label: 'لدى المشرف العام على الإعلام', count: counts.design },
        { key: 'check', label: 'تصاميم بانتظار مراجعتي', count: counts.check },
        { key: 'review', label: 'لدى منفذ الطلب أو الاعتماد', count: counts.review },
        { key: 'approved', label: '✓ جاهزة للنشر', count: counts.approved },
        { key: 'all', label: 'الكل', count: counts.all }
      ]} />
      {loading ? <div className="tk-doc-loading">جارٍ التحميل…</div> : (
        <>
        {filter === 'approved' && shown.length > 0 && (
          <div className="tk-note mint" style={{ marginBottom: 12 }}>
            <span className="tk-note-ico">📣</span>
            <div><b>معتمدة نهائيًا من المدير — جاهزة للنشر على وسائل التواصل الاجتماعي</b>افتح الطلب لتنزيل التصميم النهائي المعتمد.</div>
          </div>
        )}
        <KitList kits={shown} kind={MEDIA_KIND} showAuthor onOpen={(x) => setOpen(x.id)}
          cardAction={(x) => <button type="button" className="tk-btn sm ghost icon tk-card-del" onClick={() => remove(x)} aria-label={`حذف «${x.title || 'بلا عنوان'}»`} title="حذف طلب التصميم">🗑</button>}
          empty={{
          title: (EMPTY[filter] || ['لا توجد طلبات هنا'])[0],
          text: (EMPTY[filter] || [])[1] || ''
        }} />
        </>
      )}
      {open && <MediaReview api={api} role="designer" requestId={open} theme={theme} onClose={() => { setOpen(null); load(); }} onChanged={load} />}
      {settingsOpen && <div className="tk" data-theme={theme} dir="rtl"><FlowSettings onClose={closeSettings} /></div>}
    </div>
  );
};

export default MediaDesignQueue;

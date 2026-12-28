import React, { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { toast } from 'react-toastify';

const sections = [
  { value: 'Electronics and Programming', labelEn: 'Electronics & Programming', labelAr: 'الإلكترونيات والبرمجة',
    icon: <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="4" width="16" height="16" rx="2" ry="2"/><rect x="9" y="9" width="6" height="6"/><line x1="9" y1="1" x2="9" y2="4"/><line x1="15" y1="1" x2="15" y2="4"/><line x1="9" y1="20" x2="9" y2="23"/><line x1="15" y1="20" x2="15" y2="23"/><line x1="20" y1="9" x2="23" y2="9"/><line x1="20" y1="14" x2="23" y2="14"/><line x1="1" y1="9" x2="4" y2="9"/><line x1="1" y1="14" x2="4" y2="14"/></svg> },
  { value: 'CNC Laser', labelEn: 'CNC Laser', labelAr: 'الليزر CNC',
    icon: <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="3"/><line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="4.93" y1="4.93" x2="7.76" y2="7.76"/><line x1="16.24" y1="16.24" x2="19.07" y2="19.07"/><line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/><line x1="4.93" y1="19.07" x2="7.76" y2="16.24"/><line x1="16.24" y1="7.76" x2="19.07" y2="4.93"/></svg> },
  { value: 'CNC Wood', labelEn: 'CNC Wood', labelAr: 'الخشب CNC',
    icon: <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 22c4-4 8-7 8-12a8 8 0 1 0-16 0c0 5 4 8 8 12z"/><circle cx="12" cy="10" r="3"/></svg> },
  { value: 'CNC Metal', labelEn: 'CNC Metal', labelAr: 'المعادن CNC',
    icon: <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg> },
  { value: '3D', labelEn: '3D Printing', labelAr: 'الطباعة ثلاثية الأبعاد',
    icon: <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg> },
  { value: 'Robotic and AI', labelEn: 'Robotics & AI', labelAr: 'الروبوتات والذكاء الاصطناعي',
    icon: <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><circle cx="12" cy="5" r="3"/><line x1="12" y1="8" x2="12" y2="11"/><line x1="8" y1="16" x2="8" y2="16"/><line x1="16" y1="16" x2="16" y2="16"/></svg> },
  { value: "Kid's Club", labelEn: "Kid's Club", labelAr: 'نادي الأطفال',
    icon: <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg> },
  { value: 'Vinyl Cutting', labelEn: 'Vinyl Cutting', labelAr: 'قص الفينيل',
    icon: <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/></svg> },
  { value: 'UV Printing and Sticker Making', labelEn: 'UV Printing & Stickers', labelAr: 'الطباعة بالأشعة فوق البنفسجية والملصقات',
    icon: <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="12" rx="2" ry="2"/><path d="M7 16v4h10v-4"/><line x1="7" y1="8" x2="17" y2="8"/><line x1="7" y1="12" x2="13" y2="12"/></svg> }
];

const MAX_PHOTOS = 6;
const blankItem = () => ({ name: '', quantity: 1, notes: '' });

// Phone camera photos are several MB: shrink to 1600px JPEG before sending.
const shrink = (file) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    const k = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k));
    c.height = Math.max(1, Math.round(img.height * k));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    resolve(c.toDataURL('image/jpeg', 0.82));
  };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
  img.src = url;
});

const Nav = ({ isRTL, onBack, onNext, canProceed }) => (
  <div className="form-navigation">
    <button className="btn btn-secondary" onClick={onBack}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ transform: isRTL ? 'rotate(180deg)' : 'none' }} aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
      {isRTL ? 'السابق' : 'Previous'}
    </button>
    <button className="btn btn-primary" onClick={onNext} disabled={!canProceed}>
      {isRTL ? 'التالي' : 'Next'}
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ transform: isRTL ? 'rotate(180deg)' : 'none' }} aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
    </button>
  </div>
);

// Step «القطع»: every part needed (name, count, notes), the purpose, and
// photos if there are any.
const BorrowingDetails = ({ formData, onChange, onNext, onBack }) => {
  const { i18n } = useTranslation();
  const isRTL = i18n.language === 'ar';
  const fileInputRef = useRef(null);
  const items = formData.items && formData.items.length ? formData.items : [blankItem()];
  const photos = formData.photos || [];
  const setItem = (i, patch) => onChange({ items: items.map((x, k) => (k === i ? { ...x, ...patch } : x)) });

  const handlePhotos = async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    const room = MAX_PHOTOS - photos.length;
    if (files.length > room) toast.info(isRTL ? `الحد الأقصى ${MAX_PHOTOS} صور` : `Up to ${MAX_PHOTOS} photos`);
    const out = [];
    for (const file of files.slice(0, Math.max(0, room))) {
      if (!file.type.startsWith('image/')) { toast.error(isRTL ? 'يرجى اختيار صورة صالحة' : 'Please select a valid image'); continue; }
      try {
        // eslint-disable-next-line no-await-in-loop
        out.push(await shrink(file));
      } catch {
        toast.error(isRTL ? 'تعذّرت قراءة الصورة، التقطها بصيغة JPG' : 'Could not read the photo — use JPG');
      }
    }
    if (out.length) onChange({ photos: [...photos, ...out] });
  };

  const named = items.filter(i => i.name.trim());
  const canProceed = named.length > 0 && (formData.purpose || '').trim().length >= 5;

  return (
    <div>
      <h2 className="step-title">{isRTL ? 'ما الذي تحتاج استعارته؟' : 'What do you need to borrow?'}</h2>
      <p className="step-description">
        {isRTL ? 'اكتب كل قطعة تحتاجها وعددها، ثم الغرض من الاستعارة. يمكنك إرفاق صور للقطع إن وجدت.' : 'List every part you need with its quantity, then the purpose. Photos are optional.'}
      </p>

      <div className="bfx-items" role="list">
        {items.map((it, i) => (
          <div className="bfx-item" role="listitem" key={i}>
            <span className="bfx-item-n">{i + 1}</span>
            <input className="form-input bfx-item-name" value={it.name} maxLength={200}
              placeholder={isRTL ? 'اسم القطعة (مثال: Arduino Uno، حساس حرارة، مفك براغي)' : 'Part name'}
              aria-label={isRTL ? `اسم القطعة ${i + 1}` : `Part ${i + 1} name`}
              onChange={(e) => setItem(i, { name: e.target.value })} />
            <input className="form-input bfx-item-q" type="number" min="1" max="999" value={it.quantity}
              aria-label={isRTL ? 'العدد' : 'Quantity'}
              onChange={(e) => setItem(i, { quantity: Math.max(1, Math.min(999, parseInt(e.target.value, 10) || 1)) })} />
            <input className="form-input bfx-item-notes" value={it.notes} maxLength={500}
              placeholder={isRTL ? 'مواصفات أو ملاحظات (اختياري)' : 'Specs / notes (optional)'}
              aria-label={isRTL ? 'ملاحظات' : 'Notes'}
              onChange={(e) => setItem(i, { notes: e.target.value })} />
            {items.length > 1 && (
              <button type="button" className="bfx-item-x" aria-label={isRTL ? 'حذف القطعة' : 'Remove'} onClick={() => onChange({ items: items.filter((_, k) => k !== i) })}>×</button>
            )}
          </div>
        ))}
        {items.length < 30 && (
          <button type="button" className="btn btn-secondary bfx-item-add" onClick={() => onChange({ items: [...items, blankItem()] })}>
            ＋ {isRTL ? 'إضافة قطعة أخرى' : 'Add another part'}
          </button>
        )}
      </div>

      <div className="form-grid bfx-details">
        <div className="form-group">
          <label className="form-label">{isRTL ? 'الغرض من الاستعارة' : 'Purpose of Borrowing'} <span className="required">*</span></label>
          <textarea className="form-textarea" rows="3" maxLength={3000}
            placeholder={isRTL ? 'اشرح المشروع أو العمل الذي تحتاج القطع له' : 'Explain what you need the parts for'}
            value={formData.purpose} onChange={(e) => onChange({ purpose: e.target.value })} />
        </div>
        <div className="form-group">
          <label className="form-label">{isRTL ? 'تفاصيل إضافية (اختياري)' : 'More details (optional)'}</label>
          <textarea className="form-textarea" rows="3" maxLength={3000}
            placeholder={isRTL ? 'أي تفاصيل تساعد مسؤول القسم في تجهيز طلبك' : 'Anything that helps prepare your request'}
            value={formData.componentDescription} onChange={(e) => onChange({ componentDescription: e.target.value })} />
        </div>
      </div>

      <div className="form-group bfx-photo-group">
        <label className="form-label">{isRTL ? 'صور القطع (اختياري)' : 'Photos of the parts (optional)'}</label>
        <div className="bfx-photos">
          {photos.map((p, i) => (
            <span className="bfx-photo" key={i}>
              <img src={p} alt="" />
              <button type="button" aria-label={isRTL ? 'حذف الصورة' : 'Remove photo'} onClick={() => onChange({ photos: photos.filter((_, k) => k !== i) })}>×</button>
            </span>
          ))}
          {photos.length < MAX_PHOTOS && (
            <div className="bfx-drop" role="button" tabIndex={0}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInputRef.current?.click(); } }}>
              <span className="bfx-drop-ico" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2" /><circle cx="8.5" cy="8.5" r="1.5" /><polyline points="21 15 16 10 5 21" /></svg>
              </span>
              <span className="bfx-drop-text">
                <b>{isRTL ? 'أضف صورًا للقطع' : 'Add photos'}</b>
                <small>{isRTL ? `حتى ${MAX_PHOTOS} صور — تظهر في الصفحة الثانية من نموذج الاستعارة` : `Up to ${MAX_PHOTOS} photos`}</small>
              </span>
              <input ref={fileInputRef} type="file" accept="image/*" multiple onChange={handlePhotos} style={{ display: 'none' }} />
            </div>
          )}
        </div>
      </div>

      <Nav isRTL={isRTL} onBack={onBack} onNext={onNext} canProceed={canProceed} />
    </div>
  );
};

// Step «القسم»: where the parts are expected to be. Its employee reviews
// the request and forwards it to the right section if the parts are not
// theirs.
export const SectionStep = ({ formData, onChange, onNext, onBack }) => {
  const { i18n } = useTranslation();
  const isRTL = i18n.language === 'ar';
  return (
    <div>
      <h2 className="step-title">{isRTL ? 'اختر القسم' : 'Pick the section'}</h2>
      <p className="step-description">
        {isRTL ? 'اختر قسم فاب لاب الذي تتوقع وجود القطع فيه. يراجع مسؤول القسم طلبك، وإن لم تكن القطع لديه يحوّله للقسم المناسب، ثم يعتمده المدير.' : 'Pick the FabLab section you expect the parts in. Its lead reviews your request (and forwards it if needed), then the manager approves it.'}
      </p>
      <div className="selection-grid bfx-sections">
        {sections.map((section, index) => (
          <motion.div
            key={section.value}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.04 }}
            className={`selection-card ${formData.section === section.value ? 'selected' : ''}`}
            role="radio"
            aria-checked={formData.section === section.value}
            tabIndex={0}
            onClick={() => onChange({ section: section.value })}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onChange({ section: section.value }); } }}
          >
            <div className="selection-card-icon">{section.icon}</div>
            <div className="selection-card-title">{isRTL ? section.labelAr : section.labelEn}</div>
          </motion.div>
        ))}
      </div>
      <Nav isRTL={isRTL} onBack={onBack} onNext={onNext} canProceed={!!formData.section} />
    </div>
  );
};

export default BorrowingDetails;

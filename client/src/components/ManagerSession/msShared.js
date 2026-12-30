// Shared bits of «جلسات مع المدير»: the public booking page (private link),
// the beneficiary's page, and the desk of the admin page / the manager.
export { errMsg, dayLong, dayMid, weekdayShort, dayNum, monthShort, timeAr, shortAt, durText, firstName } from '../Consultation/consultShared';

export const TOPICS = [
  { key: 'partnership', label: 'شراكة أو تعاون', hint: 'بين جهتك وفاب لاب الأحساء', icon: '🤝' },
  { key: 'project', label: 'دعم مشروع أو فكرة', hint: 'مشروع قائم أو فكرة تحتاج دعمًا أو توجيهًا', icon: '🚀' },
  { key: 'proposal', label: 'مقترح أو مبادرة', hint: 'برنامج أو فعالية أو مبادرة تقترحها', icon: '💡' },
  { key: 'inquiry', label: 'استفسار أو ملاحظة', hint: 'موضوع يحتاج نقاشًا مع المدير', icon: '💬' },
  { key: 'other', label: 'موضوع آخر', hint: 'اذكره في تفاصيل الطلب', icon: '📌' }
];
export const TOPIC_AR = Object.fromEntries(TOPICS.map(t => [t.key, t.label]));
export const STATUS = {
  pending: { label: 'بانتظار مراجعة الإدارة', tone: 'amber' },
  admin_approved: { label: 'بانتظار اعتماد المدير', tone: 'cyan' },
  approved: { label: 'معتمدة', tone: 'mint' },
  rejected: { label: 'مرفوضة', tone: 'red' },
  cancelled: { label: 'ملغاة', tone: 'muted' }
};

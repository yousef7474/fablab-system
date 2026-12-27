/**
 * The external read-only API's datasets — built from the Sequelize models, so
 * a table added to the platform appears in the API (and its docs) by itself.
 *
 * Never exposed: the settings and push-subscription tables, the API's own
 * tables, BLOB columns (file contents), passwords, tokens and secrets — also
 * inside JSON values — and files stored inline as base64 (replaced by
 * FILE_OMITTED). The internal communications group (chats, staff and
 * executive messages, the manager's todos, staff evaluations) only for a
 * client with includePrivate.
 */
const { sequelize } = require('../config/database');

const FILE_OMITTED = '[file omitted]';
const HIDDEN = new Set(['settings', 'push_subscriptions', 'api_clients', 'api_access_logs', 'SequelizeMeta']);
const PRIVATE = new Set([
  'chat_conversations', 'chat_members', 'chat_messages', 'chat_files',
  'staff_messages', 'staff_message_files', 'executive_messages', 'executive_message_files',
  'manager_todos', 'manager_todo_history', 'employee_evaluations'
]);
// Column / JSON key names that are never returned.
const SECRET = /(password|passwd|passcode|secret|apikey|api_key|keyhash|privatekey|p256dh|resetcode|verificationcode|token$|tokens$|^otp(code|hash)?$|^salt$|^auth$|^endpoint$)/i;
const NATIONAL_ID = /nationalid$/i;
const BASE64 = /^[A-Za-z0-9+/=\r\n]+$/;

const LABELS = {
  users: 'المستفيدون (حسابات)', registrations: 'تسجيلات المستفيدين في الأقسام', admins: 'حسابات الإدارة', employees: 'الموظفون',
  tasks: 'المهام', notifications: 'الإشعارات', ratings: 'تقييمات المستفيدين', volunteers: 'المتطوعون',
  volunteer_opportunities: 'فرص التطوع', volunteer_ratings: 'تقييمات المتطوعين', workers: 'العاملون بأجر', worker_opportunities: 'فرص العمل',
  worker_ratings: 'تقييمات العاملين', volunteer_receipts: 'مخالصات المتطوعين', worker_receipts: 'مخالصات العاملين', summer_programs: 'الفاب لاب الصيفي — التسجيلات',
  summer_teachers: 'الفاب لاب الصيفي — المدربون', summer_teacher_ratings: 'الفاب لاب الصيفي — تقييم المدربين', summer_students: 'الفاب لاب الصيفي — الطلاب', interns: 'المتدربون (التدريب التعاوني)',
  intern_trainings: 'برامج المتدربين', intern_ratings: 'تقييمات المتدربين', intern_attendance: 'حضور المتدربين', manager_todos: 'مهام المدير الخاصة',
  manager_todo_history: 'سجل مهام المدير', workspaces: 'مساحات العمل — الحجوزات', workspace_ratings: 'تقييمات مساحات العمل', section_availabilities: 'إتاحة الأقسام',
  elite_users: 'النخبة — الأعضاء', elite_ratings: 'النخبة — التقييمات', elite_credits: 'النخبة — النقاط', elite_tasks: 'النخبة — المهام',
  elite_works: 'النخبة — الأعمال', elite_schedules: 'النخبة — الجداول', elite_courses: 'النخبة — الدورات', elite_course_lessons: 'النخبة — دروس الدورات',
  elite_course_enrollments: 'النخبة — التسجيل في الدورات', elite_lesson_progress: 'النخبة — تقدم الدروس', elite_course_quizzes: 'النخبة — الاختبارات', elite_quiz_questions: 'النخبة — أسئلة الاختبارات',
  elite_quiz_attempts: 'النخبة — محاولات الاختبارات', working_hours_overrides: 'تعديلات ساعات العمل', borrowings: 'استعارة القطع', educations: 'التدريب المدرسي — الطلبات',
  education_ratings: 'التدريب المدرسي — التقييمات', education_students: 'التدريب المدرسي — الطلاب', education_attendance: 'التدريب المدرسي — الحضور', employee_evaluations: 'تقييمات الموظفين',
  employee_activities: 'نشاط الموظفين', workshops: 'الورش', workshop_students: 'المسجلون في الورش', workshop_coupons: 'كوبونات الورش',
  registration_closures: 'إغلاق التسجيل', mawhba_students: 'موهبة — الطلاب', mawhba_course_colors: 'موهبة — ألوان الدورات', mawhba_attendance: 'موهبة — الحضور',
  mawhba_seasons: 'موهبة — المواسم', volunteer_attendance: 'حضور المتطوعين', fablab_staff: 'منسوبو فاب لاب', fablab_staff_attendance: 'حضور منسوبي فاب لاب',
  overtime_requests: 'طلبات العمل الإضافي', trainer_assistants: 'مساعدو المدربين', trainer_assignments: 'تكليفات مساعدي المدربين', trainer_assistant_attendance: 'حضور مساعدي المدربين',
  customers: 'العملاء', contracts: 'العقود', summer_student_attendance: 'الفاب لاب الصيفي — الحضور', fablab_visits: 'زيارات فاب لاب',
  fablab_visit_slots: 'مواعيد الزيارات', workshop_teachers: 'مدربو الورش (طلبات)', site_media: 'الموقع — الوسائط', site_workshop_archive: 'الموقع — أرشيف الورش',
  site_stories: 'الموقع — القصص', talent_applications: 'طلبات المواهب', internship_opportunities: 'فرص التدريب', internship_applications: 'طلبات التدريب',
  site_contact_messages: 'الموقع — رسائل التواصل', payment_pages: 'صفحات الدفع', payment_submissions: 'عمليات الدفع', payment_coupons: 'كوبونات صفحات الدفع',
  fab_forms: 'النماذج', fab_form_responses: 'ردود النماذج', fab_form_checkins: 'تسجيل الحضور في النماذج', certificate_templates: 'قوالب الشهادات',
  certificate_batches: 'دفعات الشهادات', workspace_requests: 'طلبات مساحات العمل', workspace_day_logs: 'مساحات العمل — السجل اليومي', workspace_attendance: 'مساحات العمل — الحضور',
  beneficiary_attendance: 'حضور المستفيدين', training_kits: 'الحقائب التدريبية', training_kit_versions: 'الحقائب التدريبية — النسخ', training_kit_files: 'الحقائب التدريبية — الملفات',
  execution_plans: 'الخطط التنفيذية', execution_plan_versions: 'الخطط التنفيذية — النسخ', execution_plan_files: 'الخطط التنفيذية — الملفات', plan_sessions: 'جلسات الخطط',
  plan_disruptions: 'تعثرات الخطط', monthly_reports: 'التقارير الشهرية', monthly_report_files: 'التقارير الشهرية — الملفات', workshop_requests: 'طلبات الورش',
  workshop_request_versions: 'طلبات الورش — النسخ', workshop_request_files: 'طلبات الورش — الملفات', financial_requests: 'الطلبات المالية', financial_request_versions: 'الطلبات المالية — النسخ',
  financial_request_files: 'الطلبات المالية — الملفات', product_requests: 'طلبات المنتجات', product_request_versions: 'طلبات المنتجات — النسخ', product_request_files: 'طلبات المنتجات — الملفات',
  meeting_requests: 'طلبات الاجتماعات', meeting_request_versions: 'طلبات الاجتماعات — النسخ', meeting_request_files: 'طلبات الاجتماعات — الملفات', online_meetings: 'الاجتماعات عن بُعد',
  online_meeting_guests: 'ضيوف الاجتماعات', consultations: 'الاستشارات', custody_records: 'العهد', custody_files: 'العهد — الملفات',
  staff_messages: 'مراسلة الموظفين', staff_message_files: 'مراسلة الموظفين — الملفات', chat_conversations: 'المحادثات', chat_members: 'أعضاء المحادثات',
  chat_messages: 'رسائل المحادثات', chat_files: 'ملفات المحادثات', media_requests: 'طلبات الإعلام', media_request_events: 'طلبات الإعلام — الأحداث',
  media_request_files: 'طلبات الإعلام — الملفات', calendar_events: 'التقويم السنوي', store_items: 'المتجر — المنتجات', store_orders: 'المتجر — الطلبات',
  discount_coupons: 'كوبونات الخصم', store_customers: 'المتجر — العملاء', summer_seasons: 'الفاب لاب الصيفي — المواسم', print3d_requests: 'طلبات الطباعة ثلاثية الأبعاد',
  print3d_coupons: 'كوبونات الطباعة', institution_projects: 'مشاريع المؤسسات', volunteer_opportunity_requests: 'طلبات فرص التطوع', approval_archive: 'أرشيف الاعتمادات',
  project_support_requests: 'طلبات دعم المشاريع', project_followup_entries: 'متابعة المشاريع — الخطوات', project_followup_files: 'متابعة المشاريع — الملفات', project_finance_requests: 'دعم المشاريع — الطلبات المالية',
  project_invoices: 'دعم المشاريع — الفواتير', platform_years: 'أعوام المنصة', project_support_quotas: 'حصص دعم المشاريع', service_assignments: 'تكليفات الخدمات',
  service_assignment_files: 'تكليفات الخدمات — الملفات', service_events: 'سجل الخدمات (طباعة ومتجر)', executive_messages: 'رسائل المدير الأعلى', executive_message_files: 'رسائل المدير الأعلى — الملفات'
};

const typeOf = (attr) => {
  const t = attr.type || {};
  const key = t.key || (t.constructor && t.constructor.key) || 'STRING';
  switch (key) {
    case 'INTEGER': case 'SMALLINT': case 'TINYINT': case 'MEDIUMINT': return { type: 'integer' };
    case 'BIGINT': return { type: 'string', format: 'int64', note: 'bigint as string' };
    case 'FLOAT': case 'DOUBLE': case 'REAL': return { type: 'number' };
    case 'DECIMAL': return { type: 'string', format: 'decimal' };
    case 'BOOLEAN': return { type: 'boolean' };
    case 'DATE': return { type: 'string', format: 'date-time' };
    case 'DATEONLY': return { type: 'string', format: 'date' };
    case 'TIME': return { type: 'string', format: 'time' };
    case 'UUID': case 'UUIDV4': return { type: 'string', format: 'uuid' };
    case 'JSON': case 'JSONB': return { type: 'json' };
    case 'ARRAY': return { type: 'array' };
    case 'ENUM': return { type: 'string', enum: t.values || attr.values };
    case 'TEXT': return { type: 'string', text: true };
    default: return { type: 'string' };
  }
};

let cache = null;
const build = () => {
  const out = new Map();
  for (const M of Object.values(sequelize.models)) {
    const table = M.getTableName();
    const name = typeof table === 'string' ? table : table.tableName;
    if (!name || HIDDEN.has(name)) continue;
    const fields = [];
    for (const [attrName, attr] of Object.entries(M.rawAttributes)) {
      const key = (attr.type && (attr.type.key || attr.type.constructor?.key)) || '';
      if (key === 'BLOB' || key === 'VIRTUAL' || SECRET.test(attrName)) continue;
      fields.push({ name: attrName, column: attr.field || attrName, ...typeOf(attr), nullable: attr.allowNull !== false, primaryKey: !!attr.primaryKey });
    }
    const has = (f) => fields.some(x => x.name === f);
    const upd = M.options.timestamps !== false && M.options.updatedAt !== false ? (typeof M.options.updatedAt === 'string' ? M.options.updatedAt : 'updatedAt') : null;
    const crt = M.options.timestamps !== false && M.options.createdAt !== false ? (typeof M.options.createdAt === 'string' ? M.options.createdAt : 'createdAt') : null;
    out.set(name, {
      name,
      model: M,
      label: LABELS[name] || M.name,
      modelName: M.name,
      private: PRIVATE.has(name),
      primaryKey: M.primaryKeyAttributes,
      updatedAt: upd && has(upd) ? upd : null,
      createdAt: crt && has(crt) ? crt : null,
      fields
    });
  }
  return new Map([...out.entries()].sort((a, b) => a[0].localeCompare(b[0])));
};
const datasets = () => { if (!cache) cache = build(); return cache; };

// Datasets a client may read.
const allowedFor = (client) => {
  const all = [...datasets().values()];
  const scope = client.datasets;
  return all.filter(d => (d.private ? !!client.includePrivate : true) && (scope === '*' || !Array.isArray(scope) || scope.includes(d.name)));
};

const maskId = (v) => {
  const s = String(v ?? '');
  if (s.length <= 4) return s ? '****' : s;
  return '*'.repeat(s.length - 4) + s.slice(-4);
};
// Deep-clean a value: drop secret keys, replace inline files, mask IDs.
const clean = (v, opts, depth = 0) => {
  if (v == null) return v;
  if (Buffer.isBuffer(v)) return FILE_OMITTED;
  if (typeof v === 'string') {
    if (v.startsWith('data:') && v.length > 64) return FILE_OMITTED;
    if (v.length > 2048 && BASE64.test(v.slice(0, 4096))) return FILE_OMITTED;
    return v;
  }
  if (v instanceof Date || typeof v !== 'object') return v;
  if (depth > 10) return null;
  if (Array.isArray(v)) return v.map(x => clean(x, opts, depth + 1));
  const o = {};
  for (const [k, x] of Object.entries(v)) {
    if (SECRET.test(k)) continue;
    o[k] = opts.maskIds && NATIONAL_ID.test(k) && x != null && typeof x !== 'object' ? maskId(x) : clean(x, opts, depth + 1);
  }
  return o;
};

// SELECT list: text columns that hold an inline file come back as the marker
// straight from the database (no megabytes of base64 over the wire).
const attributesOf = (d, only) => {
  const list = only ? d.fields.filter(f => only.includes(f.name) || f.primaryKey) : d.fields;
  return list.map(f => (f.text
    ? [sequelize.literal(`CASE WHEN left("${f.column}", 5) = 'data:' THEN '${FILE_OMITTED}' ELSE "${f.column}" END`), f.name]
    : f.name));
};

module.exports = { datasets, allowedFor, clean, attributesOf, maskId, FILE_OMITTED, PRIVATE, HIDDEN, SECRET, LABELS };

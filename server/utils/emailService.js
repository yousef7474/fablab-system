const sgMail = require('@sendgrid/mail');
const path = require('path');
const { Employee } = require('../models');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

sgMail.setApiKey(process.env.SENDGRID_API_KEY);

// Translation maps for sections
const sectionTranslations = {
  'Electronics and Programming': 'الإلكترونيات والبرمجة',
  'CNC Laser': 'الليزر CNC',
  'CNC Wood': 'الخشب CNC',
  'CNC Metal': 'المعادن CNC',
  '3D': 'الطباعة ثلاثية الأبعاد',
  'Robotic and AI': 'الروبوتات والذكاء الاصطناعي',
  "Kid's Club": 'نادي الأطفال',
  'Vinyl Cutting': 'قطع الفينيل',
  'UV Printing and Sticker Making': 'طباعة UV والملصقات'
};

// Translation maps for services
const serviceTranslations = {
  'In-person consultation': 'استشارة حضورية',
  'Online consultation': 'استشارة عن بعد',
  'Machine/Device reservation': 'حجز جهاز / آلة',
  'Personal workspace': 'مساحة عمل شخصية',
  'Support in project implementation': 'دعم في تنفيذ المشروع',
  'FABLAB Visit': 'زيارة فاب لاب',
  'Volunteering': 'تطوع',
  'Other': 'أخرى',
  'PCB Design': 'تصميم الدوائر المطبوعة',
  'PCB Fabrication': 'تصنيع الدوائر المطبوعة',
  'Arduino Programming': 'برمجة الأردوينو',
  'Raspberry Pi': 'راسبيري باي',
  'IoT Projects': 'مشاريع إنترنت الأشياء',
  'Laser Cutting': 'القطع بالليزر',
  'Laser Engraving': 'النقش بالليزر',
  'Wood Cutting': 'قطع الخشب',
  'Wood Carving': 'نحت الخشب',
  'CNC Milling': 'التفريز CNC',
  '3D Printing': 'الطباعة ثلاثية الأبعاد',
  '3D Modeling': 'النمذجة ثلاثية الأبعاد',
  '3D Scanning': 'المسح ثلاثي الأبعاد',
  'Robot Design': 'تصميم الروبوت',
  'Robot Programming': 'برمجة الروبوت',
  'AI Projects': 'مشاريع الذكاء الاصطناعي',
  'Machine Learning': 'تعلم الآلة',
  'Vinyl Cutting': 'قطع الفينيل',
  'Sticker Making': 'صناعة الملصقات',
  'Heat Transfer': 'النقل الحراري',
  'Kids Workshop': 'ورشة الأطفال',
  'Educational Activities': 'الأنشطة التعليمية',
  'STEM Activities': 'أنشطة STEM',
  'Consultation': 'استشارة',
  'Training': 'تدريب',
  'Project Development': 'تطوير المشاريع',
  'Prototyping': 'النماذج الأولية'
};

// Helper to translate section to Arabic
const translateSection = (section) => {
  return sectionTranslations[section] || section;
};

// Helper to translate services array to Arabic
const translateServicesAr = (services) => {
  if (!services) return 'غير محدد';
  if (typeof services === 'string') {
    return serviceTranslations[services] || services;
  }
  if (Array.isArray(services)) {
    return services.map(s => serviceTranslations[s] || s).join('، ');
  }
  return 'غير محدد';
};

// Helper to format services for English
const translateServicesEn = (services) => {
  if (!services) return 'N/A';
  if (typeof services === 'string') return services;
  if (Array.isArray(services)) return services.join(', ');
  return 'N/A';
};

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Selected services for an email line, with the "Other" text the
// person typed. Escaped — safe to drop into the HTML.
const servicesLine = (services, otherDetails, lang = 'ar') => {
  const list = Array.isArray(services) ? services : (services ? [services] : []);
  if (!list.length) return '';
  return list.map(s => {
    const label = escapeHtml(lang === 'ar' ? (serviceTranslations[s] || s) : s);
    return s === 'Other' && otherDetails ? `${label} (${escapeHtml(otherDetails)})` : label;
  }).join(lang === 'ar' ? '، ' : ', ');
};

const applicationTypeLabels = {
  Beneficiary: ['مستفيد', 'Beneficiary'],
  Visitor: ['زائر', 'Visitor'],
  Volunteer: ['متطوع', 'Volunteer'],
  Talented: ['موهوب', 'Talented'],
  Entity: ['كيان', 'Entity'],
  'FABLAB Visit': ['زيارة فاب لاب', 'FABLAB Visit']
};

const entityNamesAr = {
  'FABLAB AL-Ahsa': 'فاب لاب الأحساء',
  'Noura Al-Mousa House for Culture and Arts': 'دار نورة الموسى للثقافة والفنون',
  'Al-Ahsa Academy for Crafts': 'أكاديمية الأحساء للحرف',
  'Creativity and Innovation Training Center': 'مركز الإبداع والابتكار للتدريب',
  'Abdulmonem Al-Rashed Foundation': 'مؤسسة عبدالمنعم الراشد'
};

// Where the visitor is coming from (الجهة القادمة): the entity for an
// Entity registration, the visiting party for a FabLab visit, otherwise
// the organisation the person entered (school / university / company).
const comingFromLine = ({ applicationType, entityName, visitingEntity, currentJob }, lang = 'ar') => {
  if (applicationType === 'Entity' && entityName) return escapeHtml(lang === 'ar' ? (entityNamesAr[entityName] || entityName) : entityName);
  if (applicationType === 'FABLAB Visit' && visitingEntity) return escapeHtml(visitingEntity);
  return escapeHtml(currentJob || visitingEntity || '');
};

// Get employee email by section from database ONLY (no fallback to env variables)
const getEmployeeEmailBySection = async (section) => {
  try {
    console.log(`🔍 Looking for employee in section: "${section}"`);

    // Get all employees for debugging
    const allEmployees = await Employee.findAll({
      attributes: ['name', 'email', 'section', 'isActive']
    });
    console.log(`📋 All employees in database:`, JSON.stringify(allEmployees.map(e => ({
      name: e.name,
      email: e.email,
      section: e.section,
      isActive: e.isActive
    })), null, 2));

    // Find employee for this section
    const employee = await Employee.findOne({
      where: {
        section: section,
        isActive: true
      }
    });

    if (employee && employee.email) {
      console.log(`✅ Found employee: ${employee.name} (${employee.email}) for section: ${section}`);
      return { email: employee.email, name: employee.name };
    }

    console.log(`⚠️ No active employee found in database for section: "${section}"`);
    console.log(`   Make sure an employee is added in Admin Dashboard -> Schedule tab`);
    return null;
  } catch (error) {
    console.error('❌ Error fetching employee email:', error);
    return null;
  }
};

// Send registration confirmation to user
const sendRegistrationConfirmation = async (userEmail, userName, registrationId, { requiredServices, otherServiceDetails } = {}) => {
  const servicesAr = servicesLine(requiredServices, otherServiceDetails, 'ar');
  const servicesEn = servicesLine(requiredServices, otherServiceDetails, 'en');
  const msg = {
    to: userEmail,
    from: {
      email: process.env.SENDGRID_FROM_EMAIL,
      name: process.env.SENDGRID_FROM_NAME
    },
    subject: 'تم استلام طلب التسجيل - Registration Received',
    html: `
      <div dir="rtl" style="font-family: Arial, sans-serif; padding: 20px; direction: rtl;">
        <h2>مرحباً ${userName}</h2>
        <p>تم استلام طلب التسجيل الخاص بك بنجاح.</p>
        <p>رقم التسجيل: <strong>${registrationId}</strong></p>
        ${servicesAr ? `<p>نوع الخدمة: <strong>${servicesAr}</strong></p>` : ''}
        <p>سيتم مراجعة طلبك من قبل المهندس المسؤول وسيتم إرسال رسالة تأكيد إليك قريباً.</p>
        <br>
        <div dir="ltr">
          <h2>Hello ${userName}</h2>
          <p>Your registration request has been received successfully.</p>
          <p>Registration ID: <strong>${registrationId}</strong></p>
          ${servicesEn ? `<p>Service: <strong>${servicesEn}</strong></p>` : ''}
          <p>Your request will be reviewed by the responsible engineer and a confirmation message will be sent to you soon.</p>
        </div>
        <br>
        <p style="color: #666;">فاب لاب الأحساء | FABLAB Al-Ahsa</p>
      </div>
    `
  };

  try {
    await sgMail.send(msg);
    console.log(`✅ Registration confirmation email sent to ${userEmail}`);
  } catch (error) {
    console.error('❌ Error sending registration confirmation email:', error);
    throw error;
  }
};

// Send notification to section engineer
const sendEngineerNotification = async (section, registrationData) => {
  const engineerData = await getEmployeeEmailBySection(section);

  if (!engineerData || !engineerData.email) {
    console.warn(`⚠️ No email configured for section: ${section}`);
    return;
  }

  const { userName, userEmail, registrationId, appointmentDate, appointmentTime, requiredServices, otherServiceDetails, serviceDetails, applicationType } = registrationData;
  const servicesTextAr = servicesLine(requiredServices, otherServiceDetails, 'ar') || translateServicesAr(requiredServices);
  const servicesTextEn = servicesLine(requiredServices, otherServiceDetails, 'en') || translateServicesEn(requiredServices);
  const sectionAr = translateSection(section);
  const [typeAr, typeEn] = applicationTypeLabels[applicationType] || [applicationType || 'غير محدد', applicationType || 'N/A'];
  const comingFromAr = comingFromLine(registrationData, 'ar');
  const comingFromEn = comingFromLine(registrationData, 'en');

  const msg = {
    to: engineerData.email,
    from: {
      email: process.env.SENDGRID_FROM_EMAIL,
      name: process.env.SENDGRID_FROM_NAME
    },
    subject: `طلب تسجيل جديد في قسم ${sectionAr} - New Registration Request`,
    html: `
      <div dir="rtl" style="font-family: Arial, sans-serif; padding: 20px; background: #f9fafb; border-radius: 10px;">
        <div style="background: white; padding: 20px; border-radius: 8px; border-left: 4px solid #EE2329;">
          <h2 style="color: #EE2329; margin-top: 0;">مرحباً ${engineerData.name}،</h2>
          <h3>طلب تسجيل جديد</h3>
          <table style="width: 100%; border-collapse: collapse;">
            <tr><td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>القسم:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #eee;">${sectionAr}</td></tr>
            <tr><td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>رقم التسجيل:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #eee;">${registrationId}</td></tr>
            <tr><td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>اسم المستخدم:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #eee;">${userName}</td></tr>
            <tr><td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>نوع الطلب:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #eee;">${typeAr}</td></tr>
            <tr><td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>الجهة القادمة:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #eee;">${comingFromAr || 'غير محدد'}</td></tr>
            <tr><td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>البريد الإلكتروني:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #eee;">${userEmail}</td></tr>
            <tr><td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>التاريخ:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #eee;">${appointmentDate || 'غير محدد'}</td></tr>
            <tr><td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>الوقت:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #eee;">${appointmentTime || 'غير محدد'}</td></tr>
            <tr><td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>الخدمات المطلوبة:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #eee;">${servicesTextAr}</td></tr>
            <tr><td style="padding: 8px 0;"><strong>تفاصيل الخدمة:</strong></td><td style="padding: 8px 0;">${serviceDetails || 'غير محدد'}</td></tr>
          </table>
          <br>
          <p style="background: #fff3cd; padding: 10px; border-radius: 5px;">⚠️ يرجى الدخول إلى لوحة التحكم لمراجعة الطلب والموافقة عليه أو رفضه.</p>
        </div>
        <br>
        <div dir="ltr" style="background: white; padding: 20px; border-radius: 8px; border-left: 4px solid #EE2329;">
          <h2 style="color: #EE2329; margin-top: 0;">Hello ${engineerData.name},</h2>
          <h3>New Registration Request</h3>
          <table style="width: 100%; border-collapse: collapse;">
            <tr><td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>Section:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #eee;">${section}</td></tr>
            <tr><td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>Registration ID:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #eee;">${registrationId}</td></tr>
            <tr><td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>User Name:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #eee;">${userName}</td></tr>
            <tr><td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>Applicant Type:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #eee;">${typeEn}</td></tr>
            <tr><td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>Coming From:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #eee;">${comingFromEn || 'N/A'}</td></tr>
            <tr><td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>Email:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #eee;">${userEmail}</td></tr>
            <tr><td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>Date:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #eee;">${appointmentDate || 'N/A'}</td></tr>
            <tr><td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>Time:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #eee;">${appointmentTime || 'N/A'}</td></tr>
            <tr><td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>Required Services:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #eee;">${servicesTextEn}</td></tr>
            <tr><td style="padding: 8px 0;"><strong>Service Details:</strong></td><td style="padding: 8px 0;">${serviceDetails || 'N/A'}</td></tr>
          </table>
          <br>
          <p style="background: #fff3cd; padding: 10px; border-radius: 5px;">⚠️ Please log in to the admin dashboard to review and approve or reject this request.</p>
        </div>
        <br>
        <p style="color: #666; text-align: center;">فاب لاب الأحساء | FABLAB Al-Ahsa</p>
      </div>
    `
  };

  try {
    await sgMail.send(msg);
    console.log(`✅ Engineer notification email sent to ${engineerData.email} (${engineerData.name}) for section ${section}`);
  } catch (error) {
    console.error('❌ Error sending engineer notification email:', error);
    throw error;
  }
};

// Send approval/rejection email to user
const sendStatusUpdateEmail = async (userEmail, userName, registrationId, status, options = {}) => {
  const {
    rejectionReason = null,
    adminMessage = null,
    appointmentDate = null,
    appointmentTime = null,
    appointmentDuration = null,
    fablabSection = null,
    sendMessage = false,
    statusChangeReason = null,
    isStatusChange = false,
    previousStatus = null,
    requiredServices = null,
    otherServiceDetails = null
  } = options;

  const servicesAr = servicesLine(requiredServices, otherServiceDetails, 'ar');
  const servicesEn = servicesLine(requiredServices, otherServiceDetails, 'en');

  const isApproved = status === 'approved';
  const isRejected = status === 'rejected';

  // Translate previous status for display
  const getPreviousStatusAr = (prevStatus) => {
    const statusMap = {
      'pending': 'قيد الانتظار',
      'approved': 'مقبول',
      'rejected': 'مرفوض',
      'on-hold': 'معلق'
    };
    return statusMap[prevStatus] || prevStatus;
  };

  // Format date for display
  const formatDateStr = (dateStr) => {
    if (!dateStr) return 'N/A';
    try {
      const date = new Date(dateStr);
      return date.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    } catch {
      return dateStr;
    }
  };

  const formatDateStrAr = (dateStr) => {
    if (!dateStr) return 'غير محدد';
    try {
      const date = new Date(dateStr);
      return date.toLocaleDateString('ar-SA', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    } catch {
      return dateStr;
    }
  };

  // Translate section name for emails
  const sectionAr = fablabSection ? translateSection(fablabSection) : null;

  const appointmentInfo = (appointmentDate || servicesAr) ? `
    <div style="background: #f8f9fa; padding: 15px; border-radius: 8px; margin: 15px 0; border-right: 4px solid #EE2329;">
      <h4 style="margin: 0 0 10px 0; color: #333;">تفاصيل الموعد:</h4>
      <table style="width: 100%;">
        ${servicesAr ? `<tr><td style="padding: 5px 0;"><strong>نوع الخدمة:</strong></td><td>${servicesAr}</td></tr>` : ''}
        ${appointmentDate ? `<tr><td style="padding: 5px 0;"><strong>التاريخ:</strong></td><td>${formatDateStrAr(appointmentDate)}</td></tr>
        <tr><td style="padding: 5px 0;"><strong>الوقت:</strong></td><td>${appointmentTime || 'غير محدد'}</td></tr>` : ''}
        ${appointmentDuration ? `<tr><td style="padding: 5px 0;"><strong>المدة:</strong></td><td>${appointmentDuration} دقيقة</td></tr>` : ''}
        ${sectionAr ? `<tr><td style="padding: 5px 0;"><strong>القسم:</strong></td><td>${sectionAr}</td></tr>` : ''}
      </table>
    </div>
  ` : '';

  const appointmentInfoEn = (appointmentDate || servicesEn) ? `
    <div style="background: #f8f9fa; padding: 15px; border-radius: 8px; margin: 15px 0; border-left: 4px solid #EE2329;">
      <h4 style="margin: 0 0 10px 0; color: #333;">Appointment Details:</h4>
      <table style="width: 100%;">
        ${servicesEn ? `<tr><td style="padding: 5px 0;"><strong>Service:</strong></td><td>${servicesEn}</td></tr>` : ''}
        ${appointmentDate ? `<tr><td style="padding: 5px 0;"><strong>Date:</strong></td><td>${formatDateStr(appointmentDate)}</td></tr>
        <tr><td style="padding: 5px 0;"><strong>Time:</strong></td><td>${appointmentTime || 'Not specified'}</td></tr>` : ''}
        ${appointmentDuration ? `<tr><td style="padding: 5px 0;"><strong>Duration:</strong></td><td>${appointmentDuration} minutes</td></tr>` : ''}
        ${fablabSection ? `<tr><td style="padding: 5px 0;"><strong>Section:</strong></td><td>${fablabSection}</td></tr>` : ''}
      </table>
    </div>
  ` : '';

  const adminMessageBlock = (sendMessage && adminMessage) ? `
    <div style="background: #e8f4fd; padding: 15px; border-radius: 8px; margin: 15px 0; border-right: 4px solid #3b82f6;">
      <h4 style="margin: 0 0 10px 0; color: #1d4ed8;">رسالة من الإدارة:</h4>
      <p style="margin: 0; color: #333;">${adminMessage}</p>
    </div>
  ` : '';

  const adminMessageBlockEn = (sendMessage && adminMessage) ? `
    <div style="background: #e8f4fd; padding: 15px; border-radius: 8px; margin: 15px 0; border-left: 4px solid #3b82f6;">
      <h4 style="margin: 0 0 10px 0; color: #1d4ed8;">Message from Admin:</h4>
      <p style="margin: 0; color: #333;">${adminMessage}</p>
    </div>
  ` : '';

  const rejectionBlock = (isRejected && rejectionReason) ? `
    <div style="background: #fef2f2; padding: 15px; border-radius: 8px; margin: 15px 0; border-right: 4px solid #ef4444;">
      <h4 style="margin: 0 0 10px 0; color: #dc2626;">سبب الرفض:</h4>
      <p style="margin: 0; color: #333;">${rejectionReason}</p>
    </div>
  ` : '';

  const rejectionBlockEn = (isRejected && rejectionReason) ? `
    <div style="background: #fef2f2; padding: 15px; border-radius: 8px; margin: 15px 0; border-left: 4px solid #ef4444;">
      <h4 style="margin: 0 0 10px 0; color: #dc2626;">Reason for Rejection:</h4>
      <p style="margin: 0; color: #333;">${rejectionReason}</p>
    </div>
  ` : '';

  // Status change notice (when changing from approved to rejected or vice versa)
  const statusChangeNotice = isStatusChange ? `
    <div style="background: #fef3c7; padding: 15px; border-radius: 8px; margin: 15px 0; border-right: 4px solid #f59e0b;">
      <h4 style="margin: 0 0 10px 0; color: #92400e;">⚠️ إشعار تغيير الحالة:</h4>
      <p style="margin: 0; color: #333;">تم تغيير حالة طلبك من <strong>${getPreviousStatusAr(previousStatus)}</strong> إلى <strong>${isApproved ? 'مقبول' : 'مرفوض'}</strong></p>
    </div>
  ` : '';

  const statusChangeNoticeEn = isStatusChange ? `
    <div style="background: #fef3c7; padding: 15px; border-radius: 8px; margin: 15px 0; border-left: 4px solid #f59e0b;">
      <h4 style="margin: 0 0 10px 0; color: #92400e;">⚠️ Status Change Notice:</h4>
      <p style="margin: 0; color: #333;">Your registration status has been changed from <strong>${previousStatus}</strong> to <strong>${status}</strong></p>
    </div>
  ` : '';

  // Status change reason (optional)
  const statusChangeReasonBlock = (isStatusChange && statusChangeReason) ? `
    <div style="background: #fff7ed; padding: 15px; border-radius: 8px; margin: 15px 0; border-right: 4px solid #ea580c;">
      <h4 style="margin: 0 0 10px 0; color: #c2410c;">سبب تغيير الحالة:</h4>
      <p style="margin: 0; color: #333;">${statusChangeReason}</p>
    </div>
  ` : '';

  const statusChangeReasonBlockEn = (isStatusChange && statusChangeReason) ? `
    <div style="background: #fff7ed; padding: 15px; border-radius: 8px; margin: 15px 0; border-left: 4px solid #ea580c;">
      <h4 style="margin: 0 0 10px 0; color: #c2410c;">Reason for Status Change:</h4>
      <p style="margin: 0; color: #333;">${statusChangeReason}</p>
    </div>
  ` : '';

  const msg = {
    to: userEmail,
    from: {
      email: process.env.SENDGRID_FROM_EMAIL,
      name: process.env.SENDGRID_FROM_NAME
    },
    subject: isStatusChange
      ? (isApproved
          ? 'تغيير حالة التسجيل: مقبول - Status Changed: Approved ✅'
          : 'تغيير حالة التسجيل: مرفوض - Status Changed: Rejected ❌')
      : (isApproved
          ? 'تم الموافقة على طلب التسجيل - Registration Approved ✅'
          : isRejected
            ? 'تم رفض طلب التسجيل - Registration Rejected ❌'
            : 'حالة طلب التسجيل - Registration Status Update'),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <!-- Header -->
        <div style="background: linear-gradient(135deg, #EE2329, #c41e24); padding: 20px; text-align: center; border-radius: 8px 8px 0 0;">
          <h1 style="color: white; margin: 0; font-size: 24px;">فاب لاب الأحساء</h1>
          <p style="color: rgba(255,255,255,0.9); margin: 5px 0 0 0;">FABLAB Al-Ahsa</p>
        </div>

        <!-- Arabic Content -->
        <div dir="rtl" style="padding: 25px; background: #ffffff; border: 1px solid #e5e5e5;">
          <h2 style="color: #333; margin-top: 0;">مرحباً ${userName}</h2>

          ${statusChangeNotice}

          ${isApproved
            ? `<div style="background: #d4edda; padding: 15px; border-radius: 8px; text-align: center;">
                 <p style="color: #155724; font-size: 20px; margin: 0; font-weight: bold;">✅ ${isStatusChange ? 'تم تغيير حالة طلبك إلى مقبول!' : 'تم الموافقة على طلب التسجيل الخاص بك!'}</p>
               </div>
               <p style="margin-top: 15px;">رقم التسجيل: <strong style="color: #EE2329;">${registrationId}</strong></p>
               ${statusChangeReasonBlock}
               ${appointmentInfo}
               ${adminMessageBlock}
               <p>نتطلع لرؤيتك في الموعد المحدد. يرجى الحضور في الوقت المحدد.</p>`
            : isRejected
              ? `<div style="background: #f8d7da; padding: 15px; border-radius: 8px; text-align: center;">
                   <p style="color: #721c24; font-size: 20px; margin: 0; font-weight: bold;">❌ ${isStatusChange ? 'تم تغيير حالة طلبك إلى مرفوض' : 'تم رفض طلب التسجيل'}</p>
                 </div>
                 <p style="margin-top: 15px;">رقم التسجيل: <strong style="color: #EE2329;">${registrationId}</strong></p>
                 ${statusChangeReasonBlock}
                 ${rejectionBlock}
                 ${adminMessageBlock}
                 <p>يمكنك التقديم مرة أخرى أو التواصل معنا للمزيد من المعلومات.</p>`
              : `<p style="color: #856404; font-size: 18px;">⏳ طلبك قيد المراجعة</p>
                 <p>رقم التسجيل: <strong>${registrationId}</strong></p>`
          }
        </div>

        <!-- Divider -->
        <div style="border-top: 2px solid #EE2329; margin: 0;"></div>

        <!-- English Content -->
        <div dir="ltr" style="padding: 25px; background: #ffffff; border: 1px solid #e5e5e5;">
          <h2 style="color: #333; margin-top: 0;">Hello ${userName}</h2>

          ${statusChangeNoticeEn}

          ${isApproved
            ? `<div style="background: #d4edda; padding: 15px; border-radius: 8px; text-align: center;">
                 <p style="color: #155724; font-size: 20px; margin: 0; font-weight: bold;">✅ ${isStatusChange ? 'Your registration status has been changed to Approved!' : 'Your registration has been approved!'}</p>
               </div>
               <p style="margin-top: 15px;">Registration ID: <strong style="color: #EE2329;">${registrationId}</strong></p>
               ${statusChangeReasonBlockEn}
               ${appointmentInfoEn}
               ${adminMessageBlockEn}
               <p>We look forward to seeing you at your scheduled appointment. Please arrive on time.</p>`
            : isRejected
              ? `<div style="background: #f8d7da; padding: 15px; border-radius: 8px; text-align: center;">
                   <p style="color: #721c24; font-size: 20px; margin: 0; font-weight: bold;">❌ ${isStatusChange ? 'Your registration status has been changed to Rejected' : 'Registration Rejected'}</p>
                 </div>
                 <p style="margin-top: 15px;">Registration ID: <strong style="color: #EE2329;">${registrationId}</strong></p>
                 ${statusChangeReasonBlockEn}
                 ${rejectionBlockEn}
                 ${adminMessageBlockEn}
                 <p>You may submit a new application or contact us for more information.</p>`
              : `<p style="color: #856404; font-size: 18px;">⏳ Your request is under review</p>
                 <p>Registration ID: <strong>${registrationId}</strong></p>`
          }
        </div>

        <!-- Footer -->
        <div style="background: #1a1a2e; padding: 20px; text-align: center; border-radius: 0 0 8px 8px;">
          <p style="color: #fff; margin: 0;">فاب لاب الأحساء | FABLAB Al-Ahsa</p>
          <p style="color: rgba(255,255,255,0.6); margin: 10px 0 0 0; font-size: 12px;">مختبر التصنيع الرقمي | Digital Fabrication Laboratory</p>
        </div>
      </div>
    `
  };

  try {
    await sgMail.send(msg);
    console.log(`✅ Status update email sent to ${userEmail} (${registrationId}: ${previousStatus || '-'} -> ${status})`);
  } catch (error) {
    console.error(`❌ Error sending status update email to ${userEmail} (${registrationId}):`, describeEmailError(error));
    throw error;
  }
};

// Short, human-readable reason from a SendGrid error (quota exceeded,
// unverified sender, bad address...) for logs and the admin UI.
const describeEmailError = (err) => {
  const errors = err?.response?.body?.errors;
  if (Array.isArray(errors) && errors.length) {
    return errors.map(e => e?.message).filter(Boolean).join('; ').slice(0, 300);
  }
  const code = err?.code || err?.response?.statusCode;
  return String(err?.message || 'unknown error').slice(0, 300) + (code ? ` (${code})` : '');
};

// Send custom email from admin to user
const sendCustomEmail = async (userEmail, userName, subject, messageBody) => {
  const htmlBody = messageBody.replace(/\n/g, '<br>');

  const msg = {
    to: userEmail,
    from: {
      email: process.env.SENDGRID_FROM_EMAIL,
      name: process.env.SENDGRID_FROM_NAME
    },
    subject: subject,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <!-- Header -->
        <div style="background: linear-gradient(135deg, #EE2329, #c41e24); padding: 20px; text-align: center; border-radius: 8px 8px 0 0;">
          <h1 style="color: white; margin: 0; font-size: 24px;">فاب لاب الأحساء</h1>
          <p style="color: rgba(255,255,255,0.9); margin: 5px 0 0 0;">FABLAB Al-Ahsa</p>
        </div>

        <!-- Arabic Content -->
        <div dir="rtl" style="padding: 25px; background: #ffffff; border: 1px solid #e5e5e5;">
          <h2 style="color: #333; margin-top: 0;">مرحباً ${userName}</h2>
          <div style="color: #333; line-height: 1.8; font-size: 15px;">
            ${htmlBody}
          </div>
        </div>

        <!-- Divider -->
        <div style="border-top: 2px solid #EE2329; margin: 0;"></div>

        <!-- English Content -->
        <div dir="ltr" style="padding: 25px; background: #ffffff; border: 1px solid #e5e5e5;">
          <h2 style="color: #333; margin-top: 0;">Hello ${userName}</h2>
          <div style="color: #333; line-height: 1.8; font-size: 15px;">
            ${htmlBody}
          </div>
        </div>

        <!-- Footer -->
        <div style="background: #1a1a2e; padding: 20px; text-align: center; border-radius: 0 0 8px 8px;">
          <p style="color: #fff; margin: 0;">فاب لاب الأحساء | FABLAB Al-Ahsa</p>
          <p style="color: rgba(255,255,255,0.6); margin: 10px 0 0 0; font-size: 12px;">مختبر التصنيع الرقمي | Digital Fabrication Laboratory</p>
        </div>
      </div>
    `
  };

  try {
    await sgMail.send(msg);
    console.log(`✅ Custom email sent to ${userEmail}`);
  } catch (error) {
    console.error('❌ Error sending custom email:', error);
    throw error;
  }
};

/**
 * Send email notification to employee when they gain or lose a mark
 * @param {string} employeeEmail - Employee email address
 * @param {string} employeeName - Employee name
 * @param {string} taskTitle - Title of the task
 * @param {string} type - 'award' or 'deduction'
 */
const sendTaskRatingEmail = async (employeeEmail, employeeName, taskTitle, type, taskDescription) => {
  const isAward = type === 'award';
  const headerColor = isAward ? '#22c55e' : '#ef4444';
  const headerGradient = isAward ? '#16a34a' : '#dc2626';
  const icon = isAward ? '🎉' : '⚠️';
  const subjectAr = isAward ? 'حصلت على نقطة جديدة' : 'تم خصم نقطة';
  const subjectEn = isAward ? 'You earned a new point' : 'A point has been deducted';

  const msg = {
    to: employeeEmail,
    from: {
      email: process.env.SENDGRID_FROM_EMAIL,
      name: process.env.SENDGRID_FROM_NAME
    },
    subject: `${subjectAr} - ${subjectEn}`,
    html: `
      <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: 0 auto; background: #f8fafc;">
        <!-- Header -->
        <div style="background: linear-gradient(135deg, ${headerColor}, ${headerGradient}); padding: 30px; text-align: center; border-radius: 8px 8px 0 0;">
          <div style="font-size: 48px; margin-bottom: 10px;">${icon}</div>
          <h1 style="color: white; margin: 0; font-size: 24px;">${subjectAr}</h1>
          <p style="color: rgba(255,255,255,0.9); margin: 8px 0 0; font-size: 16px;">${subjectEn}</p>
        </div>

        <!-- Body -->
        <div style="background: white; padding: 30px; border: 1px solid #e2e8f0;">
          <p style="text-align: right; font-size: 16px; color: #334155; direction: rtl;">
            مرحباً <strong>${employeeName}</strong>،
          </p>
          <p style="text-align: right; font-size: 15px; color: #475569; direction: rtl; line-height: 1.8;">
            ${isAward
              ? `نود إبلاغك بأنه تم <strong style="color: #22c55e;">منحك نقطة واحدة (+1)</strong> وذلك لإكمالك المهمة التالية:`
              : `نود إبلاغك بأنه تم <strong style="color: #ef4444;">خصم نقطة واحدة (-1)</strong> منك وذلك لعدم إكمال المهمة التالية:`
            }
          </p>

          <div style="background: #f1f5f9; border-radius: 8px; padding: 16px; margin: 16px 0; border-right: 4px solid ${headerColor};">
            <p style="text-align: right; margin: 0; font-size: 15px; font-weight: 600; color: #1e293b; direction: rtl;">
              📋 ${taskTitle}
            </p>
            ${taskDescription ? `<p style="text-align: right; margin: 8px 0 0; font-size: 13px; color: #64748b; direction: rtl; line-height: 1.6;">${taskDescription}</p>` : ''}
          </div>

          <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;">

          <p style="text-align: left; font-size: 15px; color: #475569; line-height: 1.8;">
            Hello <strong>${employeeName}</strong>,
          </p>
          <p style="text-align: left; font-size: 14px; color: #64748b; line-height: 1.8;">
            ${isAward
              ? `You have been <strong style="color: #22c55e;">awarded 1 point (+1)</strong> for completing the following task:`
              : `<strong style="color: #ef4444;">1 point has been deducted (-1)</strong> from your score for not completing the following task:`
            }
          </p>

          <div style="background: #f1f5f9; border-radius: 8px; padding: 16px; margin: 16px 0; border-left: 4px solid ${headerColor};">
            <p style="margin: 0; font-size: 15px; font-weight: 600; color: #1e293b;">
              📋 ${taskTitle}
            </p>
            ${taskDescription ? `<p style="margin: 8px 0 0; font-size: 13px; color: #64748b; line-height: 1.6;">${taskDescription}</p>` : ''}
          </div>
        </div>

        <!-- Footer -->
        <div style="background: #1a1a2e; padding: 20px; text-align: center; border-radius: 0 0 8px 8px;">
          <p style="color: #fff; margin: 0;">فاب لاب الأحساء | FABLAB Al-Ahsa</p>
          <p style="color: rgba(255,255,255,0.6); margin: 10px 0 0 0; font-size: 12px;">مختبر التصنيع الرقمي | Digital Fabrication Laboratory</p>
        </div>
      </div>
    `
  };

  try {
    await sgMail.send(msg);
    console.log(`✅ Task rating email (${type}) sent to ${employeeEmail}`);
  } catch (error) {
    console.error(`❌ Error sending task rating email to ${employeeEmail}:`, error);
    throw error;
  }
};

/**
 * Send reminder email to employee before task deadline
 */
const sendTaskReminderEmail = async (employeeEmail, employeeName, taskTitle, taskDescription, endDate, assignedBy) => {
  const msg = {
    to: employeeEmail,
    from: {
      email: process.env.SENDGRID_FROM_EMAIL,
      name: process.env.SENDGRID_FROM_NAME
    },
    subject: `تذكير: موعد تسليم المهمة غداً - Task Deadline Reminder`,
    html: `
      <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: 0 auto; background: #f8fafc;">
        <!-- Header -->
        <div style="background: linear-gradient(135deg, #f59e0b, #d97706); padding: 30px; text-align: center; border-radius: 8px 8px 0 0;">
          <div style="font-size: 48px; margin-bottom: 10px;">⏰</div>
          <h1 style="color: white; margin: 0; font-size: 24px;">تذكير بموعد التسليم</h1>
          <p style="color: rgba(255,255,255,0.9); margin: 8px 0 0; font-size: 16px;">Task Deadline Reminder</p>
        </div>

        <!-- Body -->
        <div style="background: white; padding: 30px; border: 1px solid #e2e8f0;">
          <p style="text-align: right; font-size: 16px; color: #334155; direction: rtl;">
            مرحباً <strong>${employeeName}</strong>،
          </p>
          <p style="text-align: right; font-size: 15px; color: #475569; direction: rtl; line-height: 1.8;">
            نود تذكيرك بأن موعد تسليم المهمة التالية ينتهي <strong style="color: #d97706;">غداً (${endDate})</strong>:
          </p>

          <div style="background: #fffbeb; border-radius: 8px; padding: 16px; margin: 16px 0; border-right: 4px solid #f59e0b;">
            <p style="text-align: right; margin: 0; font-size: 15px; font-weight: 600; color: #1e293b; direction: rtl;">
              📋 ${taskTitle}
            </p>
            ${taskDescription ? `<p style="text-align: right; margin: 8px 0 0; font-size: 13px; color: #64748b; direction: rtl; line-height: 1.6;">${taskDescription}</p>` : ''}
            ${assignedBy ? `<p style="text-align: right; margin: 8px 0 0; font-size: 12px; color: #94a3b8; direction: rtl;">تم التكليف بواسطة: ${assignedBy}</p>` : ''}
          </div>

          <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;">

          <p style="text-align: left; font-size: 15px; color: #475569; line-height: 1.8;">
            Hello <strong>${employeeName}</strong>,
          </p>
          <p style="text-align: left; font-size: 14px; color: #64748b; line-height: 1.8;">
            This is a reminder that the following task is due <strong style="color: #d97706;">tomorrow (${endDate})</strong>:
          </p>

          <div style="background: #fffbeb; border-radius: 8px; padding: 16px; margin: 16px 0; border-left: 4px solid #f59e0b;">
            <p style="margin: 0; font-size: 15px; font-weight: 600; color: #1e293b;">
              📋 ${taskTitle}
            </p>
            ${taskDescription ? `<p style="margin: 8px 0 0; font-size: 13px; color: #64748b; line-height: 1.6;">${taskDescription}</p>` : ''}
            ${assignedBy ? `<p style="margin: 8px 0 0; font-size: 12px; color: #94a3b8;">Assigned by: ${assignedBy}</p>` : ''}
          </div>
        </div>

        <!-- Footer -->
        <div style="background: #1a1a2e; padding: 20px; text-align: center; border-radius: 0 0 8px 8px;">
          <p style="color: #fff; margin: 0;">فاب لاب الأحساء | FABLAB Al-Ahsa</p>
          <p style="color: rgba(255,255,255,0.6); margin: 10px 0 0 0; font-size: 12px;">مختبر التصنيع الرقمي | Digital Fabrication Laboratory</p>
        </div>
      </div>
    `
  };

  try {
    await sgMail.send(msg);
    console.log(`✅ Task reminder email sent to ${employeeEmail}`);
  } catch (error) {
    console.error(`❌ Error sending task reminder email to ${employeeEmail}:`, error);
    throw error;
  }
};

const sendCourseInactivityWarning = async (userEmail, userName, courseTitle, inactivityDays, progressPercent) => {
  const msg = {
    to: userEmail,
    from: {
      email: process.env.SENDGRID_FROM_EMAIL || 'noreply@fablab.com',
      name: 'FABLAB Al-Ahsa'
    },
    subject: `تنبيه: لم يتم الدخول للدورة - ${courseTitle}`,
    html: `
      <div dir="rtl" style="font-family: 'Segoe UI', Tahoma, sans-serif; max-width: 600px; margin: 0 auto; background: #fff; border-radius: 12px; overflow: hidden; border: 1px solid #e5e7eb;">
        <div style="background: linear-gradient(135deg, #064e3b, #059669); padding: 24px; text-align: center;">
          <h1 style="color: white; margin: 0; font-size: 22px;">FABLAB Al-Ahsa</h1>
          <p style="color: rgba(255,255,255,0.85); margin: 6px 0 0; font-size: 14px;">تنبيه عدم نشاط في الدورة</p>
        </div>
        <div style="padding: 28px;">
          <p style="font-size: 16px; color: #111;">مرحباً ${userName}،</p>
          <p style="font-size: 14px; color: #444; line-height: 1.7;">
            نلاحظ أنك لم تدخل إلى الدورة <strong style="color: #059669;">"${courseTitle}"</strong> منذ أكثر من <strong>${inactivityDays} أيام</strong>.
          </p>
          <div style="background: #fef3c7; border: 1px solid #fbbf24; border-radius: 8px; padding: 14px; margin: 16px 0;">
            <p style="margin: 0; font-size: 13px; color: #92400e;">
              ⚠️ تقدمك الحالي: <strong>${progressPercent}%</strong> — يرجى متابعة الدورة لإكمالها في الوقت المحدد.
            </p>
          </div>
          <p style="font-size: 14px; color: #444;">نتمنى لك التوفيق في استكمال الدورة.</p>
          <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;">
          <p style="font-size: 12px; color: #9ca3af; text-align: center;">FABLAB Al-Ahsa — برنامج النخبة</p>
        </div>
      </div>
    `
  };

  try {
    await sgMail.send(msg);
    console.log(`✅ Course inactivity warning sent to ${userEmail}`);
  } catch (error) {
    console.error(`❌ Error sending course warning to ${userEmail}:`, error);
    throw error;
  }
};

// Send workshop registration confirmation
const sendWorkshopRegistrationEmail = async (studentEmail, studentName, workshop, invoiceNumber) => {
  if (!studentEmail) return;

  const startDate = workshop.startDate || '';
  const endDate = workshop.endDate && workshop.endDate !== workshop.startDate ? ` → ${workshop.endDate}` : '';

  const msg = {
    to: studentEmail,
    from: {
      email: process.env.SENDGRID_FROM_EMAIL,
      name: process.env.SENDGRID_FROM_NAME || 'FABLAB Al-Ahsa'
    },
    subject: `تأكيد التسجيل في الورشة: ${workshop.title} | Registration Confirmed`,
    html: (() => {
      // Calculate hours per day
      let days = 1;
      if (workshop.startDate && workshop.endDate && workshop.endDate !== workshop.startDate) {
        days = Math.max(1, Math.ceil((new Date(workshop.endDate) - new Date(workshop.startDate)) / (1000*60*60*24)) + 1);
      }
      const perDay = workshop.totalHours && days > 1 ? (workshop.totalHours / days).toFixed(1) : null;
      const hoursText = workshop.totalHours ? `${workshop.totalHours} ساعة إجمالية${perDay ? ` (${perDay} ساعة/يوم × ${days} أيام)` : ''}` : '';
      const hoursTextEn = workshop.totalHours ? `${workshop.totalHours} total hours${perDay ? ` (${perDay} hrs/day × ${days} days)` : ''}` : '';

      // Format time
      const fmtTime = (t) => { if (!t) return ''; const [h,m]=t.split(':').map(Number); return `${h%12||12}:${String(m).padStart(2,'0')} ${h>=12?'PM':'AM'}`; };
      const timeText = workshop.startTime ? `${fmtTime(workshop.startTime)}${workshop.endTime ? ' - ' + fmtTime(workshop.endTime) : ''}` : '';

      return `<div dir="rtl" style="font-family:Arial,sans-serif;max-width:550px;margin:0 auto;background:#fff;">
<div style="background:#1a56db;padding:20px;text-align:center;border-radius:10px 10px 0 0;">
<h2 style="color:#fff;margin:0;font-size:18px;">فاب لاب الأحساء | FABLAB Al-Ahsa</h2>
</div>
<div style="padding:24px;">
<p style="color:#1e293b;font-size:15px;margin:0 0 16px;"><b>مرحباً ${studentName}</b></p>
<div style="background:#dcfce7;border:1px solid #22c55e;border-radius:8px;padding:12px;text-align:center;margin-bottom:16px;">
<p style="margin:0;color:#166534;font-weight:700;font-size:15px;">✅ تم تأكيد تسجيلك في الورشة التدريبية بنجاح</p>
</div>
<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:16px;margin-bottom:16px;">
<h3 style="color:#1a56db;margin:0 0 10px;font-size:17px;">${workshop.title}</h3>
${workshop.presenter ? `<p style="color:#3b82f6;margin:0 0 10px;font-size:13px;">المقدم / Presenter: <b>${workshop.presenter}</b></p>` : ''}
<table style="width:100%;font-size:13px;border-collapse:collapse;">
${startDate ? `<tr><td style="padding:5px 0;color:#64748b;">📅 التاريخ</td><td style="padding:5px 0;color:#1e293b;font-weight:700;">${startDate}${endDate}</td></tr>` : ''}
${timeText ? `<tr><td style="padding:5px 0;color:#64748b;">🕐 الوقت</td><td style="padding:5px 0;color:#1e293b;font-weight:700;">${timeText}</td></tr>` : ''}
${hoursText ? `<tr><td style="padding:5px 0;color:#64748b;">⏱ المدة</td><td style="padding:5px 0;color:#1e293b;font-weight:700;">${hoursText}</td></tr>` : ''}
${workshop.room ? `<tr><td style="padding:5px 0;color:#64748b;">📍 القاعة</td><td style="padding:5px 0;color:#1e293b;font-weight:700;">${workshop.room}</td></tr>` : ''}
${workshop.price ? `<tr><td style="padding:5px 0;color:#64748b;">💰 السعر</td><td style="padding:5px 0;color:#1a56db;font-weight:700;">${workshop.price} ر.س</td></tr>` : ''}
<tr><td style="padding:5px 0;color:#64748b;">🧾 الفاتورة</td><td style="padding:5px 0;color:#1e293b;font-weight:700;">${invoiceNumber}</td></tr>
</table>
${workshop.content ? `<p style="margin:10px 0 0;padding:8px;background:#f8fafc;border-radius:6px;color:#334155;font-size:12px;line-height:1.5;"><b>محتوى الورشة:</b> ${workshop.content}</p>` : ''}
${workshop.objectives ? `<p style="margin:8px 0 0;padding:8px;background:#eff6ff;border-radius:6px;color:#1d4ed8;font-size:12px;line-height:1.5;"><b>الأهداف:</b> ${workshop.objectives}</p>` : ''}
</div>
<div dir="ltr" style="border-top:1px solid #e2e8f0;padding-top:14px;font-size:13px;color:#475569;">
<p style="margin:0 0 6px;"><b>Hello ${studentName}</b> — Your registration is <b style="color:#166534;">confirmed</b> for <b>"${workshop.title}"</b></p>
<p style="margin:0;">📅 ${startDate}${endDate}${timeText ? ` | 🕐 ${timeText}` : ''}${hoursTextEn ? ` | ⏱ ${hoursTextEn}` : ''}</p>
<p style="margin:4px 0 0;">Invoice: <b>${invoiceNumber}</b></p>
</div>
</div>
<div style="background:#1e293b;padding:12px;text-align:center;border-radius:0 0 10px 10px;">
<p style="color:rgba(255,255,255,0.6);margin:0;font-size:11px;">فاب لاب الأحساء — مختبر التصنيع الرقمي</p>
</div>
</div>`;
    })()
  };

  try {
    await sgMail.send(msg);
    console.log(`✅ Workshop registration email sent to ${studentEmail}`);
  } catch (error) {
    console.error('❌ Error sending workshop registration email:', error);
  }
};

// Generate attendance ID HTML (reusable for email and print)
// Generate a workshop-attendance ID card that matches the volunteer
// ID style — 72×102mm portrait, dashed cut-line border, colored
// header with title + foundation subtitle, photo/initials frame,
// student name, workshop-title badge, dotted info rows, QR block,
// footer with foundation + FABLAB logos, side decorative stripe.
// Every colored accent uses the workshop's chosen color so admin
// can distinguish cards at a glance.
const generateAttendanceIdHtml = (student, workshop) => {
  const color = workshop.color || '#1a56db';
  const name = `${student.firstName || ''} ${student.lastName || ''}`.trim() || 'Student';
  const initial = (name.charAt(0) || 'S').toUpperCase();
  const code = `WS-${(student.studentId || '').substring(0, 8).toUpperCase()}`;
  // Encode just the studentId UUID — cheap USB HID scanners drop
  // curly braces / quotes on Arabic keyboard layouts, so JSON
  // payloads become unreadable. UUIDs survive every layout.
  const qrData = student.studentId || '';
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(qrData)}`;

  // Colored tint values used for the light-body wash + the photo
  // frame — computed inline so the card can be embedded in an email
  // without any external stylesheet.
  const tintLight = `${color}10`;   // ~6% alpha
  const tintMed   = `${color}22`;   // ~13% alpha

  return `<div style="
    width:280px;margin:0 auto;position:relative;overflow:hidden;
    border:2px dashed #475569;border-radius:16px;
    background:linear-gradient(180deg,#ffffff 0%, ${tintLight} 100%);
    font-family:'Segoe UI',Tahoma,Arial,sans-serif;
    box-sizing:border-box;
  ">
    <div style="background:linear-gradient(135deg,${color} 0%, ${color} 100%);padding:12px 14px;text-align:center;">
      <div style="color:#fff;font-size:13px;font-weight:800;line-height:1.2;">بطاقة حضور فاب لاب الأحساء</div>
      <div style="color:rgba(255,255,255,0.85);font-size:9.5px;margin-top:2px;">مؤسسة عبدالمنعم الراشد الإنسانية</div>
    </div>

    <div style="padding:12px 12px 4px;text-align:center;">
      <div style="
        width:72px;height:88px;margin:0 auto;
        background:linear-gradient(135deg,${tintMed},${tintLight});
        border:2px solid ${color};
        border-radius:8px;
        display:flex;align-items:center;justify-content:center;
        overflow:hidden;
      ">
        <span style="font-size:34px;font-weight:800;color:${color};line-height:1;">${initial}</span>
      </div>

      <div style="margin-top:8px;font-size:15px;font-weight:800;color:#1a1a2e;line-height:1.2;">${name}</div>

      <div style="
        display:inline-block;margin-top:6px;padding:3px 12px;
        background:${color};color:#fff;
        border-radius:999px;font-size:10.5px;font-weight:700;
      ">${workshop.title || 'ورشة تدريبية'}</div>

      <table style="width:100%;font-size:10.5px;border-collapse:collapse;text-align:right;margin-top:10px;">
        ${student.phone ? `<tr>
          <td style="padding:3px 2px;color:#666;font-weight:700;border-bottom:1px dotted #d4d4d8;">الهاتف</td>
          <td style="padding:3px 2px;color:#1a1a2e;font-weight:600;text-align:left;direction:ltr;border-bottom:1px dotted #d4d4d8;">${student.phone}</td>
        </tr>` : ''}
        ${workshop.startDate ? `<tr>
          <td style="padding:3px 2px;color:#666;font-weight:700;border-bottom:1px dotted #d4d4d8;">التاريخ</td>
          <td style="padding:3px 2px;color:#1a1a2e;font-weight:600;text-align:left;direction:ltr;border-bottom:1px dotted #d4d4d8;">${workshop.startDate}${workshop.endDate && workshop.endDate !== workshop.startDate ? ' → ' + workshop.endDate : ''}</td>
        </tr>` : ''}
        ${workshop.presenter ? `<tr>
          <td style="padding:3px 2px;color:#666;font-weight:700;">المقدم</td>
          <td style="padding:3px 2px;color:#1a1a2e;font-weight:600;text-align:right;">${workshop.presenter}</td>
        </tr>` : ''}
      </table>

      <div style="margin:10px auto 0;padding:4px;background:#fff;border-radius:6px;display:inline-block;box-shadow:0 0 0 1.5px ${color} inset;">
        <img src="${qrUrl}" alt="QR" style="width:110px;height:110px;display:block;" />
      </div>
    </div>

    <div style="
      background:#ffffff;padding:6px 12px;
      display:flex;align-items:center;justify-content:space-between;
      border-top:1px solid #e5e7eb;
    ">
      <span style="font-size:9px;color:${color};font-weight:700;font-family:monospace;">${code}</span>
      <span style="font-size:9px;color:${color};font-weight:700;">رمز الحضور</span>
    </div>

    <div style="
      position:absolute;top:35%;left:0;width:3px;height:30%;
      background:linear-gradient(to bottom,transparent,${color},transparent);
    "></div>
  </div>`;
};

// Send attendance ID email to a student
const sendAttendanceIdEmail = async (studentEmail, student, workshop) => {
  if (!studentEmail) return;
  const name = `${student.firstName || ''} ${student.lastName || ''}`.trim();
  const idHtml = generateAttendanceIdHtml(student, workshop);

  const msg = {
    to: studentEmail,
    from: { email: process.env.SENDGRID_FROM_EMAIL, name: process.env.SENDGRID_FROM_NAME || 'FABLAB Al-Ahsa' },
    subject: `بطاقة حضور الورشة: ${workshop.title} | Attendance ID`,
    html: `<div dir="rtl" style="font-family:Arial,sans-serif;max-width:550px;margin:0 auto;background:#fff;">
<div style="background:${workshop.color || '#1a56db'};padding:16px;text-align:center;border-radius:10px 10px 0 0;">
<h2 style="color:#fff;margin:0;font-size:16px;">فاب لاب الأحساء | FABLAB Al-Ahsa</h2>
</div>
<div style="padding:24px;">
<p style="color:#1e293b;font-size:14px;margin:0 0 8px;"><b>مرحباً ${name}</b></p>
<p style="color:#475569;font-size:13px;margin:0 0 20px;line-height:1.6;">مرفق بطاقة الحضور الخاصة بك للورشة التدريبية. يرجى طباعتها وإحضارها معك يوم الورشة.</p>
<p dir="ltr" style="color:#475569;font-size:12px;margin:0 0 20px;">Please print your attendance ID below and bring it with you to the workshop.</p>
${idHtml}
<div style="margin-top:20px;padding:12px;background:#fef3c7;border-radius:8px;border:1px solid #f59e0b;text-align:center;">
<p style="margin:0;color:#92400e;font-weight:700;font-size:13px;">⚠ يرجى طباعة هذه البطاقة وإحضارها معك — Print and bring this ID</p>
</div>
</div>
<div style="background:#1e293b;padding:10px;text-align:center;border-radius:0 0 10px 10px;">
<p style="color:rgba(255,255,255,0.5);margin:0;font-size:10px;">فاب لاب الأحساء — مختبر التصنيع الرقمي</p>
</div>
</div>`
  };

  try {
    await sgMail.send(msg);
    console.log(`✅ Attendance ID email sent to ${studentEmail}`);
  } catch (error) {
    console.error('❌ Error sending attendance ID email:', error);
  }
};

// Send custom email to workshop student(s)
const sendWorkshopCustomEmail = async (recipients, subject, messageBody, workshopTitle) => {
  const msg = {
    to: recipients,
    from: { email: process.env.SENDGRID_FROM_EMAIL, name: process.env.SENDGRID_FROM_NAME || 'FABLAB Al-Ahsa' },
    subject: `${workshopTitle}: ${subject}`,
    html: `<div dir="rtl" style="font-family:Arial,sans-serif;max-width:550px;margin:0 auto;background:#fff;">
<div style="background:#1a56db;padding:16px;text-align:center;border-radius:10px 10px 0 0;">
<h2 style="color:#fff;margin:0;font-size:16px;">فاب لاب الأحساء | FABLAB Al-Ahsa</h2>
</div>
<div style="padding:24px;">
<h3 style="color:#1e293b;margin:0 0 6px;font-size:16px;">${subject}</h3>
<p style="color:#3b82f6;font-size:12px;margin:0 0 16px;">الورشة: ${workshopTitle}</p>
<div style="color:#334155;font-size:14px;line-height:1.8;white-space:pre-wrap;">${messageBody}</div>
</div>
<div style="background:#1e293b;padding:10px;text-align:center;border-radius:0 0 10px 10px;">
<p style="color:rgba(255,255,255,0.5);margin:0;font-size:10px;">فاب لاب الأحساء — مختبر التصنيع الرقمي</p>
</div>
</div>`
  };

  try {
    await sgMail.send(msg);
    console.log(`✅ Workshop custom email sent to ${Array.isArray(recipients) ? recipients.length + ' recipients' : recipients}`);
  } catch (error) {
    console.error('❌ Error sending workshop custom email:', error);
  }
};

// Send certificate via email
const sendCertificateEmail = async (studentEmail, student, workshop) => {
  if (!studentEmail) return;
  const name = `${student.firstName || ''} ${student.lastName || ''}`.trim();
  const certId = 'WS-' + (student.studentId || '').substring(0, 8).toUpperCase();
  const attendedDays = Array.isArray(student.attendanceDates) ? student.attendanceDates.length : 0;
  const startDateF = workshop.startDate ? workshop.startDate.split('-').reverse().join('/') : '';

  const msg = {
    to: studentEmail,
    from: { email: process.env.SENDGRID_FROM_EMAIL, name: process.env.SENDGRID_FROM_NAME || 'FABLAB Al-Ahsa' },
    subject: `شهادة إتمام ورشة: ${workshop.title} | Workshop Certificate`,
    html: `<div dir="rtl" style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#fff;">
<div style="background:linear-gradient(135deg,#667eea,#764ba2);padding:20px;text-align:center;border-radius:10px 10px 0 0;">
<h2 style="color:#fff;margin:0;font-size:18px;">شهادة إتمام ورشة تدريبية</h2>
<p style="color:rgba(255,255,255,0.8);margin:4px 0 0;font-size:12px;">WORKSHOP COMPLETION CERTIFICATE</p>
</div>
<div style="padding:24px;text-align:center;">
<p style="color:#64748b;font-size:13px;margin:0 0 8px;">تشهد إدارة فاب لاب الأحساء بأن</p>
<h2 style="color:#1e293b;font-size:28px;margin:0 0 8px;padding-bottom:8px;border-bottom:3px solid;border-image:linear-gradient(90deg,#e02529,#ff6b6b,#feca57) 1;">${name}</h2>
<p style="color:#475569;font-size:14px;line-height:1.7;margin:12px 0;">
قد أتم بنجاح الورشة التدريبية <b style="color:#e02529;font-size:16px;">"${workshop.title}"</b>
${workshop.presenter ? `<br/>التي قدمها <b>${workshop.presenter}</b>` : ''}
</p>
<div style="display:inline-flex;gap:16px;margin:16px 0;">
${workshop.totalHours ? `<div style="background:linear-gradient(135deg,#e02529,#ff6b6b);color:#fff;padding:10px 24px;border-radius:10px;text-align:center;"><div style="font-size:20px;font-weight:700;">${workshop.totalHours}</div><div style="font-size:9px;opacity:0.9;">ساعة تدريبية</div></div>` : ''}
${attendedDays > 0 ? `<div style="background:linear-gradient(135deg,#667eea,#764ba2);color:#fff;padding:10px 24px;border-radius:10px;text-align:center;"><div style="font-size:20px;font-weight:700;">${attendedDays}</div><div style="font-size:9px;opacity:0.9;">يوم حضور</div></div>` : ''}
${startDateF ? `<div style="background:linear-gradient(135deg,#f59e0b,#fbbf24);color:#fff;padding:10px 24px;border-radius:10px;text-align:center;"><div style="font-size:20px;font-weight:700;">${startDateF}</div><div style="font-size:9px;opacity:0.9;">تاريخ البداية</div></div>` : ''}
</div>
${workshop.objectives ? `<p style="margin:12px auto;max-width:450px;padding:10px;background:#eff6ff;border-radius:8px;color:#1d4ed8;font-size:12px;line-height:1.5;">${workshop.objectives}</p>` : ''}
<p style="color:#64748b;font-size:12px;font-style:italic;margin:12px 0 0;">"ومن سلك طريقاً يلتمس فيه علماً سهّل الله له به طريقاً إلى الجنة"</p>
<div style="margin-top:16px;padding-top:12px;border-top:1px dashed #e2e8f0;display:flex;justify-content:space-between;font-size:10px;color:#94a3b8;">
<span style="font-family:monospace;background:#f1f5f9;padding:4px 10px;border-radius:12px;">${certId}</span>
<span>${new Date().toLocaleDateString('ar-SA')}</span>
</div>
</div>
<div dir="ltr" style="padding:12px 24px;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">
<p style="margin:0;"><b>${name}</b> has completed the workshop <b>"${workshop.title}"</b>${workshop.totalHours ? ` (${workshop.totalHours} hours)` : ''}. Certificate ID: ${certId}</p>
</div>
<div style="background:#1e293b;padding:12px;text-align:center;border-radius:0 0 10px 10px;">
<p style="color:rgba(255,255,255,0.5);margin:0;font-size:10px;">فاب لاب الأحساء — مختبر التصنيع الرقمي | FABLAB Al-Ahsa</p>
</div>
</div>`
  };

  // Generate printable certificate HTML
  const certHtml = `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8"><title>شهادة - ${name}</title>
<style>@page{size:A4 landscape;margin:0;}*{margin:0;padding:0;box-sizing:border-box;}html,body{width:297mm;height:210mm;overflow:hidden;}
body{font-family:'Segoe UI',Tahoma,Arial,sans-serif;background:linear-gradient(135deg,#667eea 0%,#764ba2 50%,#f093fb 100%);display:flex;align-items:center;justify-content:center;padding:10mm;}
.cert{width:277mm;height:190mm;background:linear-gradient(145deg,#fff,#f8fafc);border-radius:16px;position:relative;overflow:hidden;box-shadow:0 30px 60px rgba(0,0,0,0.3);}
.cert::before{content:'';position:absolute;inset:0;border:6px solid transparent;border-image:linear-gradient(135deg,#e02529,#ff6b6b,#feca57,#48dbfb,#e02529) 1;pointer-events:none;}
.dc{position:absolute;border-radius:50%;opacity:0.1;}.d1{width:200px;height:200px;background:#e02529;top:-50px;right:-50px;}.d2{width:150px;height:150px;background:#667eea;bottom:-30px;left:-30px;}.d3{width:100px;height:100px;background:#feca57;top:50%;left:20px;transform:translateY(-50%);}
.inner{padding:20mm 25mm;height:100%;display:flex;flex-direction:column;position:relative;z-index:1;}
.hdr{display:flex;justify-content:space-between;align-items:center;margin-bottom:12mm;}.logo{height:85px;filter:drop-shadow(0 4px 8px rgba(0,0,0,0.15));}
.hc{text-align:center;flex:1;padding:0 20px;}.on{font-size:11px;color:#64748b;letter-spacing:2px;margin-bottom:5px;}
.ct{font-size:44px;font-weight:800;background:linear-gradient(135deg,#e02529,#ff6b6b);-webkit-background-clip:text;-webkit-text-fill-color:transparent;margin-bottom:4px;}
.cs{font-size:16px;color:#475569;font-weight:500;letter-spacing:3px;}
.div{height:4px;background:linear-gradient(90deg,#e02529,#ff6b6b,#feca57,#48dbfb,#667eea,#764ba2);border-radius:2px;margin-bottom:10mm;}
.mc{text-align:center;flex:1;display:flex;flex-direction:column;justify-content:center;}
.pt{font-size:14px;color:#64748b;margin-bottom:8px;}
.vn{font-size:42px;font-weight:700;color:#1e293b;margin-bottom:8px;position:relative;display:inline-block;}
.vn::after{content:'';position:absolute;bottom:-4px;left:50%;transform:translateX(-50%);width:80%;height:4px;background:linear-gradient(90deg,#e02529,#ff6b6b,#feca57);border-radius:2px;}
.at{font-size:15px;line-height:1.8;color:#475569;max-width:600px;margin:15px auto;}.hl{color:#e02529;font-weight:700;font-size:17px;}
.sc{display:flex;justify-content:center;gap:30px;margin:12px 0;}
.st{background:linear-gradient(135deg,#e02529,#ff6b6b);color:#fff;padding:12px 30px;border-radius:12px;text-align:center;min-width:140px;}
.st.a{background:linear-gradient(135deg,#667eea,#764ba2);}.st.g{background:linear-gradient(135deg,#f59e0b,#fbbf24);}
.sv{font-size:22px;font-weight:700;}.sl{font-size:10px;opacity:0.9;margin-top:2px;}
.ty{font-size:13px;color:#64748b;margin-top:10px;font-style:italic;}.hd{color:#e02529;font-weight:600;}
.fs{display:flex;justify-content:space-between;align-items:flex-end;margin-top:auto;padding-top:10mm;}
.ci{font-family:monospace;font-size:10px;color:#94a3b8;background:#f1f5f9;padding:6px 14px;border-radius:20px;display:inline-block;}
.cd{font-size:10px;color:#94a3b8;margin-top:5px;}.of{text-align:center;flex:1;font-size:10px;color:#94a3b8;}
.rb{position:absolute;top:25px;left:-35px;width:150px;height:30px;background:linear-gradient(135deg,#e02529,#c41e24);transform:rotate(-45deg);display:flex;align-items:center;justify-content:center;color:#fff;font-size:10px;font-weight:600;box-shadow:0 4px 10px rgba(0,0,0,0.2);}
@media print{html,body{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important;}body{padding:0;background:linear-gradient(135deg,#667eea 0%,#764ba2 50%,#f093fb 100%)!important;}.cert{box-shadow:none;margin:auto;}.ct{-webkit-text-fill-color:#e02529;color:#e02529;}}
</style></head><body><div class="cert">
<div class="dc d1"></div><div class="dc d2"></div><div class="dc d3"></div>
<div class="rb">متدرب متميز</div>
<div class="inner"><div class="hdr"><div><img src="https://fablabsahsa.com/found.png" class="logo"/></div><div class="hc"><div class="on">مؤسسة عبدالمنعم الراشد الإنسانية</div><div class="ct">شهادة إتمام ورشة</div><div class="cs">WORKSHOP CERTIFICATE</div></div><div><img src="https://fablabsahsa.com/fablab.png" class="logo"/></div></div>
<div class="div"></div>
<div class="mc"><div class="pt">تشهد إدارة فاب لاب الأحساء بأن</div><div class="vn">${name}</div>
<div class="at">قد أتم بنجاح الورشة التدريبية <span class="hl">"${workshop.title}"</span>${workshop.presenter ? `<br/>التي قدمها <b>${workshop.presenter}</b>` : ''}
<br/>${workshop.objectives || 'واكتسب المعارف والمهارات المطلوبة'}</div>
<div class="sc">${workshop.totalHours ? `<div class="st"><div class="sv">${workshop.totalHours}</div><div class="sl">ساعة تدريبية</div></div>` : ''}${attendedDays > 0 ? `<div class="st a"><div class="sv">${attendedDays}</div><div class="sl">يوم حضور</div></div>` : ''}${startDateF ? `<div class="st g"><div class="sv">${startDateF}</div><div class="sl">تاريخ البداية</div></div>` : ''}</div>
<div class="ty"><span class="hd">"ومن سلك طريقاً يلتمس فيه علماً سهّل الله له به طريقاً إلى الجنة"</span><br/>شكراً لحضورك وتفاعلك</div></div>
<div class="fs"><div><div class="ci">${certId}</div><div class="cd">${new Date().toLocaleDateString('ar-SA')}</div></div><div class="of">فاب لاب الأحساء — مختبر التصنيع الرقمي<br/>FABLAB Al-Ahsa</div><div style="width:140px;"></div></div>
</div></div></body></html>`;

  // Generate PDF and attach — in the design chosen for the workshop
  // («تصميم الشهادة»), else the classic certificate above.
  try {
    const { generatePdfFromHtml } = require('./pdfGenerator');
    const designed = await require('../controllers/certificateController').workshopCertificate(student, workshop).catch((e) => {
      console.error('Certificate design failed, using the classic one:', e.message);
      return null;
    });
    const pdfBuffer = designed
      ? await generatePdfFromHtml(designed.html, { landscape: designed.landscape })
      : await generatePdfFromHtml(certHtml, { landscape: true });
    msg.attachments = [{
      content: pdfBuffer.toString('base64'),
      filename: `certificate.pdf`,
      type: 'application/pdf',
      disposition: 'attachment'
    }];
  } catch (pdfErr) {
    console.error('PDF generation failed, attaching HTML instead:', pdfErr.message);
    msg.attachments = [{
      content: Buffer.from(certHtml).toString('base64'),
      filename: `certificate.html`,
      type: 'text/html',
      disposition: 'attachment'
    }];
  }

  try {
    await sgMail.send(msg);
    console.log(`✅ Certificate email sent to ${studentEmail}`);
  } catch (error) {
    console.error('❌ Error sending certificate email:', error);
    throw error;
  }
};

// Invitation to the post-workshop survey. The certificate is emailed
// automatically once the survey is submitted (if attendance is enough).
const sendWorkshopSurveyEmail = async (studentEmail, student, workshop, surveyLink) => {
  if (!studentEmail) return;
  if (!process.env.SENDGRID_API_KEY || !process.env.SENDGRID_FROM_EMAIL) {
    throw new Error('Email is not configured');
  }
  const name = `${student.firstName || ''} ${student.lastName || ''}`.trim();
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const msg = {
    to: studentEmail,
    from: { email: process.env.SENDGRID_FROM_EMAIL, name: process.env.SENDGRID_FROM_NAME || 'FABLAB Al-Ahsa' },
    subject: `استبيان ورشة: ${workshop.title} — لاستلام شهادتك | Workshop survey`,
    html: `<div dir="rtl" style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
<div style="background:#1e293b;padding:22px;text-align:center;">
<img src="https://fablabsahsa.com/fablab.png" alt="FabLab" style="height:48px;"/>
<h2 style="color:#fff;margin:10px 0 0;font-size:18px;">شاركنا رأيك في الورشة</h2>
</div>
<div style="padding:24px;color:#334155;font-size:14px;line-height:1.8;">
<p style="margin:0 0 10px;">مرحباً <b>${esc(name)}</b>،</p>
<p style="margin:0 0 10px;">شكراً لحضورك ورشة <b style="color:#EE2329;">"${esc(workshop.title)}"</b>. نرجو تعبئة استبيان قصير (دقيقتان تقريباً) عن تجربتك — <b>تُرسل شهادة إتمام الورشة إلى بريدك تلقائياً بعد تعبئته</b>.</p>
<div style="text-align:center;margin:22px 0;">
<a href="${surveyLink}" style="display:inline-block;background:#EE2329;color:#fff;text-decoration:none;font-weight:700;padding:13px 30px;border-radius:10px;font-size:15px;">تعبئة الاستبيان</a>
</div>
<p style="margin:0;font-size:12px;color:#64748b;">إذا لم يعمل الزر، انسخ الرابط التالي إلى المتصفح:<br/><span dir="ltr" style="word-break:break-all;">${surveyLink}</span></p>
</div>
<div dir="ltr" style="padding:14px 24px;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">
Thank you for attending <b>"${esc(workshop.title)}"</b>. Please fill in a short survey about the workshop — your certificate is emailed automatically once it is submitted: <a href="${surveyLink}">${surveyLink}</a>
</div>
<div style="background:#f8fafc;padding:12px;text-align:center;font-size:10px;color:#94a3b8;">فاب لاب الأحساء — مختبر التصنيع الرقمي | FABLAB Al-Ahsa</div>
</div>`
  };
  await sgMail.send(msg);
  console.log(`✅ Survey email sent to ${studentEmail}`);
};

/**
 * Fire-and-forget: send workshop payment instructions to the
 * customer right after they submit the paid registration form.
 * Shows the bank account (with a copyable IBAN) for bank_transfer,
 * or the mada in-store instructions.
 */
const sendWorkshopPaymentInstructions = async (email, name, workshop, student, { method, bank, mada }) => {
  try {
    if (!process.env.SENDGRID_API_KEY || !process.env.SENDGRID_FROM_EMAIL) return;
    if (!email) return;
    const invoiceNo = student?.invoiceNumber || '—';
    const amount = Number(student?.paymentAmount || workshop?.price || 0).toFixed(2);
    const isBank = method === 'bank_transfer';
    const isMada = method === 'mada';
    const heading = isBank
      ? 'تفاصيل التحويل البنكي — طلبك بانتظار المراجعة'
      : 'الدفع في مقر فاب لاب — طلبك بانتظار المراجعة';
    const bankBlock = isBank && bank ? `
<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px 18px;margin:14px 0">
  <div style="font-size:11.5px;font-weight:800;color:#EE2329;letter-spacing:1.2px">تفاصيل التحويل البنكي</div>
  <table style="width:100%;font-size:13.5px;border-collapse:collapse;margin-top:8px">
    <tr><td style="padding:6px 0;color:#64748b;width:120px">البنك:</td><td style="padding:6px 0;font-weight:700">${bank.bankName || ''}</td></tr>
    <tr><td style="padding:6px 0;color:#64748b">اسم صاحب الحساب:</td><td style="padding:6px 0;font-weight:700">${bank.accountHolder || ''}</td></tr>
    <tr><td style="padding:6px 0;color:#64748b">رقم الآيبان (IBAN):</td><td style="padding:6px 0;font-family:'JetBrains Mono',monospace;font-weight:800;direction:ltr;text-align:right;user-select:all">${bank.iban || ''}</td></tr>
    ${bank.additionalInfo ? `<tr><td colspan="2" style="padding:8px 0;color:#475569;font-size:12.5px">${bank.additionalInfo}</td></tr>` : ''}
  </table>
</div>` : '';
    const madaBlock = isMada && mada ? `
<div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;padding:14px 18px;margin:14px 0">
  <div style="font-size:11.5px;font-weight:800;color:#1d4ed8;letter-spacing:1.2px">💳 ${mada.title || 'الدفع بمدى'}</div>
  <p style="font-size:13.5px;color:#1e3a8a;line-height:1.75;margin:8px 0 0">${mada.instructions || ''}</p>
  ${mada.address ? `<p style="font-size:12.5px;color:#334155;margin:6px 0 0"><b>العنوان:</b> ${mada.address}</p>` : ''}
</div>` : '';

    const msg = {
      to: email,
      from: {
        email: process.env.SENDGRID_FROM_EMAIL,
        name: process.env.SENDGRID_FROM_NAME || 'FABLAB Al-Ahsa'
      },
      subject: `فاتورة ورشة ${workshop?.title || ''} — ${invoiceNo}`,
      html: `<div dir="rtl" style="font-family:'Segoe UI','Cairo',Tahoma,sans-serif;background:#f4f6fb;padding:24px">
<div style="max-width:640px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 6px 24px rgba(15,23,42,0.10)">
  <div style="background:linear-gradient(135deg,#EE2329,#c41e24);color:#fff;padding:22px 26px">
    <div style="font-size:12px;letter-spacing:1.2px;opacity:0.9">FABLAB الأحساء · تسجيل ورشة</div>
    <h1 style="margin:6px 0 0;font-size:20px;font-weight:800">${heading}</h1>
  </div>
  <div style="padding:24px 26px;color:#0f172a;font-size:14px;line-height:1.75">
    <p style="margin:0 0 12px">مرحباً <b>${name || ''}</b>،</p>
    <p style="margin:0 0 14px">
      تم استلام طلب تسجيلك في ورشة <b>${workshop?.title || ''}</b>.
      رقم الفاتورة: <b style="font-family:'JetBrains Mono',monospace;color:#EE2329">${invoiceNo}</b>
      · قيمة الورشة: <b>${amount} ر.س</b>.
    </p>
    ${bankBlock}
    ${madaBlock}
    <p style="margin:14px 0 0;font-size:13px;color:#334155">
      بمجرد التحقق من الدفع من قبل الإدارة، سيصلك بريد تأكيد نهائي مع رابط الفاتورة وبطاقة الحضور.
    </p>
    <p style="margin:14px 0 0;font-size:12.5px;color:#64748b">فريق فاب لاب الأحساء</p>
  </div>
  <div style="background:#f8fafc;padding:12px 24px;font-size:11px;color:#94a3b8;text-align:center">
    فاب لاب الأحساء · مؤسسة عبدالمنعم الراشد الإنسانية
  </div>
</div>
</div>`
    };
    await sgMail.send(msg);
    console.log(`✉️  workshop payment instructions sent to ${email} (${invoiceNo})`);
  } catch (err) {
    console.error(`❌ workshop payment instructions email FAILED for ${email}:`, err?.response?.body || err.message);
  }
};

/**
 * Fire-and-forget: notify the customer that their workshop payment
 * has been verified. Includes the workshop details + a link to the
 * printable invoice.
 */
// Confirmation to a teacher / instructor who registered through an
// education workshop link: workshop, chosen room and their requirements.
const sendEducationTeacherConfirmation = async (teacher, workshop, roomLabel) => {
  if (!teacher || !teacher.email) return;
  if (!process.env.SENDGRID_API_KEY || !process.env.SENDGRID_FROM_EMAIL) {
    throw new Error('Email is not configured');
  }
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmtDate = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
  const fmtTime = (t) => (t ? String(t).slice(0, 5) : '');
  const dates = fmtDate(workshop.startDate) + (workshop.endDate && workshop.endDate !== workshop.startDate ? ` – ${fmtDate(workshop.endDate)}` : '');
  const times = workshop.startTime ? `${fmtTime(workshop.startTime)}${workshop.endTime ? ` – ${fmtTime(workshop.endTime)}` : ''}` : '';
  const row = (k, v) => `<tr><td style="padding:8px 14px;color:#64748b;width:140px;border-bottom:1px solid #e5e7eb">${k}</td><td style="padding:8px 14px;font-weight:700;border-bottom:1px solid #e5e7eb">${v}</td></tr>`;
  const msg = {
    to: teacher.email,
    from: { email: process.env.SENDGRID_FROM_EMAIL, name: process.env.SENDGRID_FROM_NAME || 'FABLAB Al-Ahsa' },
    subject: `تأكيد تسجيلك معلماً/مدرباً في ورشة: ${workshop.title} | Registration confirmed`,
    html: `<div dir="rtl" style="font-family:Arial,sans-serif;max-width:620px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
<div style="background:linear-gradient(135deg,#b91c1c,#EE2329);padding:22px;text-align:center;color:#fff;">
<img src="https://fablabsahsa.com/fablab.png" alt="FabLab" style="height:46px;filter:brightness(0) invert(1);"/>
<h2 style="margin:10px 0 0;font-size:19px;">تم تسجيلك بنجاح ✓</h2>
<p style="margin:4px 0 0;font-size:12px;opacity:.85">معلم / مدرب — ورشة تعليمية</p>
</div>
<div style="padding:22px 24px;color:#334155;font-size:14px;line-height:1.8;">
<p style="margin:0 0 12px;">مرحباً <b>${esc(teacher.fullName)}</b>،</p>
<p style="margin:0 0 14px;">شكراً لتسجيلك في الورشة التعليمية بفاب لاب الأحساء. استلمنا بياناتك ومتطلباتك وسنقوم بتجهيزها قبل موعد الورشة.</p>
<table style="width:100%;font-size:13px;border-collapse:collapse;background:#f8fafc;border-radius:10px;overflow:hidden;margin:0 0 16px">
${row('الورشة', esc(workshop.title))}
${row('التاريخ', `<span dir="ltr">${esc(dates)}</span>`)}
${times ? row('الوقت', `<span dir="ltr">${esc(times)}</span>`) : ''}
${row('القاعة', esc(roomLabel))}
${row('الوظيفة / التخصص', esc(teacher.jobTitle))}
</table>
${teacher.requirements ? `<div style="background:#eff6ff;border-inline-start:3px solid #3b82f6;border-radius:8px;padding:12px 14px;margin:0 0 12px;"><div style="font-weight:700;color:#1d4ed8;margin-bottom:4px;">المتطلبات التي أرسلتها</div><div style="white-space:pre-wrap;color:#1e3a8a;">${esc(teacher.requirements)}</div></div>` : ''}
${teacher.requirementsFileName ? `<p style="margin:0 0 12px;font-size:13px;">📎 الملف المرفق: <b>${esc(teacher.requirementsFileName)}</b></p>` : ''}
<p style="margin:0;font-size:13px;color:#64748b;">لأي تعديل على المتطلبات يرجى التواصل مع فاب لاب الأحساء.</p>
</div>
<div dir="ltr" style="padding:12px 24px;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">You are registered as a teacher/instructor for <b>${esc(workshop.title)}</b> (${esc(dates)}) in <b>${esc(roomLabel)}</b>. We will prepare your requirements before the workshop.</div>
<div style="background:#f8fafc;padding:12px;text-align:center;font-size:10px;color:#94a3b8;">فاب لاب الأحساء — مختبر التصنيع الرقمي | FABLAB Al-Ahsa</div>
</div>`
  };
  await sgMail.send(msg);
  console.log(`✅ Education teacher confirmation sent to ${teacher.email}`);
};

const sendWorkshopPaymentConfirmed = async (email, name, workshop, student) => {
  try {
    if (!process.env.SENDGRID_API_KEY || !process.env.SENDGRID_FROM_EMAIL) return;
    if (!email) return;
    const invoiceNo = student?.invoiceNumber || '—';
    const amount = Number(student?.paymentAmount || workshop?.price || 0).toFixed(2);
    const origin = process.env.PUBLIC_APP_URL
      || (process.env.NODE_ENV === 'production' ? 'https://fablabsahsa.com' : 'http://localhost:3000');
    const invoiceLink = `${origin}/api/workshops/students/${student.studentId}/invoice-html`;

    const msg = {
      to: email,
      from: {
        email: process.env.SENDGRID_FROM_EMAIL,
        name: process.env.SENDGRID_FROM_NAME || 'FABLAB Al-Ahsa'
      },
      subject: `✅ تأكيد الدفع — ${workshop?.title || 'ورشة فاب لاب'}`,
      html: `<div dir="rtl" style="font-family:'Segoe UI','Cairo',Tahoma,sans-serif;background:#f4f6fb;padding:24px">
<div style="max-width:640px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 6px 24px rgba(15,23,42,0.10)">
  <div style="background:linear-gradient(135deg,#16a34a,#065f46);color:#fff;padding:26px 28px;text-align:center">
    <div style="font-size:44px;line-height:1;margin-bottom:6px">✅</div>
    <div style="font-size:12px;letter-spacing:1.2px;opacity:0.9">FABLAB الأحساء · تأكيد الدفع</div>
    <h1 style="margin:8px 0 0;font-size:22px;font-weight:800">تم تأكيد دفعتك — أهلاً بك في الورشة</h1>
  </div>
  <div style="padding:24px 28px;color:#0f172a;font-size:14px;line-height:1.75">
    <p style="margin:0 0 12px">مرحباً <b>${name || ''}</b>،</p>
    <p style="margin:0 0 14px">تم تأكيد استلام دفعتك بنجاح. تسجيلك الآن مفعّل في ورشة <b>${workshop?.title || ''}</b>.</p>
    <table style="width:100%;background:#f8fafc;border-radius:10px;font-size:13.5px;margin:10px 0 16px">
      <tr><td style="padding:10px 14px;color:#64748b;width:150px">رقم الفاتورة:</td><td style="padding:10px 14px;font-weight:800;color:#16a34a;font-family:'JetBrains Mono',monospace">${invoiceNo}</td></tr>
      <tr><td style="padding:10px 14px;color:#64748b">الورشة:</td><td style="padding:10px 14px;font-weight:700">${workshop?.title || ''}</td></tr>
      ${workshop?.startDate ? `<tr><td style="padding:10px 14px;color:#64748b">تاريخ البدء:</td><td style="padding:10px 14px;font-weight:700" dir="ltr">${workshop.startDate}${workshop.endDate ? ` → ${workshop.endDate}` : ''}</td></tr>` : ''}
      <tr><td style="padding:10px 14px;color:#64748b">قيمة الدفع:</td><td style="padding:10px 14px;font-weight:800">${amount} ر.س</td></tr>
    </table>
    <div style="text-align:center;margin:22px 0">
      <a href="${invoiceLink}" style="display:inline-block;background:#EE2329;color:#fff;padding:12px 28px;border-radius:8px;text-decoration:none;font-weight:800">📄 عرض الفاتورة / طباعة PDF</a>
    </div>
    <p style="margin:18px 0 0;font-size:12.5px;color:#64748b">
      نتطلع لرؤيتك في الورشة.<br>فريق فاب لاب الأحساء
    </p>
  </div>
  <div style="background:#f8fafc;padding:12px 24px;font-size:11px;color:#94a3b8;text-align:center">
    فاب لاب الأحساء · مؤسسة عبدالمنعم الراشد الإنسانية
  </div>
</div>
</div>`
    };
    await sgMail.send(msg);
    console.log(`✉️  workshop payment confirmed email sent to ${email} (${invoiceNo})`);
  } catch (err) {
    console.error(`❌ workshop payment confirmed email FAILED for ${email}:`, err?.response?.body || err.message);
  }
};

/**
 * Fire-and-forget: notify the assigning manager when the employee
 * updates the status of a task the manager gave them. Never throws.
 */
const sendTaskStatusChangedEmail = async ({
  managerEmail,
  managerName,
  employeeName,
  taskTitle,
  previousStatus,
  newStatus,
  dueDate,
  dueDateEnd
}) => {
  try {
    if (!process.env.SENDGRID_API_KEY || !process.env.SENDGRID_FROM_EMAIL) return;
    if (!managerEmail) return;

    const statusLabel = {
      pending:        { ar: 'قيد الانتظار', color: '#f59e0b' },
      in_progress:    { ar: 'قيد التنفيذ',  color: '#2563eb' },
      completed:      { ar: 'مكتمل',        color: '#16a34a' },
      uncompleted:    { ar: 'غير مكتمل',    color: '#dc2626' },
      cancelled:      { ar: 'ملغى',         color: '#64748b' },
      pending_review: { ar: 'بانتظار المراجعة', color: '#7c3aed' }
    };
    const prev = statusLabel[previousStatus] || { ar: previousStatus, color: '#64748b' };
    const next = statusLabel[newStatus] || { ar: newStatus, color: '#64748b' };
    const dueRange = dueDateEnd && dueDateEnd !== dueDate
      ? `${dueDate} → ${dueDateEnd}`
      : dueDate;

    const msg = {
      to: managerEmail,
      from: {
        email: process.env.SENDGRID_FROM_EMAIL,
        name: process.env.SENDGRID_FROM_NAME || 'FABLAB Al-Ahsa'
      },
      subject: `📋 تحديث حالة مهمة — ${employeeName}: ${next.ar}`,
      html: `
<div dir="rtl" style="font-family:'Segoe UI',Tahoma,Arial,sans-serif;max-width:640px;margin:0 auto;background:#f4f6fb;padding:24px">
  <div style="background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 6px 24px rgba(15,23,42,0.10)">
    <div style="background:linear-gradient(135deg,${next.color},#0f172a);color:#fff;padding:22px 26px">
      <div style="font-size:12px;letter-spacing:1.2px;opacity:0.85">FABLAB الأحساء · تحديث حالة</div>
      <h1 style="margin:6px 0 0;font-size:20px;font-weight:800">📋 تحديث حالة مهمة موظف</h1>
    </div>
    <div style="padding:22px 26px;color:#0f172a;font-size:14px;line-height:1.75">
      <p style="margin:0 0 14px">مرحباً <strong>${managerName || ''}</strong>،</p>
      <p style="margin:0 0 14px">
        قام الموظف <strong>${employeeName}</strong> بتحديث حالة إحدى المهام التي أسندتها له.
      </p>
      <div style="background:#f8fafc;border-inline-start:4px solid ${next.color};padding:14px 18px;border-radius:8px;margin:14px 0">
        <div style="font-size:16px;font-weight:800;color:#0f172a;margin-bottom:6px">${taskTitle}</div>
        ${dueRange ? `<div style="font-size:12.5px;color:#64748b;direction:ltr;text-align:right">📅 ${dueRange}</div>` : ''}
      </div>
      <table style="width:100%;font-size:13px;border-collapse:collapse;margin:6px 0 14px">
        <tr>
          <td style="padding:8px 0;color:#64748b;width:150px">الحالة السابقة:</td>
          <td style="padding:8px 0;font-weight:700;color:${prev.color}">${prev.ar}</td>
        </tr>
        <tr>
          <td style="padding:8px 0;color:#64748b">الحالة الجديدة:</td>
          <td style="padding:8px 0;font-weight:800;color:${next.color}">${next.ar}</td>
        </tr>
      </table>
      <p style="margin:14px 0 0;color:#64748b;font-size:12.5px">
        فريق فاب لاب الأحساء
      </p>
    </div>
    <div style="background:#f8fafc;padding:12px 24px;font-size:11px;color:#94a3b8;text-align:center">
      فاب لاب الأحساء · مؤسسة عبدالمنعم الراشد الإنسانية
    </div>
  </div>
</div>`
    };

    await sgMail.send(msg);
    console.log(`✉️  Task status change email sent to ${managerEmail} (${previousStatus} → ${newStatus})`);
  } catch (err) {
    console.error(`❌ Task status change email failed for ${managerEmail}:`, err?.response?.body || err.message);
  }
};

/**
 * Fire-and-forget: notify an employee that they earned a weekly
 * activity credit (cat9_c1 — متابعة المنصة والجدول اليومي). Called
 * whenever processWeeklyCredits/getMyWeeklyStats mints a "Weekly
 * Dashboard Activity" Rating. Never throws — a mail failure must not
 * block the credit being awarded.
 */
const sendWeeklyActivityCreditEmail = async ({
  employeeEmail,
  employeeName,
  hoursOnDashboard,
  targetHours,
  weekStart,
  weekEnd,
  totalCredits
}) => {
  try {
    if (!process.env.SENDGRID_API_KEY || !process.env.SENDGRID_FROM_EMAIL) return;
    if (!employeeEmail) return;

    const brand = '#16a34a';
    const period = `${weekStart} → ${weekEnd}`;
    const msg = {
      to: employeeEmail,
      from: {
        email: process.env.SENDGRID_FROM_EMAIL,
        name: process.env.SENDGRID_FROM_NAME || 'FABLAB Al-Ahsa'
      },
      subject: `🎯 حصلت على نقطة أسبوعية — متابعة المنصة والجدول اليومي`,
      html: `
<div dir="rtl" style="font-family:'Segoe UI',Tahoma,Arial,sans-serif;max-width:640px;margin:0 auto;background:#f4f6fb;padding:24px">
  <div style="background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 6px 24px rgba(15,23,42,0.10)">
    <div style="background:linear-gradient(135deg,${brand},#065f46);color:#fff;padding:26px 28px;text-align:center">
      <div style="font-size:44px;line-height:1;margin-bottom:6px">🎯</div>
      <div style="font-size:12px;letter-spacing:1.2px;opacity:0.9">FABLAB الأحساء · تقييم الأداء</div>
      <h1 style="margin:8px 0 0;font-size:22px;font-weight:800">حصلت على نقطة أسبوعية جديدة</h1>
    </div>
    <div style="padding:26px 28px;color:#0f172a;font-size:14px;line-height:1.75">
      <p style="margin:0 0 14px">مرحباً <strong>${employeeName || ''}</strong>،</p>
      <p style="margin:0 0 14px">
        تم منحك <strong style="color:${brand}">نقطة واحدة (+1)</strong> على معيار
        <strong>«متابعة المنصة والجدول اليومي»</strong> لأنك تجاوزت الحد الأسبوعي
        المطلوب من الوقت على لوحة الموظف.
      </p>
      <table style="width:100%;font-size:13px;border-collapse:collapse;background:#f8fafc;border-radius:10px;overflow:hidden;margin:14px 0">
        <tr>
          <td style="padding:10px 14px;color:#64748b;width:150px">الأسبوع:</td>
          <td style="padding:10px 14px;font-weight:700;direction:ltr;text-align:right">${period}</td>
        </tr>
        <tr>
          <td style="padding:10px 14px;color:#64748b">وقتك على اللوحة:</td>
          <td style="padding:10px 14px;font-weight:800;color:${brand}">${hoursOnDashboard} ساعة</td>
        </tr>
        <tr>
          <td style="padding:10px 14px;color:#64748b">الحد الأسبوعي المطلوب:</td>
          <td style="padding:10px 14px;font-weight:700">${targetHours} ساعة</td>
        </tr>
        ${totalCredits ? `
        <tr>
          <td style="padding:10px 14px;color:#64748b">إجمالي النقاط المكتسبة:</td>
          <td style="padding:10px 14px;font-weight:800;color:${brand}">${totalCredits}</td>
        </tr>` : ''}
      </table>
      <p style="margin:16px 0 0;color:#64748b;font-size:12.5px">
        استمر بالمحافظة على نشاطك الأسبوعي على المنصة لتحصيل المزيد من النقاط في هذا المعيار.<br>
        فريق فاب لاب الأحساء
      </p>
    </div>
    <div style="background:#f8fafc;padding:12px 24px;font-size:11px;color:#94a3b8;text-align:center">
      فاب لاب الأحساء · مؤسسة عبدالمنعم الراشد الإنسانية
    </div>
  </div>
</div>`
    };

    await sgMail.send(msg);
    console.log(`✉️  Weekly activity credit email sent to ${employeeEmail}`);
  } catch (err) {
    console.error(`❌ Weekly activity credit email failed for ${employeeEmail}:`, err?.response?.body || err.message);
  }
};

module.exports = {
  sendRegistrationConfirmation,
  translateSection,
  sendEngineerNotification,
  sendStatusUpdateEmail,
  describeEmailError,
  sendCustomEmail,
  sendTaskRatingEmail,
  sendTaskReminderEmail,
  sendCourseInactivityWarning,
  sendWorkshopRegistrationEmail,
  sendAttendanceIdEmail,
  sendWorkshopCustomEmail,
  generateAttendanceIdHtml,
  sendCertificateEmail,
  sendWorkshopSurveyEmail,
  sendWeeklyActivityCreditEmail,
  sendTaskStatusChangedEmail,
  sendWorkshopPaymentInstructions,
  sendWorkshopPaymentConfirmed,
  sendEducationTeacherConfirmation
};

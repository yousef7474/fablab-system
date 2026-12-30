// GET /admin/tab-counts — the numbers beside the admin dashboard's tabs:
// what is still open / waiting for the admin in each, counted with the
// same filters as the tab's own panel (its «pending / new» filter), so the
// number matches what the admin finds inside. Queues of open work are not
// cut by the platform year (utils/platformYear.js). Tabs that are rosters,
// calendars or settings have no number.
const { Op } = require('sequelize');
const m = require('../models');
const { riyadhToday } = require('../utils/platformYear');

const safe = (p) => Promise.resolve(p).catch((e) => { console.error('tab-counts:', e.message); return 0; });
const count = (Model, where) => (Model ? safe(Model.count({ where })) : Promise.resolve(0));

exports.getTabCounts = async (req, res) => {
  try {
    const today = riyadhToday();
    const now = Date.now();
    const engineer = await safe(require('./consultationController').consultant());
    const [
      registrations, education, workshops, workspaces, overtime, visits, projectSupport,
      store, print3d, meetings, consultations, payments, mediaDesign, custody, borrowing,
      talentNew, internshipNew, messagesUnread, storiesPending
    ] = await Promise.all([
      // التسجيلات — the «قيد المراجعة» filter
      count(m.Registration, { status: 'pending' }),
      // التعليم — requests waiting for a decision
      count(m.Education, { status: 'pending' }),
      // الورش — the «النشطة» pill (upcoming or running), with the statuses the
      // list recalculates from the dates when it loads
      count(m.Workshop, {
        isActive: true, isEducation: { [Op.not]: true },
        [Op.or]: [
          { status: { [Op.in]: ['upcoming', 'in_progress'] }, [Op.or]: [{ endDate: null }, { endDate: { [Op.gte]: today } }] },
          { status: 'completed', startDate: { [Op.gt]: today } }
        ]
      }),
      // مساحات العمل — workspace requests waiting for a decision
      count(m.WorkspaceRequest, { status: 'pending' }),
      // الساعات الإضافية — drafts to send and rejected ones to fix
      count(m.OvertimeRequest, { approvalStatus: { [Op.in]: ['draft', 'rejected'] } }),
      // زيارات فاب لاب — drafts to send to the manager + approved visits whose
      // visitor has not been told yet
      count(m.FablabVisit, { [Op.or]: [{ approvalStatus: 'draft' }, { approvalStatus: 'approved', visitorDecision: 'pending' }] }),
      // طلبات دعم المشاريع — with a consultation engineer, the admin confirms
      // what he reviewed; without one, everything still open
      count(m.ProjectSupportRequest, { approvalStatus: { [Op.in]: engineer ? ['review'] : ['draft', 'pending', 'review'] } }),
      // المتجر — new orders
      count(m.StoreOrder, { status: 'pending' }),
      // الطباعة ثلاثية الأبعاد — waiting for a quote, or accepted and ready to print
      count(m.Print3DRequest, { status: { [Op.in]: ['submitted', 'accepted'] } }),
      // الاجتماعات الأونلاين — to come or on now (the «القادمة» view)
      m.OnlineMeeting ? safe(m.OnlineMeeting.findAll({
        where: { status: { [Op.ne]: 'cancelled' }, endedAt: null, startsAt: { [Op.gt]: new Date(now - 24 * 3600e3) } },
        attributes: ['startsAt', 'durationMin'], raw: true
      }).then(rows => rows.filter(x => new Date(x.startsAt).getTime() + (x.durationMin || 60) * 60e3 > now).length)) : 0,
      // استشارات براءات الاختراع — new bookings
      count(m.Consultation, { status: 'pending' }),
      // صفحات الدفع — payments waiting for verification
      count(m.PaymentSubmission, { status: 'pending' }),
      // طلبات التصميم — new + waiting for the admin's check
      count(m.MediaRequest, { [Op.or]: [{ status: 'intake' }, { status: 'design', forwardedAt: null }, { status: 'admin_check' }] }),
      // العهد — entries and exits waiting for confirmation
      count(m.CustodyRecord, { status: { [Op.in]: ['entry_pending', 'exit_pending'] } }),
      // الاستعارة — waiting for the hand-over + overdue returns
      safe(require('./borrowingController').counts().then(c => c.admin + c.overdue)),
      // الموقع الإلكتروني — the same numbers as its own section badges
      count(m.TalentApplication, { status: 'new' }),
      count(m.InternshipApplication, { status: 'new' }),
      count(m.SiteContactMessage, { isRead: false }),
      count(m.SiteStory, { status: 'pending' })
    ]);
    res.json({
      registrations, education, workshops, workspaces, overtime,
      'fablab-visits': visits, 'project-support': projectSupport,
      store, print3d, 'online-meetings': meetings, consultations,
      'payment-pages': payments, 'media-design': mediaDesign, custody, borrowing,
      site: talentNew + internshipNew + messagesUnread + storiesPending
    });
  } catch (error) {
    console.error('getTabCounts:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

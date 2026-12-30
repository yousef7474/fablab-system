// النقاط التلقائية — one point to the section head, with its reason, when
// the manager confirms a completion:
//   • a product executed (طلب إنشاء منتج) — the manager accepted its delivery;
//   • a project assigned to them by the management (دعم تنفيذ المشاريع) —
//     executed and documented, then approved as a success story or closed
//     after the outcome was delivered.
// One point per item: Rating.sourceKey is unique ('product:<id>',
// 'project:<id>'). Leaving the completed state (returned for more work,
// reopened) takes the point back, so it always follows the current state —
// a second completion gives it again, never twice.
const { Rating } = require('../models');

const today = () => new Date().toISOString().slice(0, 10);

const award = async ({ key, employeeId, criteria, notes, by = null }) => {
  if (!key || !employeeId) return false;
  try {
    const [, created] = await Rating.findOrCreate({
      where: { sourceKey: key },
      defaults: { employeeId, createdById: by, type: 'award', points: 1, criteria, notes, ratingDate: today(), sourceKey: key }
    });
    return created;
  } catch (e) {
    console.error('autoPoints.award', key, e.message);
    return false;
  }
};

const revoke = async (key) => {
  if (!key) return 0;
  try { return await Rating.destroy({ where: { sourceKey: key } }); } catch (e) {
    console.error('autoPoints.revoke', key, e.message);
    return 0;
  }
};

const productKey = (requestId) => `product:${requestId}`;
const projectKey = (requestId) => `project:${requestId}`;

// The manager accepted the product's delivery.
const awardProduct = ({ ex, title, number, by }) => award({
  key: productKey(ex.requestId),
  employeeId: ex.employeeId,
  by,
  criteria: 'إتمام تنفيذ منتج',
  notes: `نقطة تلقائية: اعتمد المدير إنجاز المنتج «${title || 'منتج'}»${number ? ` (${number})` : ''}`
});

// The assigned project was executed: success story, or closed after delivery.
const awardProject = ({ r, title, number, by, success }) => award({
  key: projectKey(r.requestId),
  employeeId: r.followEmployeeId,
  by,
  criteria: 'إتمام تنفيذ مشروع مسند',
  notes: `نقطة تلقائية: اكتمل تنفيذ المشروع «${title || 'مشروع'}»${number ? ` (${number})` : ''}${success ? ' واعتمده المدير قصة نجاح' : ' وسلّم نتائجه'}`
});

module.exports = {
  award, revoke, productKey, projectKey, awardProduct, awardProject,
  revokeProduct: (requestId) => revoke(productKey(requestId)),
  revokeProject: (requestId) => revoke(projectKey(requestId))
};

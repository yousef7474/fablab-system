const jwt = require('jsonwebtoken');
const { Employee } = require('../models');
const authMiddleware = require('./auth');
const { requireManager } = require('./roleMiddleware');
const { isPrint3dStaff } = require('../utils/print3dStaff');

// 3D printing routes: an admin token (as before), or the token of an
// employee on the 3D printing staff list (utils/print3dStaff.js), who then
// manages the service from the employee board.
const print3dAuth = async (req, res, next) => {
  const token = req.header('Authorization')?.replace('Bearer ', '') || req.query.token;
  if (!token) return res.status(401).json({ message: 'No token, authorization denied' });
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ message: 'Token is not valid' });
  }
  if (decoded.adminId) return authMiddleware(req, res, next);
  if (!decoded.employeeId) return res.status(401).json({ message: 'Invalid token type' });
  const employee = await Employee.findByPk(decoded.employeeId);
  if (!employee || !employee.isActive) return res.status(401).json({ message: 'Employee not found or inactive' });
  // 403 (not 401): a 401 would sign the employee out of their board.
  if (!(await isPrint3dStaff(employee))) {
    return res.status(403).json({ message: 'No access to the 3D printing service', messageAr: 'ليست لديك صلاحية خدمة الطباعة ثلاثية الأبعاد' });
  }
  req.employee = employee;
  req.print3dStaff = true;
  return next();
};

// Manager-only admin actions are open to the 3D printing staff too.
const managerOrPrint3dStaff = (req, res, next) => (req.print3dStaff ? next() : requireManager(req, res, next));

// Admin-only (e.g. choosing who the staff are) — never the staff themselves.
const adminManagerOnly = (req, res, next) => (req.print3dStaff
  ? res.status(403).json({ message: 'Admins only', messageAr: 'للإدارة فقط' })
  : requireManager(req, res, next));

// The staff act on a print request only once the manager assigned it to
// them («الاعتمادات والطلبات ← المتجر والطباعة») — they see it once it is
// assigned, and price it / move it on once they accepted it. Admins and
// managers are not limited. (The assigned employee normally works from the
// assignment card: routes/serviceAssignmentRoutes.js.)
const NOT_YOURS = 'لم يُسنده المدير إليك — تُسعَّر الطباعة وتُنفَّذ بعد إسنادها لك من صفحة المدير';
const assignedPrint = (level = 'act') => async (req, res, next) => {
  if (!req.print3dStaff) return next();
  try {
    const { ServiceAssignment } = require('../models');
    const id = String(req.params.id || '');
    const a = /^[0-9a-f-]{36}$/i.test(id)
      ? await ServiceAssignment.findOne({ where: { kind: 'print3d', refId: id, employeeId: req.employee.employeeId }, attributes: ['status'] })
      : null;
    const allowed = level === 'view' ? ['awaiting', 'accepted', 'done'] : ['accepted', 'done'];
    if (a && allowed.includes(a.status)) return next();
    return res.status(403).json({
      message: 'This print request is not assigned to you', code: 'NOT_ASSIGNED',
      messageAr: !a ? NOT_YOURS : a.status === 'awaiting' ? 'اقبل الطلب أولًا من خانة «الطباعة ثلاثية الأبعاد»' : 'رفضتَ هذا الطلب — بانتظار المدير'
    });
  } catch (err) {
    console.error('print3d assignedPrint:', err);
    return res.status(500).json({ message: 'Server error' });
  }
};

// The list, for the staff: only what was assigned to them.
const assignedListScope = async (req, res, next) => {
  if (!req.print3dStaff) return next();
  try {
    const { ServiceAssignment } = require('../models');
    const rows = await ServiceAssignment.findAll({ where: { kind: 'print3d', employeeId: req.employee.employeeId, status: ['awaiting', 'accepted', 'done'] }, attributes: ['refId'] });
    req.print3dOnlyIds = rows.map(r => r.refId);
    return next();
  } catch (err) {
    console.error('print3d assignedListScope:', err);
    return res.status(500).json({ message: 'Server error' });
  }
};

module.exports = { print3dAuth, managerOrPrint3dStaff, adminManagerOnly, assignedPrint, assignedListScope };

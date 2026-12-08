const jwt = require('jsonwebtoken');
const { Employee, Admin } = require('../models');

// «المحادثات» is shared by employees (the project manager is one of them)
// and the manager's dashboard: either token works. Sets req.chat =
// { id, kind: 'employee' | 'manager', name }.
const MANAGER_ROLES = ['manager', 'admin'];

const chatAuth = async (req, res, next) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');
    if (!token) return res.status(401).json({ message: 'No token, authorization denied' });
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (decoded.employeeId) {
      const e = await Employee.findByPk(decoded.employeeId);
      if (!e || !e.isActive) return res.status(401).json({ message: 'Employee not found or inactive' });
      req.employee = e;
      req.chat = { id: e.employeeId, kind: 'employee', name: e.name };
      return next();
    }
    if (decoded.adminId) {
      const a = await Admin.findByPk(decoded.adminId);
      if (!a || !a.isActive || !MANAGER_ROLES.includes(a.role)) return res.status(401).json({ message: 'Admin not found or inactive' });
      req.admin = a;
      req.chat = { id: a.adminId, kind: 'manager', name: a.fullName || a.username };
      return next();
    }
    return res.status(401).json({ message: 'Invalid token type' });
  } catch (error) {
    return res.status(401).json({ message: 'Token is not valid' });
  }
};

chatAuth.MANAGER_ROLES = MANAGER_ROLES;
module.exports = chatAuth;

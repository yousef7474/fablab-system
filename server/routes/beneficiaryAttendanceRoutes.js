const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/beneficiaryAttendanceController');
const authMiddleware = require('../middleware/auth');
const { requireManager } = require('../middleware/roleMiddleware');

// Unified attendance station — beneficiary card scans (staff-side only).
router.use(authMiddleware);
router.post('/attendance/scan', ctrl.scanAttendance);
router.get('/attendance/today', ctrl.todayAttendance);
router.delete('/attendance/today', requireManager, ctrl.clearTodayAttendance);

module.exports = router;

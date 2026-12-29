const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/fablabVisitController');
const { requirePM } = require('../controllers/reviewFlow');
const employeeAuth = require('../middleware/employeeAuth');

// «جدول الزيارات» of the project manager: every visit slot in a range
// (?from=YYYY-MM-DD&to=YYYY-MM-DD) with who is responsible for it and the
// visit that booked it, if any. The manager reads the same list from
// GET /api/fablab-visits/slots.
router.get('/pm', employeeAuth, requirePM, ctrl.listSlots);

module.exports = router;

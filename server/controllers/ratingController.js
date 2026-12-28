const { Rating, Employee, Admin } = require('../models');
const { Op } = require('sequelize');

// Get all ratings with optional filters and net points calculation
exports.getAllRatings = async (req, res) => {
  try {
    const { employeeId, startDate, endDate } = req.query;

    const where = {};

    if (employeeId) {
      where.employeeId = employeeId;
    }

    if (startDate && endDate) {
      where.ratingDate = {
        [Op.between]: [startDate, endDate]
      };
    } else if (startDate) {
      where.ratingDate = {
        [Op.gte]: startDate
      };
    } else if (endDate) {
      where.ratingDate = {
        [Op.lte]: endDate
      };
    }

    const ratings = await Rating.findAll({
      where,
      include: [
        { model: Employee, as: 'employee', attributes: ['employeeId', 'name', 'email', 'section'] },
        { model: Admin, as: 'ratedBy', attributes: ['adminId', 'fullName', 'email'] }
      ],
      order: [['ratingDate', 'DESC'], ['createdAt', 'DESC']]
    });

    // Calculate net points per employee — without a date range, over the
    // platform's active year (from zero when the manager starts a new year).
    const PY = require('../utils/platformYear');
    const AY = await PY.activeRange();
    const counted = startDate || endDate ? ratings : ratings.filter(r => PY.within(r.ratingDate, AY));
    const employeeNetPoints = {};
    counted.forEach(r => {
      const empId = r.employeeId;
      if (!employeeNetPoints[empId]) {
        employeeNetPoints[empId] = { awards: 0, deductions: 0, net: 0, name: r.employee?.name };
      }
      if (r.points === 1) {
        if (r.type === 'deduction') {
          employeeNetPoints[empId].deductions += 1;
          employeeNetPoints[empId].net -= 1;
        } else {
          employeeNetPoints[empId].awards += 1;
          employeeNetPoints[empId].net += 1;
        }
      }
    });

    res.json({ ratings, employeeNetPoints, year: startDate || endDate ? null : AY.year });
  } catch (error) {
    console.error('Error fetching ratings:', error);
    res.status(500).json({ message: 'Error fetching ratings', error: error.message });
  }
};

// Get ratings for a specific employee
exports.getEmployeeRatings = async (req, res) => {
  try {
    const { employeeId } = req.params;
    const { startDate, endDate } = req.query;

    const where = { employeeId };

    if (startDate && endDate) {
      where.ratingDate = {
        [Op.between]: [startDate, endDate]
      };
    }

    const ratings = await Rating.findAll({
      where,
      include: [
        { model: Admin, as: 'ratedBy', attributes: ['adminId', 'fullName', 'email'] }
      ],
      order: [['ratingDate', 'DESC']]
    });

    // Calculate summary
    const totalPoints = ratings.reduce((sum, r) => sum + r.points, 0);
    const averagePoints = ratings.length > 0 ? Math.round(totalPoints / ratings.length) : 0;

    res.json({
      ratings,
      summary: {
        totalRatings: ratings.length,
        totalPoints,
        averagePoints
      }
    });
  } catch (error) {
    console.error('Error fetching employee ratings:', error);
    res.status(500).json({ message: 'Error fetching employee ratings', error: error.message });
  }
};

// Export ratings as CSV
exports.exportRatings = async (req, res) => {
  try {
    const { employeeId, startDate, endDate } = req.query;

    const where = {};

    if (employeeId && employeeId !== 'all') {
      where.employeeId = employeeId;
    }

    if (startDate && endDate) {
      where.ratingDate = {
        [Op.between]: [startDate, endDate]
      };
    } else if (startDate) {
      where.ratingDate = {
        [Op.gte]: startDate
      };
    } else if (endDate) {
      where.ratingDate = {
        [Op.lte]: endDate
      };
    }

    const ratings = await Rating.findAll({
      where,
      include: [
        { model: Employee, as: 'employee', attributes: ['employeeId', 'name', 'email', 'section'] },
        { model: Admin, as: 'ratedBy', attributes: ['adminId', 'fullName', 'email'] }
      ],
      order: [['ratingDate', 'DESC'], ['createdAt', 'DESC']]
    });

    // Calculate net points per employee
    const employeeNetPoints = {};
    ratings.forEach(r => {
      const empId = r.employeeId;
      if (!employeeNetPoints[empId]) {
        employeeNetPoints[empId] = {
          awards: 0,
          deductions: 0,
          net: 0,
          name: r.employee?.name,
          email: r.employee?.email,
          section: r.employee?.section
        };
      }
      if (r.points === 1) {
        if (r.type === 'deduction') {
          employeeNetPoints[empId].deductions += 1;
          employeeNetPoints[empId].net -= 1;
        } else {
          employeeNetPoints[empId].awards += 1;
          employeeNetPoints[empId].net += 1;
        }
      }
    });

    // Create CSV content
    const headers = ['Rating Date', 'Employee Name', 'Employee Email', 'Section', 'Type', 'Points', 'Criteria', 'Notes', 'Rated By'];
    const rows = ratings.map(r => [
      r.ratingDate,
      r.employee?.name || 'N/A',
      r.employee?.email || 'N/A',
      r.employee?.section || 'N/A',
      r.type || 'award',
      r.type === 'deduction' ? `-${r.points}` : `+${r.points}`,
      r.criteria || '',
      r.notes ? r.notes.replace(/"/g, '""') : '',
      r.ratedBy?.fullName || 'N/A'
    ]);

    // Add empty row and summary section
    const summaryRows = [
      [],
      ['--- NET POINTS SUMMARY ---'],
      ['Employee Name', 'Email', 'Section', 'Awards', 'Deductions', 'Net Points'],
      ...Object.values(employeeNetPoints).map(emp => [
        emp.name || 'N/A',
        emp.email || 'N/A',
        emp.section || 'N/A',
        emp.awards,
        emp.deductions,
        emp.net
      ])
    ];

    const csvContent = [
      headers.join(','),
      ...rows.map(row => row.map(cell => `"${cell}"`).join(',')),
      ...summaryRows.map(row => row.map(cell => `"${cell}"`).join(','))
    ].join('\n');

    // Add BOM for Excel UTF-8 compatibility
    const bom = '\uFEFF';

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="employee_ratings_${new Date().toISOString().split('T')[0]}.csv"`);
    res.send(bom + csvContent);
  } catch (error) {
    console.error('Error exporting ratings:', error);
    res.status(500).json({ message: 'Error exporting ratings', error: error.message });
  }
};

// Create new rating
exports.createRating = async (req, res) => {
  try {
    const { employeeId, points, criteria, notes, ratingDate, type } = req.body;

    // Debug logging
    console.log('Creating rating - Request body:', req.body);
    console.log('Creating rating - Admin:', req.admin?.adminId);

    if (!req.admin || !req.admin.adminId) {
      return res.status(401).json({ message: 'Admin authentication required' });
    }

    const createdById = req.admin.adminId;

    if (!employeeId || points === undefined) {
      return res.status(400).json({ message: 'Employee ID and points are required' });
    }

    // Verify employee exists
    const employee = await Employee.findByPk(employeeId);
    if (!employee) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    console.log('Creating rating for employee:', employee.name, 'Points:', points);

    const rating = await Rating.create({
      employeeId,
      createdById,
      type: type || 'award',
      points: parseInt(points, 10),
      criteria: criteria || null,
      notes: notes || null,
      ratingDate: ratingDate || new Date().toISOString().split('T')[0]
    });

    // Fetch with associations
    const createdRating = await Rating.findByPk(rating.ratingId, {
      include: [
        { model: Employee, as: 'employee', attributes: ['employeeId', 'name', 'email', 'section'] },
        { model: Admin, as: 'ratedBy', attributes: ['adminId', 'fullName', 'email'] }
      ]
    });

    res.status(201).json(createdRating);
  } catch (error) {
    console.error('Error creating rating:', error);
    console.error('Error details:', error.name, error.parent?.message || error.message);
    res.status(500).json({
      message: 'Error creating rating',
      error: error.message,
      details: error.name === 'SequelizeDatabaseError' ? 'Database table may not exist. Please restart the server.' : undefined
    });
  }
};

// Update rating
exports.updateRating = async (req, res) => {
  try {
    const { id } = req.params;
    const { points, criteria, notes, ratingDate } = req.body;

    const rating = await Rating.findByPk(id);
    if (!rating) {
      return res.status(404).json({ message: 'Rating not found' });
    }

    await rating.update({
      points: points !== undefined ? points : rating.points,
      criteria: criteria !== undefined ? criteria : rating.criteria,
      notes: notes !== undefined ? notes : rating.notes,
      ratingDate: ratingDate || rating.ratingDate
    });

    // Fetch with associations
    const updatedRating = await Rating.findByPk(id, {
      include: [
        { model: Employee, as: 'employee', attributes: ['employeeId', 'name', 'email', 'section'] },
        { model: Admin, as: 'ratedBy', attributes: ['adminId', 'fullName', 'email'] }
      ]
    });

    res.json(updatedRating);
  } catch (error) {
    console.error('Error updating rating:', error);
    res.status(500).json({ message: 'Error updating rating', error: error.message });
  }
};

// Delete rating
exports.deleteRating = async (req, res) => {
  try {
    const { id } = req.params;

    const rating = await Rating.findByPk(id);
    if (!rating) {
      return res.status(404).json({ message: 'Rating not found' });
    }

    await rating.destroy();

    res.json({ message: 'Rating deleted successfully' });
  } catch (error) {
    console.error('Error deleting rating:', error);
    res.status(500).json({ message: 'Error deleting rating', error: error.message });
  }
};

module.exports = exports;

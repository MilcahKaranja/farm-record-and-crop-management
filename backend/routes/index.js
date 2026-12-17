'use strict';
/**
 * REST API routes. Everything except register/login requires a valid session.
 * Farm-record routes also pass through resolveWorkspace and a role check (middleware/access.js).
 */
const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { rateLimit } = require('../middleware/security');
const { resolveWorkspace, allow, requireRole, STAFF_ROLES } = require('../middleware/access');
const auth = require('../controllers/authController');
const farms = require('../controllers/farmsController');
const seasons = require('../controllers/seasonsController');
const crops = require('../controllers/cropsController');
const activities = require('../controllers/activitiesController');
const inputs = require('../controllers/inputsController');
const expenses = require('../controllers/expensesController');
const harvests = require('../controllers/harvestsController');
const dashboard = require('../controllers/dashboardController');
const reports = require('../controllers/reportsController');
const access = require('../controllers/accessController');
const advice = require('../controllers/adviceController');
const staff = require('../controllers/staffController');
const production = require('../services/productionService');

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.AUTH_RATE_LIMIT) || 30,
  message: 'Too many attempts. Please wait 15 minutes and try again.',
});

router.get('/health', (_req, res) => res.json({ success: true, data: { status: 'ok' } }));

// Authentication
router.post('/auth/register', authLimiter, auth.register);
router.post('/auth/login', authLimiter, auth.login);
router.post('/auth/logout', auth.logout);

router.use(requireAuth);

router.get('/auth/me', auth.me);
router.put('/auth/profile', auth.updateProfile);
router.put('/auth/password', auth.changePassword);

// Sharing (before a farmer is chosen). Only farmers can share their own records.
router.get('/access', access.list);
router.post('/access', requireRole('farmer'), access.grant);
router.delete('/access/:id', access.revoke);

// Supervisor and extension officer home dashboards, across all farmers who shared with them.
router.get('/staff/dashboard', requireRole(...STAFF_ROLES), staff.dashboard);

// Everything below works on one farmer's records: the user's own (farmer), or a farmer who shared
// them (supervisor / extension officer, chosen with the X-Farmer-Id header).
router.use(resolveWorkspace);
const owner = allow('owner'); // farmer only: structure (farms, crops, seasons) and deleting records
const recorder = allow('owner', 'supervisor'); // farmer or farm supervisor: day-to-day records

router.get('/dashboard', dashboard.summary);

router.get('/farms', farms.list);
router.post('/farms', owner, farms.create);
router.get('/farms/:id', farms.get);
router.put('/farms/:id', owner, farms.update);
router.delete('/farms/:id', owner, farms.remove);

router.get('/seasons', seasons.list);
router.post('/seasons', owner, seasons.create);
router.put('/seasons/:id', owner, seasons.update);
router.delete('/seasons/:id', owner, seasons.remove);

router.get('/crops', crops.list);
router.post('/crops', owner, crops.create);
router.get('/crops/:id', crops.get);
router.put('/crops/:id', owner, crops.update);
router.patch('/crops/:id/status', recorder, crops.updateStatus);
router.delete('/crops/:id', owner, crops.remove);

router.get('/activities', activities.list);
router.get('/activities/calendar', activities.calendar);
router.post('/activities', recorder, activities.create);
router.put('/activities/:id', recorder, activities.update);
router.patch('/activities/:id/status', recorder, activities.setStatus);
router.delete('/activities/:id', owner, activities.remove);

router.get('/inputs', inputs.list);
router.get('/inputs/summary', inputs.summary);
router.get('/inputs/catalog', inputs.catalog);
router.post('/inputs', recorder, inputs.create);
router.put('/inputs/:id', recorder, inputs.update);
router.delete('/inputs/:id', owner, inputs.remove);

router.get('/expenses', expenses.list);
router.get('/expenses/summary', expenses.summary);
router.post('/expenses', recorder, expenses.create);
router.put('/expenses/:id', recorder, expenses.update);
router.delete('/expenses/:id', owner, expenses.remove);

router.get('/harvests', harvests.list);
router.get('/harvests/summary', harvests.summary);
router.post('/harvests', recorder, harvests.create);
router.put('/harvests/:id', recorder, harvests.update);
router.delete('/harvests/:id', owner, harvests.remove);

// Advice: extension officers write it; the farmer reads it; a supervisor can read it.
router.get('/advice', advice.list);
router.post('/advice', allow('officer'), advice.create);
router.put('/advice/:id', allow('officer'), advice.update);
router.delete('/advice/:id', allow('officer'), advice.remove);
router.patch('/advice/:id/read', owner, advice.setRead);

router.get('/production', async (req, res) => {
  const rows = await production.cropMetrics(req.ownerId, {
    farm_id: Number(req.query.farm_id) || undefined,
    season_id: Number(req.query.season_id) || undefined,
    crop_id: Number(req.query.crop_id) || undefined,
  });
  res.json({ success: true, data: { rows, totals: production.summarise(rows) } });
});

router.get('/reports/:type', reports.run);

module.exports = router;

'use strict';
/**
 * Creates a demo account with realistic sample records.
 * Every record is created through the real REST API, so the same validation,
 * unit conversion and cost-linking rules apply as for a normal user.
 *
 *   npm run seed
 *
 * Demo logins (password Demo2026 for all three):
 *   demo@shamba.test        Farmer (owns the records)
 *   supervisor@shamba.test  Farm Supervisor (the farmer shared records with them)
 *   officer@shamba.test     Agricultural Extension Officer (the farmer shared records with them)
 * Re-running the script resets these demo accounts only.
 *
 *   npm run seed -- --team-only   adds only the supervisor and officer to an existing demo farmer
 */
const db = require('./db');
const { createApp } = require('../app');

const DEMO = { email: 'demo@shamba.test', password: 'Demo2026' };
const TEAM = [
  { full_name: 'Peter Otieno', email: 'supervisor@shamba.test', phone: '0722 111 222', location: 'Njoro, Nakuru County', role: 'supervisor' },
  { full_name: 'Grace Chebet', email: 'officer@shamba.test', phone: '0733 444 555', location: 'Nakuru Town', role: 'extension_officer' },
];
const teamOnly = process.argv.includes('--team-only');

/** A tiny API client with its own session cookie. */
function makeClient(base) {
  let cookie = '';
  return async function call(method, url, body, headers = {}) {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', Cookie: cookie, ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const json = await res.json();
    if (!json.success) throw new Error(`${method} ${url} failed: ${JSON.stringify(json.error)}`);
    return json.data;
  };
}

/** Demo supervisor and extension officer, with access to the demo farmer's records. */
async function seedTeam(base, farmerCall) {
  for (const t of TEAM) await db.getDb().prepare('DELETE FROM users WHERE email = ?').run(t.email);
  const [supCall, offCall] = TEAM.map(() => makeClient(base));
  await supCall('POST', '/auth/register', { ...TEAM[0], password: DEMO.password });
  await offCall('POST', '/auth/register', { ...TEAM[1], password: DEMO.password });
  for (const t of TEAM) await farmerCall('POST', '/access', { email: t.email });

  const { user: farmer } = await farmerCall('GET', '/auth/me');
  const as = { 'X-Farmer-Id': String(farmer.id) };
  const crops = await farmerCall('GET', '/crops');
  const crop = (name) => crops.find((c) => c.name === name);

  // The supervisor plans field work for the farmer (no money is recorded, so the demo totals stay the same).
  await supCall('POST', '/activities', { crop_id: crop('Potatoes').id, category: 'pesticide_application', title: 'Scout potatoes for late blight', scheduled_date: '2026-12-18', notes: 'Check the lower leaves after the rains.' }, as);

  // The extension officer reviews the records and sends advice.
  await offCall('POST', '/advice', { crop_id: crop('Potatoes').id, title: 'Protect the potatoes from late blight', message: 'The short rains raise the risk of late blight. Inspect the crop twice a week and spray a recommended fungicide at the first sign of dark leaf spots, following the label. Record each spray in Input Records so its cost is counted.' }, as);
  await offCall('POST', '/advice', { crop_id: crop('Maize').id, title: 'Good maize result: keep the same plan', message: 'Your maize cost KES 8.50 to produce 1 kg, with 500 kg per acre. Keep using certified seed and DAP at planting. Top-dressing with CAN at knee height could raise the yield further.' }, as);
}

async function main() {
  await db.open();
  if (!teamOnly) await db.getDb().prepare('DELETE FROM users WHERE email = ?').run(DEMO.email);

  const server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const call = makeClient(base);
  const post = (u, b) => call('POST', u, b);

  try {
    if (teamOnly) {
      await post('/auth/login', DEMO);
      await seedTeam(base, call);
      console.log('Demo supervisor and extension officer added (password Demo2026).');
      return;
    }
    await post('/auth/register', {
      full_name: 'Jane Wanjiku', email: DEMO.email, phone: '0712 345 678', location: 'Njoro, Nakuru County',
      role: 'farmer', password: DEMO.password,
    });

    const longRains = await post('/seasons', { name: 'Long Rains 2026', start_date: '2026-03-01', end_date: '2026-08-31', notes: 'March - August' });
    const shortRains = await post('/seasons', { name: 'Short Rains 2026', start_date: '2026-10-01', end_date: '2027-01-31', notes: 'October - January' });

    const home = await post('/farms', { name: 'Home Shamba', location: 'Njoro, Nakuru County', size: 2, size_unit: 'acres', soil_type: 'Loam', description: 'Main family farm next to the homestead. Has a shallow well.', registered_on: '2026-01-15' });
    const plot = await post('/farms', { name: 'Kiptoo Plot', location: 'Molo, Nakuru County', size: 1.5, size_unit: 'hectares', soil_type: 'Volcanic (red soil)', description: 'Leased plot used for potatoes and beans.', registered_on: '2026-02-01' });

    // 1. Maize - the worked example: KES 8,500 cost, 1,000 kg harvest on 2 acres.
    const maize = await post('/crops', { farm_id: home.id, season_id: longRains.id, name: 'Maize', variety: 'H614', planting_date: '2026-03-20', expected_harvest_date: '2026-08-30', area: 2, area_unit: 'acres', status: 'growing', notes: 'Planted at 75 cm x 25 cm spacing.' });
    await post('/inputs', { crop_id: maize.id, category: 'seed', input_name: 'H614 certified maize seed', quantity: 20, unit: 'kg', application_date: '2026-03-20', cost: 2000 });
    await post('/inputs', { crop_id: maize.id, category: 'fertilizer', input_name: 'DAP fertilizer', quantity: 50, unit: 'kg', application_date: '2026-03-20', cost: 3500, notes: 'Applied at planting.' });
    await post('/expenses', { crop_id: maize.id, category: 'labour', description: 'Casual labour for planting and weeding', amount: 2000, expense_date: '2026-04-15', payment_notes: 'Paid by M-Pesa' });
    await post('/expenses', { crop_id: maize.id, category: 'other', description: 'Gunny bags and shelling', amount: 1000, expense_date: '2026-08-28' });
    await post('/activities', { crop_id: maize.id, category: 'land_preparation', title: 'Plough and harrow maize field', scheduled_date: '2026-03-10' });
    await post('/activities', { crop_id: maize.id, category: 'planting', title: 'Plant maize', scheduled_date: '2026-03-20' });
    await post('/activities', { crop_id: maize.id, category: 'harvesting', title: 'Harvest maize', scheduled_date: '2026-08-15' });
    await post('/harvests', { crop_id: maize.id, harvest_date: '2026-08-15', quantity: 600, unit: 'kg', quality: 'Good, well dried', destination: 'Stored for family food' });
    await post('/harvests', { crop_id: maize.id, harvest_date: '2026-08-28', quantity: 400, unit: 'kg', quality: 'Good', destination: 'Sold at local market' });
    await call('PATCH', `/crops/${maize.id}/status`, { status: 'harvested', actual_harvest_date: '2026-08-28' });

    // 2. Kale - harvested many times.
    const kale = await post('/crops', { farm_id: home.id, season_id: longRains.id, name: 'Kale (Sukuma wiki)', variety: 'Collards', planting_date: '2026-06-01', expected_harvest_date: '2026-12-31', area: 0.25, area_unit: 'acres', status: 'growing' });
    await post('/expenses', { crop_id: kale.id, category: 'seeds', description: 'Kale seedlings (500)', amount: 1500, expense_date: '2026-06-01' });
    await post('/inputs', { crop_id: kale.id, category: 'fertilizer', input_name: 'CAN fertilizer', quantity: 10, unit: 'kg', application_date: '2026-07-01', cost: 900 });
    for (const [date, qty] of [['2026-08-10', 120], ['2026-09-20', 150], ['2026-11-05', 90]]) {
      await post('/harvests', { crop_id: kale.id, harvest_date: date, quantity: qty, unit: 'kg', destination: 'Sold to neighbours' });
    }

    // 3. Potatoes - growing, harvest due soon.
    const potatoes = await post('/crops', { farm_id: plot.id, season_id: shortRains.id, name: 'Potatoes', variety: 'Shangi', planting_date: '2026-09-25', expected_harvest_date: '2026-12-20', area: 1.5, area_unit: 'acres', status: 'growing' });
    await post('/inputs', { crop_id: potatoes.id, category: 'seed', input_name: 'Certified Shangi seed potatoes', quantity: 16, unit: 'bags_50kg', application_date: '2026-09-25', cost: 12000 });
    await post('/inputs', { crop_id: potatoes.id, category: 'fertilizer', input_name: 'NPK 17:17:17', quantity: 100, unit: 'kg', application_date: '2026-09-25', cost: 7000 });
    await post('/inputs', { crop_id: potatoes.id, category: 'pesticide', input_name: 'Fungicide for late blight', quantity: 1, unit: 'kg', application_date: '2026-11-02', cost: 2400, notes: 'Applied as directed on the product label.' });
    await post('/expenses', { crop_id: potatoes.id, category: 'labour', description: 'Labour for planting and earthing up', amount: 3000, expense_date: '2026-10-20' });
    await post('/expenses', { crop_id: potatoes.id, category: 'transport', description: 'Transport of seed potatoes', amount: 800, expense_date: '2026-09-24' });
    await post('/activities', { crop_id: potatoes.id, category: 'harvesting', title: 'Harvest potatoes', scheduled_date: '2026-12-20' });

    // 4. Beans - growing, with upcoming and overdue work.
    const beans = await post('/crops', { farm_id: plot.id, season_id: shortRains.id, name: 'Beans', variety: 'Rosecoco', planting_date: '2026-10-10', expected_harvest_date: '2027-01-10', area: 1, area_unit: 'acres', status: 'growing' });
    await post('/expenses', { crop_id: beans.id, category: 'seeds', description: 'Rosecoco bean seed, 15 kg', amount: 1800, expense_date: '2026-10-08' });
    await post('/expenses', { crop_id: beans.id, category: 'labour', description: 'First weeding', amount: 1500, expense_date: '2026-11-10' });
    await post('/activities', { crop_id: beans.id, category: 'fertilizer_application', title: 'Top-dress beans', scheduled_date: '2026-11-28', notes: 'Follow extension officer advice.' });
    await post('/activities', { crop_id: beans.id, category: 'weeding', title: 'Second weeding of beans', scheduled_date: '2026-12-08' });
    await post('/activities', { crop_id: beans.id, category: 'pesticide_application', title: 'Check for aphids and spray if needed', scheduled_date: '2026-12-15' });

    // 5. Tomatoes - planned for next season.
    const tomatoes = await post('/crops', { farm_id: home.id, name: 'Tomatoes', variety: 'Anna F1', planting_date: '2026-12-20', expected_harvest_date: '2027-03-30', area: 0.5, area_unit: 'acres', status: 'planned', notes: 'Will use drip irrigation from the well.' });
    await post('/activities', { crop_id: tomatoes.id, category: 'land_preparation', title: 'Prepare tomato beds', scheduled_date: '2026-12-12' });

    // General farm costs (not linked to a crop).
    await post('/expenses', { farm_id: home.id, category: 'equipment', description: 'Knapsack sprayer (16 litres)', amount: 4500, expense_date: '2026-05-02' });
    await post('/expenses', { farm_id: home.id, category: 'irrigation', description: 'Drip irrigation kit for tomatoes', amount: 6500, expense_date: '2026-11-25' });
    await post('/activities', { farm_id: home.id, category: 'irrigation', title: 'Install drip lines', scheduled_date: '2026-12-05' });

    // Mark completed work as done.
    const acts = await call('GET', '/activities?status=all');
    for (const a of acts.filter((x) => x.scheduled_date <= '2026-08-31')) {
      await call('PATCH', `/activities/${a.id}/status`, { status: 'completed', completed_date: a.scheduled_date });
    }

    await seedTeam(base, call);

    console.log('Demo data created.');
    console.log(`  Farmer: ${DEMO.email}`);
    console.log(`  Farm Supervisor: ${TEAM[0].email}`);
    console.log(`  Extension Officer: ${TEAM[1].email}`);
    console.log(`  Password (all): ${DEMO.password}`);
  } finally {
    server.close();
    await db.close();
  }
}

main().catch((err) => { console.error(err); process.exitCode = 1; });

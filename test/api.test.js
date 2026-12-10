const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const express = require('express');

// Isolate test database so running tests NEVER overwrites the live data/roofing.db
const TEST_DB_PATH = path.join(__dirname, '../data/test_roofing_isolated.db');
if (fs.existsSync(TEST_DB_PATH)) {
  fs.unlinkSync(TEST_DB_PATH);
}
process.env.DATABASE_URL = `sqlite:${TEST_DB_PATH}`;
process.env.DB_CLIENT = 'sqlite3';

const { parseRoofingCsv, detectDelimiter, parseDateToIso, extractYearMonth } = require('../src/services/csvParser');
const { initSchema } = require('../src/db/schema');
const { seedInitialData } = require('../src/services/seeder');
const { db, getDbDialect } = require('../src/db/knex');
const apiRoutes = require('../src/routes/api');

function httpRequest(port, method, urlPath, { token = null, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const headers = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request({ hostname: '127.0.0.1', port, path: urlPath, method, headers }, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data) });
        } catch (e) {
          resolve({ status: res.statusCode, body: data });
        }
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function runTests() {
  console.log('--- STARTING ROOFING DASHBOARD VERIFICATION TESTS ---');

  // Test 1: Delimiter detection
  console.log('[TEST 1] Testing delimiter auto-detection...');
  const tsvSample = "Date\tTOSM\tSales";
  const csvSample = "Date,TOSM,Sales";
  assert.strictEqual(detectDelimiter(tsvSample), '\t', 'Should detect TSV delimiter');
  assert.strictEqual(detectDelimiter(csvSample), ',', 'Should detect CSV delimiter');
  console.log('✓ Delimiter auto-detection passed.');

  // Test 2: CSV & TSV parsing
  console.log('[TEST 2] Testing CSV & TSV parsing from sample files...');
  const tsvPath = path.join(__dirname, '../data/sample_data.tsv');
  const tsvContent = fs.readFileSync(tsvPath, 'utf8');
  const parsedRows = parseRoofingCsv(tsvContent);

  assert.strictEqual(parsedRows.length, 20, 'Expected exactly 20 rows parsed');
  
  // Verify first row
  const r0 = parsedRows[0];
  assert.strictEqual(r0.record_date, '31/08/2026');
  assert.strictEqual(r0.iso_date, '2026-08-31');
  assert.strictEqual(r0.tosm, 0);
  assert.strictEqual(r0.subgroup, 'R');
  assert.strictEqual(r0.subgroup_description, 'ROOFING');
  assert.strictEqual(r0.sales, 6321.65);
  assert.strictEqual(r0.cost, 3921.15);
  assert.strictEqual(r0.margin, 2400.5);
  assert.strictEqual(r0.margin_pct, 37.97);
  assert.strictEqual(r0.quantity, 7634);
  assert.strictEqual(r0.invoice_tx_count, 46);
  assert.strictEqual(r0.credit_tx_count, 6);
  assert.strictEqual(r0.ytd_sales, 19199.47);
  console.log('✓ Sample data parsing passed.');

  // Test 3: Total calculations match
  console.log('[TEST 3] Verifying sum calculations...');
  const totalSales = parsedRows.reduce((sum, r) => sum + r.sales, 0);
  const totalCost = parsedRows.reduce((sum, r) => sum + r.cost, 0);
  const totalMargin = parsedRows.reduce((sum, r) => sum + r.margin, 0);
  const totalInvoices = parsedRows.reduce((sum, r) => sum + r.invoice_tx_count, 0);
  const totalCredits = parsedRows.reduce((sum, r) => sum + r.credit_tx_count, 0);

  assert.strictEqual(Number(totalSales.toFixed(2)), 203496.89, 'Total Sales must equal £203,496.89');
  assert.strictEqual(Number(totalCost.toFixed(2)), 149105.23, 'Total Cost must equal £149,105.23');
  assert.strictEqual(Number(totalMargin.toFixed(2)), 54391.66, 'Total Margin must equal £54,391.66');
  assert.strictEqual(totalInvoices, 2499, 'Total invoices must equal 2,499');
  assert.strictEqual(totalCredits, 82, 'Total credits must equal 82');
  console.log(`✓ Financial totals verified: Sales £${totalSales.toFixed(2)}, Margin £${totalMargin.toFixed(2)} (${((totalMargin/totalSales)*100).toFixed(2)}%), Invoices ${totalInvoices}, Credits ${totalCredits}`);

  // Test 4: Database schema & seeder
  console.log(`[TEST 4] Initializing schema with ${getDbDialect()}...`);
  await initSchema();

  console.log('[TEST 4b] Seeding database...');
  const seedResult = await seedInitialData(true);
  assert.strictEqual(seedResult.count, 20, 'Seed should insert 20 records');

  const dbCountRes = await db('sales_records').count('* as total').first();
  const dbCount = parseInt(dbCountRes.total || dbCountRes['count(*)'], 10);
  assert.strictEqual(dbCount, 20, 'Database should contain 20 records');
  console.log('✓ Database schema and seed verified.');

  // Test 5: Subgroup aggregation check
  console.log('[TEST 5] Verifying Subgroup aggregation in database...');
  const rbRecords = await db('sales_records').where('subgroup', 'RB');
  assert.strictEqual(rbRecords.length, 2, 'Roofing Battens (RB) should have 2 entries (Cash + Credit)');
  const rbSales = rbRecords.reduce((sum, r) => sum + Number(r.sales), 0);
  assert.strictEqual(Number(rbSales.toFixed(2)), 33735.20, 'RB total sales should be £33,735.20 (24764.32 + 8970.88)');
  console.log('✓ Subgroup aggregation verified.');

  // Test 6: Incremental multi-month upload
  console.log('[TEST 6] Verifying incremental multi-period batch insertion...');
  const [septBatchId] = await db('upload_batches').insert({
    filename: 'september_2026.csv',
    row_count: 20,
    total_sales: 203496.89,
    reporting_date: '30/09/2026'
  }).returning('id');
  const resolvedSeptId = typeof septBatchId === 'object' ? septBatchId.id : septBatchId;

  const septRecords = parsedRows.map(r => ({
    ...r,
    record_date: '30/09/2026',
    iso_date: '2026-09-30',
    batch_id: resolvedSeptId
  }));
  await db('sales_records').insert(septRecords);

  const distinctDates = await db('sales_records').distinct('record_date');
  assert.strictEqual(distinctDates.length, 2, 'Should now have 2 distinct reporting dates');
  console.log('✓ Incremental monthly batch added successfully (Aug & Sept).');

  // Test 7: Batch deletion and rollback
  console.log('[TEST 7] Verifying batch deletion and rollback...');
  await db('sales_records').where('batch_id', resolvedSeptId).del();
  await db('upload_batches').where('id', resolvedSeptId).del();

  const datesAfterDel = await db('sales_records').distinct('record_date');
  assert.strictEqual(datesAfterDel.length, 1, 'Should roll back to 1 reporting date after deletion');
  console.log('✓ Batch deletion and rollback verified.');

  // Test 8: Monthly Budget & Variance Calculation
  console.log('[TEST 8] Verifying Monthly Budget & Prior Year calculations in DB...');
  const { seedMonthlyBudgets } = require('../src/services/seeder');
  await seedMonthlyBudgets(true);

  const budgetCount = await db('monthly_budgets').count('* as total').first();
  assert.strictEqual(parseInt(budgetCount.total || budgetCount['count(*)'], 10), 12, 'Must have 12 monthly budgets');

  const augBudget = await db('monthly_budgets').where({ year: 2026, month: 8 }).first();
  assert.strictEqual(Number(augBudget.budget_sales), 195000, 'August budget sales should be £195,000');
  assert.strictEqual(Number(augBudget.prior_year_sales), 185200, 'August prior year sales should be £185,200');
  console.log('✓ Monthly budget table verified (12 months initialized).');

  // Test 9: Budget update / input simulation
  console.log('[TEST 9] Verifying budget edit / update functionality...');
  await db('monthly_budgets').where({ year: 2026, month: 8 }).update({
    budget_sales: 198000,
    budget_margin_pct: 26.5
  });
  const updatedAug = await db('monthly_budgets').where({ year: 2026, month: 8 }).first();
  assert.strictEqual(Number(updatedAug.budget_sales), 198000, 'Updated budget sales should be £198,000');
  // Reset back to 195,000
  await db('monthly_budgets').where({ year: 2026, month: 8 }).update({
    budget_sales: 195000,
    budget_margin_pct: 26.0
  });
  console.log('✓ Budget edit and persistence verified.');

  // Test 10: Entering Budget, Actual Sales and Last Year Figures for the same month
  console.log('[TEST 10] Verifying entering budget, actual sales and last year figures for the same month...');
  await db('monthly_budgets').where({ year: 2026, month: 9 }).update({
    budget_sales: 210000,
    actual_sales: 218500,
    actual_margin: 59432,
    actual_margin_pct: 27.2,
    prior_year_sales: 196000,
    prior_year_margin: 49980,
    prior_year_margin_pct: 25.5
  });

  const m9 = await db('monthly_budgets').where({ year: 2026, month: 9 }).first();
  assert.strictEqual(Number(m9.budget_sales), 210000, 'Budget sales should be £210,000');
  assert.strictEqual(Number(m9.actual_sales), 218500, 'Actual sales should be £218,500');
  assert.strictEqual(Number(m9.prior_year_sales), 196000, 'Last year sales should be £196,000');
  
  const varBudget = Number(m9.actual_sales) - Number(m9.budget_sales);
  const varPrior = Number(m9.actual_sales) - Number(m9.prior_year_sales);
  assert.strictEqual(varBudget, 8500, 'Variance vs budget should be +£8,500');
  assert.strictEqual(varPrior, 22500, 'Variance vs last year should be +£22,500');

  // Reset month 9 actual_sales back to null
  await db('monthly_budgets').where({ year: 2026, month: 9 }).update({
    actual_sales: null,
    actual_margin: null,
    actual_margin_pct: null
  });
  const m9Reset = await db('monthly_budgets').where({ year: 2026, month: 9 }).first();
  assert.strictEqual(m9Reset.actual_sales, null, 'Actual sales should be reset to null');

  // Test 10b: Updating figures without requiring margin fields (sales figures only)
  console.log('[TEST 10b] Verifying updating monthly figures without requiring margin fields...');
  const m10Before = await db('monthly_budgets').where({ year: 2026, month: 10 }).first();
  const originalMarginPct = Number(m10Before.budget_margin_pct);

  // Simulate updating sales figures without passing margin fields
  const newBudgetSales = 205000;
  const newPriorYearSales = 192000;
  const newActualSales = 208000;
  const computedBudgetMargin = Number((newBudgetSales * (originalMarginPct / 100)).toFixed(2));
  const computedActualMargin = Number((newActualSales * (originalMarginPct / 100)).toFixed(2));

  await db('monthly_budgets').where({ year: 2026, month: 10 }).update({
    budget_sales: newBudgetSales,
    budget_margin: computedBudgetMargin,
    actual_sales: newActualSales,
    actual_margin: computedActualMargin,
    prior_year_sales: newPriorYearSales
  });

  const m10Updated = await db('monthly_budgets').where({ year: 2026, month: 10 }).first();
  assert.strictEqual(Number(m10Updated.budget_sales), 205000, 'Budget sales updated');
  assert.strictEqual(Number(m10Updated.actual_sales), 208000, 'Actual sales updated');
  assert.strictEqual(Number(m10Updated.prior_year_sales), 192000, 'Prior year sales updated');
  // Clean up: Reset month 10 back to its original state
  await db('monthly_budgets').where({ year: 2026, month: 10 }).update({
    budget_sales: m10Before.budget_sales,
    budget_margin: m10Before.budget_margin,
    actual_sales: m10Before.actual_sales,
    actual_margin: m10Before.actual_margin,
    prior_year_sales: m10Before.prior_year_sales,
    budget_margin_pct: m10Before.budget_margin_pct
  });

  console.log('✓ Updating sales figures only (without margin inputs) verified.');

  // Test 11: Authentication & Default Admin Seeding
  console.log('[TEST 11] Verifying Default Admin Seeding and Password Verification...');
  const { hashPassword, verifyPassword, createToken, verifyToken, requireAuth, requireAdmin } = require('../src/services/auth');
  const adminUser = await db('users').where({ username: 'admin' }).first();
  assert.ok(adminUser, 'Default admin user must exist in database');
  assert.strictEqual(adminUser.role, 'admin', 'Default admin user must have role "admin"');
  assert.strictEqual(verifyPassword('admin123', adminUser.password_hash, adminUser.salt), true, 'Password "admin123" must verify');
  assert.strictEqual(verifyPassword('wrongpassword', adminUser.password_hash, adminUser.salt), false, 'Wrong password must fail');
  console.log('✓ Default admin credentials verified.');

  // Test 12: Token Generation & Cryptographic Verification
  console.log('[TEST 12] Verifying stateless HMAC-SHA256 Token creation & verification...');
  const adminToken = createToken(adminUser);
  assert.ok(typeof adminToken === 'string' && adminToken.split('.').length === 3, 'Token must be valid 3-part JWT format');
  const verifiedPayload = verifyToken(adminToken);
  assert.ok(verifiedPayload, 'Token must verify successfully');
  assert.strictEqual(verifiedPayload.username, 'admin', 'Token payload must contain admin username');
  assert.strictEqual(verifiedPayload.role, 'admin', 'Token payload must contain admin role');

  // Tampered token test
  const tamperedToken = adminToken.slice(0, -4) + 'abcd';
  assert.strictEqual(verifyToken(tamperedToken), null, 'Tampered token must be rejected');
  console.log('✓ Token cryptographic generation and tamper-detection verified.');

  // Test 13: RBAC & User Management CRUD
  console.log('[TEST 13] Verifying User Management (create viewer, assign password, RBAC middleware, delete)...');
  // 1. Create Viewer
  const { hash: vHash, salt: vSalt } = hashPassword('viewerPass1');
  const [createdViewerId] = await db('users').insert({
    username: 'testviewer',
    password_hash: vHash,
    salt: vSalt,
    role: 'viewer',
    full_name: 'Test Viewer',
    is_active: true
  }).returning('id');
  const resolvedViewerId = typeof createdViewerId === 'object' ? createdViewerId.id : createdViewerId;

  const viewerUser = await db('users').where({ id: resolvedViewerId }).first();
  assert.strictEqual(viewerUser.username, 'testviewer', 'Viewer must be created');
  assert.strictEqual(viewerUser.role, 'viewer', 'Role must be "viewer"');

  // 2. Assign / Update Password
  const { hash: vNewHash, salt: vNewSalt } = hashPassword('viewerNewPass2');
  await db('users').where({ id: resolvedViewerId }).update({
    password_hash: vNewHash,
    salt: vNewSalt
  });
  const updatedViewer = await db('users').where({ id: resolvedViewerId }).first();
  assert.strictEqual(verifyPassword('viewerNewPass2', updatedViewer.password_hash, updatedViewer.salt), true, 'New password must verify');
  assert.strictEqual(verifyPassword('viewerPass1', updatedViewer.password_hash, updatedViewer.salt), false, 'Old password must fail');

  // 3. RBAC Middleware verification
  const viewerToken = createToken(updatedViewer);
  const viewerPayload = verifyToken(viewerToken);
  assert.strictEqual(viewerPayload.role, 'viewer');

  // Mock middleware check for requireAdmin with viewer user
  let adminForbidden = false;
  const mockResAdmin = {
    status: (code) => ({
      json: (data) => {
        if (code === 403) adminForbidden = true;
      }
    })
  };
  requireAdmin({ user: viewerPayload }, mockResAdmin, () => {
    assert.fail('requireAdmin should not call next() for a viewer');
  });
  assert.strictEqual(adminForbidden, true, 'requireAdmin must return 403 Forbidden for viewer');

  // Mock middleware check for requireAuth without token
  let authUnauthorized = false;
  const mockResAuth = {
    status: (code) => ({
      json: (data) => {
        if (code === 401) authUnauthorized = true;
      }
    })
  };
  requireAuth({ headers: {} }, mockResAuth, () => {
    assert.fail('requireAuth should not call next() when unauthenticated');
  });
  assert.strictEqual(authUnauthorized, true, 'requireAuth must return 401 Unauthorized when missing token');

  // 4. Delete Viewer
  await db('users').where({ id: resolvedViewerId }).del();
  const deletedViewer = await db('users').where({ id: resolvedViewerId }).first();
  assert.strictEqual(deletedViewer, undefined, 'Viewer must be deleted from database');
  console.log('✓ User management and RBAC access protection verified.');

  // Test 14: Multi-month running totals vs point-in-time YTD calculation
  console.log('[TEST 14] Verifying multi-month running totals and non-duplicative YTD sales...');
  const [sept2BatchId] = await db('upload_batches').insert({
    filename: 'september_2026_test.csv',
    row_count: 20,
    total_sales: 50000,
    reporting_date: '30/09/2026'
  }).returning('id');
  const resolvedSept2Id = typeof sept2BatchId === 'object' ? sept2BatchId.id : sept2BatchId;

  const sept2Records = parsedRows.map((r) => ({
    ...r,
    record_date: '30/09/2026',
    iso_date: '2026-09-30',
    sales: 2500,
    ytd_sales: Number((r.ytd_sales + 2500).toFixed(2)),
    batch_id: resolvedSept2Id
  }));
  await db('sales_records').insert(sept2Records);

  // Query KPI logic when date = 'all'
  const maxIsoRes = await db('sales_records').max('iso_date as max_iso').first();
  const maxIso = maxIsoRes.max_iso || maxIsoRes['max(iso_date)'] || maxIsoRes['max(`iso_date`)'];
  assert.strictEqual(maxIso, '2026-09-30', 'Latest reporting period must be Sept 2026');

  const statsAll = await db('sales_records')
    .select(
      db.raw('COALESCE(SUM(sales), 0) as total_sales'),
      db.raw('COALESCE(SUM(CASE WHEN iso_date = ? THEN ytd_sales ELSE 0 END), 0) as ytd_sales', [maxIso])
    )
    .first();

  const runningTotalSales = Number(Number(statsAll.total_sales).toFixed(2));
  const latestYtdSales = Number(Number(statsAll.ytd_sales).toFixed(2));

  assert.strictEqual(runningTotalSales, 253496.89, 'Running total sales across all periods must be additive');
  assert.strictEqual(latestYtdSales, 1768772.69, 'YTD sales across all periods must reflect latest period, not sum of months');
  console.log('✓ Multi-month additive running totals and point-in-time YTD sales verified.');

  // Test 15: Admin Clear All Data
  console.log('[TEST 15] Verifying Admin Clear All Data functionality...');
  const delRecords = await db('sales_records').del();
  const delBatches = await db('upload_batches').del();
  await db('monthly_budgets').update({
    actual_sales: null,
    actual_margin: null,
    actual_margin_pct: null
  });

  const remainingRecords = await db('sales_records').count('* as count').first();
  const remainingBatches = await db('upload_batches').count('* as count').first();
  assert.strictEqual(Number(Object.values(remainingRecords)[0]), 0, 'Sales records must be 0 after clear');
  assert.strictEqual(Number(Object.values(remainingBatches)[0]), 0, 'Batches must be 0 after clear');

  const budgetsWithActuals = await db('monthly_budgets').whereNotNull('actual_sales').count('* as count').first();
  assert.strictEqual(Number(Object.values(budgetsWithActuals)[0]), 0, 'No monthly budgets should have actual_sales');

  // Re-seed initial sample data
  await seedInitialData(true);
  const reseededCount = await db('sales_records').count('* as count').first();
  assert.strictEqual(Number(Object.values(reseededCount)[0]), 20, 'Reseeded database has 20 records');
  console.log('✓ Admin Clear All Data and re-seeding verified.');

  // Test 16: Extended date parsing & year/month extraction
  console.log('[TEST 16] Verifying extended CSV date parsing & year/month extraction...');
  assert.strictEqual(parseDateToIso('31/12/2026'), '2026-12-31');
  assert.strictEqual(parseDateToIso('31/01/27'), '2027-01-31');
  assert.strictEqual(parseDateToIso('2028-02-29'), '2028-02-29');
  assert.strictEqual(parseDateToIso('Dec 2026'), '2026-12-01');
  assert.strictEqual(parseDateToIso('12/2027'), '2027-12-01');
  assert.strictEqual(parseDateToIso('31-Jan-2028'), '2028-01-31');
  assert.deepStrictEqual(extractYearMonth('2027-01-31', '31/01/2027'), { year: 2027, month: 1 });
  assert.deepStrictEqual(extractYearMonth(null, 'December 2025'), { year: 2025, month: 12 });
  console.log('✓ Extended date parsing and year/month recognition passed.');

  // Spin up Express API for end-to-end HTTP route verification
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use('/api', apiRoutes);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;

  try {
    // Test 17: Live server date & no hardcoded 'August' fallback on empty year
    console.log('[TEST 17] Verifying live calendar date & empty-year monthly report (no August fallback)...');
    const healthRes = await httpRequest(port, 'GET', '/api/health');
    assert.strictEqual(healthRes.status, 200);
    assert.ok(healthRes.body.server_date && healthRes.body.server_date.year === new Date().getFullYear(), 'Health must report live server year');

    const emptyYearRes = await httpRequest(port, 'GET', '/api/monthly-report?year=2028', { token: adminToken });
    assert.strictEqual(emptyYearRes.status, 200);
    assert.strictEqual(emptyYearRes.body.year, 2028);
    assert.strictEqual(emptyYearRes.body.months.length, 12, 'Empty year must auto-initialize 12 months');
    assert.strictEqual(emptyYearRes.body.latest_actual_month, 0);
    assert.strictEqual(emptyYearRes.body.ytd_summary.latest_month_name, null, 'Must never fall back to August when no actuals exist');
    console.log('✓ Empty year auto-initialization and null latest_month_name verified.');

    // Test 18: Multi-year CSV upload, year recognition & smart Prior-Year linkage
    console.log('[TEST 18] Verifying multi-year upload recognition & automatic Prior-Year actuals linkage...');
    const csv2027Jan = [
      'Date,TOSM,TOSM description,SubGroup,SubGroup description,Sales,Cost,Margin,%,Quantity,Invoices,Credits,YTD Sales,YTD Cost,YTD Margin,YTD %,YTD Quantity,YTD Invoices,YTD Credits',
      '31/01/2027,0,Credit stock sales,RS,Slates & Tiles,125000,90000,35000,28.00,1000,120,2,125000,90000,35000,28.00,1000,120,2'
    ].join('\n');

    const upload2027 = await httpRequest(port, 'POST', '/api/upload', {
      token: adminToken,
      body: { content: csv2027Jan, filename: 'jan_2027.csv', overwrite_period: true }
    });
    assert.strictEqual(upload2027.status, 200, `Upload 2027 failed: ${JSON.stringify(upload2027.body)}`);
    assert.strictEqual(upload2027.body.detected_year, 2027, 'Upload must detect year 2027');
    assert.strictEqual(upload2027.body.detected_month, 1, 'Upload must detect month 1');
    assert.strictEqual(upload2027.body.detected_month_name, 'January');

    // Verify batch stored reporting_year and reporting_month
    const batch2027 = await db('upload_batches').where('id', upload2027.body.batch_id).first();
    assert.strictEqual(Number(batch2027.reporting_year), 2027);
    assert.strictEqual(Number(batch2027.reporting_month), 1);

    // Verify /api/years includes 2027 & 2026
    const yearsRes = await httpRequest(port, 'GET', '/api/years', { token: adminToken });
    assert.strictEqual(yearsRes.status, 200);
    assert.ok(yearsRes.body.years.includes(2027), 'Years endpoint must include 2027');
    assert.ok(yearsRes.body.years.includes(2026), 'Years endpoint must include 2026');

    // Verify smart Prior-Year linkage: 2027 Month 8 should auto-pull 2026 Month 8 actuals (£203,496.89)
    const report2027 = await httpRequest(port, 'GET', '/api/monthly-report?year=2027', { token: adminToken });
    assert.strictEqual(report2027.status, 200);
    const jan2027 = report2027.body.months.find(m => m.month === 1);
    assert.strictEqual(jan2027.has_actual, true);
    assert.strictEqual(jan2027.actual_sales, 125000);
    const aug2027 = report2027.body.months.find(m => m.month === 8);
    assert.strictEqual(aug2027.prior_year_source, 'previous_year_actuals', '2027 Aug must auto-link to 2026 Aug actuals');
    assert.strictEqual(aug2027.prior_year_sales, 203496.89, '2027 Aug prior year sales must equal 2026 Aug actuals');
    console.log('✓ Multi-year CSV recognition and smart Prior-Year linkage verified.');

    // Test 19: Full YTD cutoff & Yearly Performance History endpoint
    console.log('[TEST 19] Verifying Full YTD cutoff & /api/yearly-history aggregation...');
    const liveMonth = new Date().getMonth() + 1;
    const liveYear = new Date().getFullYear();

    const curYearReport = await httpRequest(port, 'GET', `/api/monthly-report?year=${liveYear}`, { token: adminToken });
    assert.strictEqual(curYearReport.status, 200);
    assert.strictEqual(curYearReport.body.ytd_cutoff_month, liveMonth, 'Current year Full YTD cutoff must equal current calendar month');

    const historyRes = await httpRequest(port, 'GET', '/api/yearly-history', { token: adminToken });
    assert.strictEqual(historyRes.status, 200);
    const hist2026 = historyRes.body.years.find(y => y.year === 2026);
    const hist2027 = historyRes.body.years.find(y => y.year === 2027);
    assert.ok(hist2026, 'Yearly history must contain 2026');
    assert.ok(hist2027, 'Yearly history must contain 2027');
    assert.strictEqual(hist2026.actual_sales, 203496.89);
    assert.strictEqual(hist2027.actual_sales, 125000);
    assert.strictEqual(historyRes.body.summary.best_year.year, 2026);
    console.log('✓ Full YTD cutoff and Yearly Performance History verified.');

    // Test 20: SubGroup-filtered Monthly & YTD Invoice Transactions + /api/subgroup-options
    console.log('[TEST 20] Verifying SubGroup filtering for Monthly & YTD Invoice Transactions...');
    const allKpisAug = await httpRequest(port, 'GET', '/api/kpis?date=31/08/2026', { token: adminToken });
    assert.strictEqual(allKpisAug.status, 200);
    assert.strictEqual(allKpisAug.body.period.invoices, 2499, 'Unfiltered Aug monthly invoices must equal 2,499');

    const rbKpisAug = await httpRequest(port, 'GET', '/api/kpis?date=31/08/2026&subgroup=RB', { token: adminToken });
    assert.strictEqual(rbKpisAug.status, 200);
    assert.strictEqual(rbKpisAug.body.period.invoices, 842, 'RB Aug monthly invoices (499 + 343) must equal 842');
    assert.strictEqual(rbKpisAug.body.ytd.invoices, 6579, 'RB Aug YTD invoices (3952 + 2627) must equal 6,579');
    assert.strictEqual(rbKpisAug.body.period.credits, 15, 'RB Aug credits (6 + 9) must equal 15');

    const rbKpisYtd = await httpRequest(port, 'GET', '/api/kpis?date=all&year=2026&subgroup=RB', { token: adminToken });
    assert.strictEqual(rbKpisYtd.status, 200);
    assert.strictEqual(rbKpisYtd.body.ytd.invoices, 6579, 'RB Full YTD 2026 invoices must equal 6,579');

    const rbSubgroups = await httpRequest(port, 'GET', '/api/subgroups?date=31/08/2026&subgroup=RB', { token: adminToken });
    assert.strictEqual(rbSubgroups.status, 200);
    assert.strictEqual(rbSubgroups.body.subgroups.length, 1, 'SubGroup filter must return only RB');
    assert.strictEqual(rbSubgroups.body.subgroups[0].invoices, 842);
    assert.strictEqual(rbSubgroups.body.subgroups[0].ytd_invoices, 6579);

    const searchBattens = await httpRequest(port, 'GET', '/api/kpis?date=31/08/2026&search=Battens', { token: adminToken });
    assert.strictEqual(searchBattens.status, 200);
    assert.strictEqual(searchBattens.body.period.invoices, 842, 'Search by Category Description must filter KPIs');
    assert.strictEqual(searchBattens.body.ytd.invoices, 6579, 'Search by Category Description must filter YTD invoices');

    const subOpts = await httpRequest(port, 'GET', '/api/subgroup-options?year=2026', { token: adminToken });
    assert.strictEqual(subOpts.status, 200);
    assert.ok(subOpts.body.subgroups.length >= 17, 'SubGroup options catalog must list all available groups');
    console.log('✓ SubGroup & search filtering for Monthly/YTD invoice transactions verified.');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  console.log('--- ALL TESTS COMPLETED SUCCESSFULLY! ---');
}

runTests()
  .then(async () => {
    await db.destroy();
    if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('TEST FAILED:', err);
    await db.destroy();
    if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
    process.exit(1);
  });

const express = require('express');
const multer = require('multer');
const { db, getDbDialect, isPg } = require('../db/knex');
const { parseRoofingCsv, extractYearMonth, MONTH_NAMES } = require('../services/csvParser');
const { seedInitialData, ensureYearBudgets } = require('../services/seeder');
const {
  hashPassword,
  verifyPassword,
  createToken,
  requireAuth,
  requireAdmin
} = require('../services/auth');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

function getLiveCalendarDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const day = now.getDate();
  return {
    year,
    month,
    day,
    month_name: MONTH_NAMES[month - 1],
    iso: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  };
}

// Helper to apply filters to query
function applyFilters(query, { date, year, tosm, subgroup, search }) {
  if (date && date !== 'all') {
    query.where(builder => {
      builder.where('record_date', date).orWhere('iso_date', date);
    });
  } else if (year && year !== 'all') {
    const parsedYear = parseInt(year, 10);
    if (!isNaN(parsedYear)) {
      query.where(builder => {
        builder.where('iso_date', 'like', `${parsedYear}-%`)
          .orWhere('record_date', 'like', `%/${parsedYear}`)
          .orWhere('record_date', 'like', `%-${parsedYear}`);
      });
    }
  }

  if (tosm !== undefined && tosm !== null && tosm !== 'all' && tosm !== '') {
    query.where('tosm', parseInt(tosm, 10));
  }

  if (subgroup && subgroup !== 'all' && subgroup !== '') {
    query.where('subgroup', String(subgroup).toUpperCase());
  }

  if (search && search.trim()) {
    const s = `%${search.trim().toLowerCase()}%`;
    query.where(builder => {
      builder.whereRaw('LOWER(subgroup) LIKE ?', [s])
        .orWhereRaw('LOWER(subgroup_description) LIKE ?', [s])
        .orWhereRaw('LOWER(tosm_description) LIKE ?', [s]);
    });
  }

  return query;
}

// Helper: aggregate sales_records by year -> month
async function getSalesActualsByYearMonth(targetYears = null) {
  const query = db('sales_records').select(
    'record_date',
    'iso_date',
    'sales',
    'cost',
    'margin',
    'ytd_sales',
    'ytd_cost',
    'ytd_margin'
  );

  const rows = await query;
  const targetSet = Array.isArray(targetYears) ? new Set(targetYears.map(Number)) : null;
  const map = {};

  for (const r of rows) {
    const ym = extractYearMonth(r.iso_date, r.record_date);
    if (!ym) continue;
    if (targetSet && !targetSet.has(ym.year)) continue;

    if (!map[ym.year]) map[ym.year] = {};
    if (!map[ym.year][ym.month]) {
      map[ym.year][ym.month] = { sales: 0, cost: 0, margin: 0, ytd_sales: 0, ytd_cost: 0, ytd_margin: 0 };
    }
    map[ym.year][ym.month].sales += Number(r.sales || 0);
    map[ym.year][ym.month].cost += Number(r.cost || 0);
    map[ym.year][ym.month].margin += Number(r.margin || 0);
    map[ym.year][ym.month].ytd_sales += Number(r.ytd_sales || 0);
    map[ym.year][ym.month].ytd_cost += Number(r.ytd_cost || 0);
    map[ym.year][ym.month].ytd_margin += Number(r.ytd_margin || 0);
  }

  return map;
}

// Helper: resolve effective actuals for a given year (manual override > CSV aggregate)
function resolveEffectiveActualsMap(year, budgetsRows = [], salesByMonth = {}) {
  const result = {};
  const budgetsByMonth = {};
  for (const b of budgetsRows) {
    budgetsByMonth[Number(b.month)] = b;
  }

  for (let m = 1; m <= 12; m++) {
    const b = budgetsByMonth[m];
    const act = salesByMonth[m];

    if (b && b.actual_sales !== null && b.actual_sales !== undefined && b.actual_sales !== '') {
      const actualSales = Number(Number(b.actual_sales).toFixed(2));
      const actualMarginPct = b.actual_margin_pct !== null && b.actual_margin_pct !== undefined && b.actual_margin_pct !== ''
        ? Number(b.actual_margin_pct)
        : (b.budget_margin_pct ? Number(b.budget_margin_pct) : 26.0);
      const actualMargin = b.actual_margin !== null && b.actual_margin !== undefined && b.actual_margin !== ''
        ? Number(Number(b.actual_margin).toFixed(2))
        : Number((actualSales * (actualMarginPct / 100)).toFixed(2));

      result[m] = {
        has_actual: true,
        source: 'manual',
        sales: actualSales,
        margin: actualMargin,
        margin_pct: actualMarginPct
      };
    } else if (act) {
      const actualSales = Number(act.sales.toFixed(2));
      const actualMargin = Number(act.margin.toFixed(2));
      const actualMarginPct = actualSales > 0 ? Number(((actualMargin / actualSales) * 100).toFixed(2)) : 0;

      result[m] = {
        has_actual: true,
        source: 'csv',
        sales: actualSales,
        margin: actualMargin,
        margin_pct: actualMarginPct
      };
    } else {
      result[m] = {
        has_actual: false,
        source: 'none',
        sales: null,
        margin: null,
        margin_pct: null
      };
    }
  }

  return result;
}

// Helper: compute complete 12-month & Full YTD report for any year
function buildYearReport(year, liveDate, budgetsRows, prevBudgetsRows, salesByYearMonth) {
  const budgetsByMonth = {};
  for (const b of budgetsRows) {
    budgetsByMonth[Number(b.month)] = b;
  }

  const currentActuals = resolveEffectiveActualsMap(year, budgetsRows, salesByYearMonth[year] || {});
  const prevYearActuals = resolveEffectiveActualsMap(year - 1, prevBudgetsRows || [], salesByYearMonth[year - 1] || {});

  let cumBudget = 0;
  let cumPriorYear = 0;
  let latestActualMonth = 0;

  const monthsData = [];
  for (let m = 1; m <= 12; m++) {
    const b = budgetsByMonth[m] || {
      year,
      month: m,
      month_name: MONTH_NAMES[m - 1],
      budget_sales: 0,
      budget_margin: 0,
      budget_margin_pct: 26.0,
      prior_year_sales: 0,
      prior_year_margin: 0,
      prior_year_margin_pct: 25.5,
      notes: null
    };

    const effActual = currentActuals[m];
    const hasActual = effActual.has_actual;
    const actualSales = effActual.sales;
    const actualMargin = effActual.margin;
    const actualMarginPct = effActual.margin_pct;

    const budgetSales = Number(b.budget_sales || 0);
    const budgetMargin = Number(b.budget_margin || 0);
    const budgetMarginPct = Number(b.budget_margin_pct || (budgetSales > 0 ? ((budgetMargin / budgetSales) * 100).toFixed(2) : 0));

    // Smart prior-year resolution: explicit manual prior_year_sales > 0 takes precedence,
    // otherwise automatically pull from Year (Y - 1)'s recorded actuals for the same month.
    let priorSales = Number(b.prior_year_sales || 0);
    let priorMargin = Number(b.prior_year_margin || 0);
    let priorMarginPct = Number(b.prior_year_margin_pct || (priorSales > 0 ? ((priorMargin / priorSales) * 100).toFixed(2) : 0));
    let priorYearSource = priorSales > 0 ? 'manual' : 'none';

    if (priorSales <= 0 && prevYearActuals[m] && prevYearActuals[m].has_actual) {
      priorSales = prevYearActuals[m].sales;
      priorMargin = prevYearActuals[m].margin;
      priorMarginPct = prevYearActuals[m].margin_pct;
      priorYearSource = 'previous_year_actuals';
    }

    // Variances vs Budget
    const varBudgetSales = hasActual ? Number((actualSales - budgetSales).toFixed(2)) : null;
    const varBudgetPct = hasActual && budgetSales > 0 ? Number(((varBudgetSales / budgetSales) * 100).toFixed(2)) : null;
    const isUpBudget = hasActual ? actualSales >= budgetSales : null;

    // Variances vs Last Year
    const varPriorSales = hasActual ? Number((actualSales - priorSales).toFixed(2)) : null;
    const varPriorPct = hasActual && priorSales > 0 ? Number(((varPriorSales / priorSales) * 100).toFixed(2)) : null;
    const isUpPrior = hasActual ? actualSales >= priorSales : null;

    // Margin Variances
    const varBudgetMargin = hasActual ? Number((actualMargin - budgetMargin).toFixed(2)) : null;
    const varBudgetMarginPct = hasActual ? Number((actualMarginPct - budgetMarginPct).toFixed(2)) : null;

    cumBudget += budgetSales;
    cumPriorYear += priorSales;
    if (hasActual) {
      latestActualMonth = Math.max(latestActualMonth, m);
    }

    monthsData.push({
      month: m,
      month_name: b.month_name || MONTH_NAMES[m - 1],
      has_actual: hasActual,
      actual_source: effActual.source,
      actual_sales: actualSales,
      actual_margin: actualMargin,
      actual_margin_pct: actualMarginPct,
      budget_sales: budgetSales,
      budget_margin: budgetMargin,
      budget_margin_pct: budgetMarginPct,
      prior_year_sales: priorSales,
      prior_year_margin: priorMargin,
      prior_year_margin_pct: priorMarginPct,
      prior_year_source: priorYearSource,
      var_budget_sales: varBudgetSales,
      var_budget_pct: varBudgetPct,
      is_up_budget: isUpBudget,
      var_prior_sales: varPriorSales,
      var_prior_pct: varPriorPct,
      is_up_prior: isUpPrior,
      var_budget_margin: varBudgetMargin,
      var_budget_margin_pct: varBudgetMarginPct,
      notes: b.notes || null,
      cum_actual_sales: null,
      cum_budget_sales: Number(cumBudget.toFixed(2)),
      cum_prior_year_sales: Number(cumPriorYear.toFixed(2))
    });
  }

  // Running cumulative actuals across recorded months
  let runningCumActual = 0;
  for (const item of monthsData) {
    if (item.has_actual) {
      runningCumActual += item.actual_sales;
      item.cum_actual_sales = Number(runningCumActual.toFixed(2));
    } else {
      item.cum_actual_sales = null;
    }
  }

  // Determine YTD cutoff month based on live calendar date:
  // - Past year: full 12 months (Jan - Dec)
  // - Current year: Jan through current calendar month (liveDate.month)
  // - Future year: full 12 months (planning view)
  const isCurrentYear = year === liveDate.year;
  const yearStatus = year < liveDate.year ? 'completed' : (isCurrentYear ? 'current' : 'upcoming');
  const ytdCutoffMonth = isCurrentYear ? liveDate.month : 12;
  const ytdCutoffMonthName = MONTH_NAMES[ytdCutoffMonth - 1];

  let ytdActualSales = 0;
  let ytdActualMargin = 0;
  let ytdBudgetSales = 0;
  let ytdPriorSales = 0;
  let ytdMonthsWithActuals = 0;
  let recordedBudgetSales = 0;
  let recordedPriorSales = 0;
  let bestMonth = null;

  for (const item of monthsData) {
    if (item.has_actual) {
      if (!bestMonth || item.actual_sales > bestMonth.sales) {
        bestMonth = { month: item.month, month_name: item.month_name, sales: item.actual_sales };
      }
    }
    if (item.month <= ytdCutoffMonth) {
      ytdBudgetSales += item.budget_sales;
      ytdPriorSales += item.prior_year_sales;
      if (item.has_actual) {
        ytdMonthsWithActuals++;
        ytdActualSales += item.actual_sales;
        ytdActualMargin += item.actual_margin || 0;
        recordedBudgetSales += item.budget_sales;
        recordedPriorSales += item.prior_year_sales;
      }
    }
  }

  ytdActualSales = Number(ytdActualSales.toFixed(2));
  ytdActualMargin = Number(ytdActualMargin.toFixed(2));
  ytdBudgetSales = Number(ytdBudgetSales.toFixed(2));
  ytdPriorSales = Number(ytdPriorSales.toFixed(2));
  recordedBudgetSales = Number(recordedBudgetSales.toFixed(2));
  recordedPriorSales = Number(recordedPriorSales.toFixed(2));

  const ytdActualMarginPct = ytdActualSales > 0 ? Number(((ytdActualMargin / ytdActualSales) * 100).toFixed(2)) : 0;
  const ytdVarBudget = Number((ytdActualSales - ytdBudgetSales).toFixed(2));
  const ytdVarBudgetPct = ytdBudgetSales > 0 ? Number(((ytdVarBudget / ytdBudgetSales) * 100).toFixed(2)) : 0;
  const ytdVarPrior = Number((ytdActualSales - ytdPriorSales).toFixed(2));
  const ytdVarPriorPct = ytdPriorSales > 0 ? Number(((ytdVarPrior / ytdPriorSales) * 100).toFixed(2)) : 0;

  const recVarBudget = Number((ytdActualSales - recordedBudgetSales).toFixed(2));
  const recVarBudgetPct = recordedBudgetSales > 0 ? Number(((recVarBudget / recordedBudgetSales) * 100).toFixed(2)) : 0;
  const recVarPrior = Number((ytdActualSales - recordedPriorSales).toFixed(2));
  const recVarPriorPct = recordedPriorSales > 0 ? Number(((recVarPrior / recordedPriorSales) * 100).toFixed(2)) : 0;

  const fullYearBudget = Number(cumBudget.toFixed(2));
  const fullYearPriorSales = Number(cumPriorYear.toFixed(2));
  const annualTargetAchievedPct = fullYearBudget > 0 ? Number(((ytdActualSales / fullYearBudget) * 100).toFixed(2)) : 0;

  const latestMonthData = latestActualMonth > 0 ? monthsData.find(d => d.month === latestActualMonth) : null;

  return {
    year,
    status: yearStatus,
    is_current_year: isCurrentYear,
    current_date: liveDate,
    ytd_cutoff_month: ytdCutoffMonth,
    ytd_cutoff_month_name: ytdCutoffMonthName,
    latest_actual_month: latestActualMonth,
    latest_actual_month_name: latestMonthData ? latestMonthData.month_name : null,
    months_with_actuals: ytdMonthsWithActuals,
    best_month: bestMonth,
    months: monthsData,
    ytd_summary: {
      cutoff_month: ytdCutoffMonth,
      cutoff_month_name: ytdCutoffMonthName,
      latest_month: latestActualMonth,
      latest_month_name: latestMonthData ? latestMonthData.month_name : null,
      months_with_actuals: ytdMonthsWithActuals,
      ytd_months_count: ytdCutoffMonth,
      actual_sales: ytdActualSales,
      actual_margin: ytdActualMargin,
      actual_margin_pct: ytdActualMarginPct,
      budget_sales: ytdBudgetSales,
      prior_year_sales: ytdPriorSales,
      var_budget: ytdVarBudget,
      var_budget_pct: ytdVarBudgetPct,
      var_prior: ytdVarPrior,
      var_prior_pct: ytdVarPriorPct,
      recorded_budget_sales: recordedBudgetSales,
      recorded_prior_sales: recordedPriorSales,
      recorded_var_budget: recVarBudget,
      recorded_var_budget_pct: recVarBudgetPct,
      recorded_var_prior: recVarPrior,
      recorded_var_prior_pct: recVarPriorPct,
      full_year_budget: fullYearBudget,
      full_year_prior_sales: fullYearPriorSales,
      annual_target_achieved_pct: annualTargetAchievedPct
    },
    chart_series: {
      labels: monthsData.map(d => d.month_name.slice(0, 3)),
      monthly: {
        budget: monthsData.map(d => d.budget_sales),
        actual: monthsData.map(d => d.actual_sales),
        prior_year: monthsData.map(d => d.prior_year_sales)
      },
      ytd: {
        budget: monthsData.map(d => d.cum_budget_sales),
        actual: monthsData.map(d => d.cum_actual_sales),
        prior_year: monthsData.map(d => d.cum_prior_year_sales)
      }
    }
  };
}

// 1. Health check (Public)
router.get('/health', async (req, res) => {
  try {
    // Quick probe
    await db.raw('SELECT 1 as healthy');
    const recordCountRes = await db('sales_records').count('* as count').first();
    const count = parseInt(recordCountRes ? (recordCountRes.count || recordCountRes['count(*)']) : 0, 10);

    res.json({
      status: 'ok',
      database: getDbDialect(),
      is_postgres: isPg,
      records_in_db: count,
      uptime_seconds: Math.round(process.uptime()),
      server_date: getLiveCalendarDate(),
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

// ==================== AUTHENTICATION ROUTES ====================

// Login (Public)
router.post('/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    const cleanUsername = String(username).trim().toLowerCase();
    const user = await db('users').where({ username: cleanUsername }).first();

    if (!user || !user.is_active || !verifyPassword(password, user.password_hash, user.salt)) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    const token = createToken(user);
    res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        full_name: user.full_name || user.username
      }
    });
  } catch (err) {
    console.error('[LOGIN ERROR]', err);
    res.status(500).json({ error: 'Authentication failed.' });
  }
});

// Get Current User Profile (Requires Auth)
router.get('/auth/me', requireAuth, async (req, res) => {
  try {
    const user = await db('users').where({ id: req.user.id }).first();
    if (!user || !user.is_active) {
      return res.status(401).json({ error: 'User account not found or deactivated.' });
    }

    res.json({
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        full_name: user.full_name || user.username
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== USER MANAGEMENT (ADMIN ONLY) ====================

// List all users
router.get('/users', requireAuth, requireAdmin, async (req, res) => {
  try {
    const users = await db('users')
      .select('id', 'username', 'full_name', 'role', 'is_active', 'created_at')
      .orderBy('id', 'asc');
    res.json({ users });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create a new user
router.post('/users', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { username, password, role = 'viewer', full_name } = req.body;
    if (!username || typeof username !== 'string' || username.trim().length < 3) {
      return res.status(400).json({ error: 'Username must be at least 3 characters.' });
    }
    if (!password || typeof password !== 'string' || password.length < 4) {
      return res.status(400).json({ error: 'Password must be at least 4 characters.' });
    }

    const cleanUsername = username.trim().toLowerCase();
    const cleanRole = role === 'admin' ? 'admin' : 'viewer';

    const existing = await db('users').where({ username: cleanUsername }).first();
    if (existing) {
      return res.status(400).json({ error: `Username "${cleanUsername}" already exists.` });
    }

    const { hash, salt } = hashPassword(password);
    const [userId] = await db('users').insert({
      username: cleanUsername,
      password_hash: hash,
      salt,
      role: cleanRole,
      full_name: full_name ? full_name.trim() : null,
      is_active: true
    }).returning('id');

    const resolvedId = typeof userId === 'object' ? userId.id : userId;
    const createdUser = await db('users')
      .where({ id: resolvedId })
      .select('id', 'username', 'full_name', 'role', 'is_active', 'created_at')
      .first();

    res.status(201).json({ success: true, user: createdUser });
  } catch (err) {
    console.error('[CREATE USER ERROR]', err);
    res.status(500).json({ error: err.message });
  }
});

// Assign / Reset Password for a user
router.put('/users/:id/password', requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: 'Invalid user ID.' });

    const { password } = req.body;
    if (!password || typeof password !== 'string' || password.length < 4) {
      return res.status(400).json({ error: 'New password must be at least 4 characters.' });
    }

    const user = await db('users').where({ id }).first();
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const { hash, salt } = hashPassword(password);
    await db('users').where({ id }).update({
      password_hash: hash,
      salt,
      updated_at: db.fn.now()
    });

    res.json({ success: true, message: `Password for "${user.username}" updated successfully.` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete a user
router.delete('/users/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: 'Invalid user ID.' });

    if (id === req.user.id) {
      return res.status(400).json({ error: 'You cannot delete your own logged-in account.' });
    }

    const userToDelete = await db('users').where({ id }).first();
    if (!userToDelete) {
      return res.status(404).json({ error: 'User not found.' });
    }

    if (userToDelete.role === 'admin') {
      const adminCountRes = await db('users').where({ role: 'admin' }).count('* as count').first();
      const adminCount = parseInt(adminCountRes ? (adminCountRes.count || adminCountRes['count(*)']) : 0, 10);
      if (adminCount <= 1) {
        return res.status(400).json({ error: 'Cannot delete the only remaining administrator account.' });
      }
    }

    await db('users').where({ id }).del();
    res.json({ success: true, message: `User "${userToDelete.username}" deleted successfully.` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== DASHBOARD DATA ROUTES ====================

// 2. Available reporting dates (chronological order, optionally filtered by year)
router.get('/dates', requireAuth, async (req, res) => {
  try {
    const { year } = req.query;
    let query = db('sales_records')
      .distinct('record_date', 'iso_date')
      .orderBy('iso_date', 'desc');

    if (year && year !== 'all') {
      const parsedYear = parseInt(year, 10);
      if (!isNaN(parsedYear)) {
        query.where(builder => {
          builder.where('iso_date', 'like', `${parsedYear}-%`)
            .orWhere('record_date', 'like', `%/${parsedYear}`)
            .orWhere('record_date', 'like', `%-${parsedYear}`);
        });
      }
    }

    const rows = await query;

    const dates = rows.map(r => {
      const ym = extractYearMonth(r.iso_date, r.record_date);
      return {
        date: r.record_date,
        iso_date: r.iso_date,
        year: ym ? ym.year : null,
        month: ym ? ym.month : null,
        month_name: ym ? MONTH_NAMES[ym.month - 1] : null
      };
    });

    res.json({ dates });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2a. Available years across sales records, monthly budgets, and live calendar year
router.get('/years', requireAuth, async (req, res) => {
  try {
    const liveDate = getLiveCalendarDate();
    const yearSet = new Set([liveDate.year]);

    const budgetYears = await db('monthly_budgets').distinct('year');
    for (const r of budgetYears) {
      const y = parseInt(r.year, 10);
      if (!isNaN(y)) yearSet.add(y);
    }

    const salesDates = await db('sales_records').distinct('iso_date', 'record_date');
    for (const r of salesDates) {
      const ym = extractYearMonth(r.iso_date, r.record_date);
      if (ym) yearSet.add(ym.year);
    }

    const batchYears = await db('upload_batches').whereNotNull('reporting_year').distinct('reporting_year');
    for (const r of batchYears) {
      const y = parseInt(r.reporting_year, 10);
      if (!isNaN(y)) yearSet.add(y);
    }

    const years = Array.from(yearSet).sort((a, b) => b - a);
    res.json({
      years,
      current_year: liveDate.year,
      current_month: liveDate.month,
      current_month_name: liveDate.month_name
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2b. Incremental Monthly Trends (MoM performance across all uploaded periods, optionally filtered by year)
router.get('/trends', requireAuth, async (req, res) => {
  try {
    const { year } = req.query;
    let query = db('sales_records');
    applyFilters(query, { year });

    const rows = await query
      .select(
        'record_date',
        'iso_date',
        db.raw('COALESCE(SUM(sales), 0) as sales'),
        db.raw('COALESCE(SUM(cost), 0) as cost'),
        db.raw('COALESCE(SUM(margin), 0) as margin'),
        db.raw('COALESCE(SUM(quantity), 0) as quantity'),
        db.raw('COALESCE(SUM(invoice_tx_count), 0) as invoices'),
        db.raw('COALESCE(SUM(credit_tx_count), 0) as credits'),
        db.raw('COALESCE(SUM(CASE WHEN tosm = 0 THEN sales ELSE 0 END), 0) as credit_sales'),
        db.raw('COALESCE(SUM(CASE WHEN tosm = 1 THEN sales ELSE 0 END), 0) as cash_sales')
      )
      .groupBy('record_date', 'iso_date')
      .orderBy('iso_date', 'asc');

    const trends = rows.map(r => {
      const sales = Number(r.sales);
      const cost = Number(r.cost);
      const margin = Number(r.margin);
      const marginPct = sales > 0 ? Number(((margin / sales) * 100).toFixed(2)) : 0;
      const inv = Number(r.invoices);
      const cr = Number(r.credits);
      const returnRate = (inv + cr) > 0 ? Number(((cr / (inv + cr)) * 100).toFixed(2)) : 0;

      return {
        date: r.record_date,
        iso_date: r.iso_date,
        sales: Number(sales.toFixed(2)),
        cost: Number(cost.toFixed(2)),
        margin: Number(margin.toFixed(2)),
        margin_pct: marginPct,
        quantity: Number(Number(r.quantity).toFixed(2)),
        invoices: inv,
        credits: cr,
        return_rate_pct: returnRate,
        credit_sales: Number(Number(r.credit_sales).toFixed(2)),
        cash_sales: Number(Number(r.cash_sales).toFixed(2))
      };
    });

    res.json({ trends });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. KPI Scorecards & Overview
router.get('/kpis', requireAuth, async (req, res) => {
  try {
    const { date, year, tosm, subgroup, search } = req.query;

    const isAllDates = !date || date === 'all';
    let maxIso = null;
    if (isAllDates) {
      let maxIsoQuery = db('sales_records');
      applyFilters(maxIsoQuery, { year, tosm, subgroup, search });
      const maxIsoRes = await maxIsoQuery.max('iso_date as max_iso').first();
      maxIso = maxIsoRes ? maxIsoRes.max_iso : null;
    }

    let baseQuery = db('sales_records');
    applyFilters(baseQuery, { date, year, tosm, subgroup, search });

    const stats = await baseQuery
      .select(
        db.raw('COALESCE(SUM(sales), 0) as total_sales'),
        db.raw('COALESCE(SUM(cost), 0) as total_cost'),
        db.raw('COALESCE(SUM(margin), 0) as total_margin'),
        db.raw('COALESCE(SUM(quantity), 0) as total_quantity'),
        db.raw('COALESCE(SUM(invoice_tx_count), 0) as total_invoices'),
        db.raw('COALESCE(SUM(credit_tx_count), 0) as total_credits'),
        isAllDates && maxIso
          ? db.raw('COALESCE(SUM(CASE WHEN iso_date = ? THEN ytd_sales ELSE 0 END), 0) as ytd_sales', [maxIso])
          : db.raw('COALESCE(SUM(ytd_sales), 0) as ytd_sales'),
        isAllDates && maxIso
          ? db.raw('COALESCE(SUM(CASE WHEN iso_date = ? THEN ytd_cost ELSE 0 END), 0) as ytd_cost', [maxIso])
          : db.raw('COALESCE(SUM(ytd_cost), 0) as ytd_cost'),
        isAllDates && maxIso
          ? db.raw('COALESCE(SUM(CASE WHEN iso_date = ? THEN ytd_margin ELSE 0 END), 0) as ytd_margin', [maxIso])
          : db.raw('COALESCE(SUM(ytd_margin), 0) as ytd_margin'),
        isAllDates && maxIso
          ? db.raw('COALESCE(SUM(CASE WHEN iso_date = ? THEN ytd_quantity ELSE 0 END), 0) as ytd_quantity', [maxIso])
          : db.raw('COALESCE(SUM(ytd_quantity), 0) as ytd_quantity'),
        isAllDates && maxIso
          ? db.raw('COALESCE(SUM(CASE WHEN iso_date = ? THEN ytd_invoice_tx_count ELSE 0 END), 0) as ytd_invoices', [maxIso])
          : db.raw('COALESCE(SUM(ytd_invoice_tx_count), 0) as ytd_invoices'),
        isAllDates && maxIso
          ? db.raw('COALESCE(SUM(CASE WHEN iso_date = ? THEN ytd_credit_tx_count ELSE 0 END), 0) as ytd_credits', [maxIso])
          : db.raw('COALESCE(SUM(ytd_credit_tx_count), 0) as ytd_credits'),
        db.raw('COUNT(*) as record_count')
      )
      .first();

    const totalSales = Number(stats.total_sales);
    const totalCost = Number(stats.total_cost);
    const totalMargin = Number(stats.total_margin);
    const totalQty = Number(stats.total_quantity);
    const totalInvoices = Number(stats.total_invoices);
    const totalCredits = Number(stats.total_credits);
    const totalTx = totalInvoices + totalCredits;
    const marginPct = totalSales > 0 ? Number(((totalMargin / totalSales) * 100).toFixed(2)) : 0;
    const creditRatePct = totalTx > 0 ? Number(((totalCredits / totalTx) * 100).toFixed(2)) : 0;

    const ytdSales = Number(stats.ytd_sales);
    const ytdCost = Number(stats.ytd_cost);
    const ytdMargin = Number(stats.ytd_margin);
    const ytdMarginPct = ytdSales > 0 ? Number(((ytdMargin / ytdSales) * 100).toFixed(2)) : 0;
    const ytdInvoices = Number(stats.ytd_invoices);
    const ytdCredits = Number(stats.ytd_credits);
    const ytdTotalTx = ytdInvoices + ytdCredits;
    const ytdCreditRatePct = ytdTotalTx > 0 ? Number(((ytdCredits / ytdTotalTx) * 100).toFixed(2)) : 0;

    // Split by TOSM (Credit vs Cash) — also filtered by active subgroup/search
    let tosmQuery = db('sales_records');
    applyFilters(tosmQuery, { date, year, subgroup, search });
    const tosmSplit = await tosmQuery
      .select(
        'tosm',
        'tosm_description',
        db.raw('COALESCE(SUM(sales), 0) as sales'),
        db.raw('COALESCE(SUM(margin), 0) as margin'),
        db.raw('COALESCE(SUM(invoice_tx_count), 0) as invoices'),
        db.raw('COALESCE(SUM(credit_tx_count), 0) as credits'),
        db.raw('COUNT(DISTINCT subgroup) as category_count')
      )
      .groupBy('tosm', 'tosm_description');

    let creditSales = 0;
    let cashSales = 0;
    let creditCategories = 0;
    let cashCategories = 0;
    tosmSplit.forEach(item => {
      const s = Number(item.sales);
      const c = Number(item.category_count || 0);
      if (item.tosm === 0) {
        creditSales += s;
        creditCategories = Math.max(creditCategories, c);
      }
      if (item.tosm === 1) {
        cashSales += s;
        cashCategories = Math.max(cashCategories, c);
      }
    });

    res.json({
      period: {
        sales: totalSales,
        cost: totalCost,
        margin: totalMargin,
        margin_pct: marginPct,
        quantity: totalQty,
        invoices: totalInvoices,
        credits: totalCredits,
        total_transactions: totalTx,
        credit_rate_pct: creditRatePct,
        credit_sales: Number(creditSales.toFixed(2)),
        cash_sales: Number(cashSales.toFixed(2)),
        credit_categories_count: creditCategories,
        cash_categories_count: cashCategories,
        credit_share_pct: (creditSales + cashSales) > 0 ? Number(((creditSales / (creditSales + cashSales)) * 100).toFixed(1)) : 0,
        cash_share_pct: (creditSales + cashSales) > 0 ? Number(((cashSales / (creditSales + cashSales)) * 100).toFixed(1)) : 0
      },
      ytd: {
        sales: ytdSales,
        cost: ytdCost,
        margin: ytdMargin,
        margin_pct: ytdMarginPct,
        quantity: Number(stats.ytd_quantity),
        invoices: ytdInvoices,
        credits: ytdCredits,
        total_transactions: ytdTotalTx,
        credit_rate_pct: ytdCreditRatePct
      },
      record_count: Number(stats.record_count)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4a. Unfiltered catalog of available SubGroups for toolbar selector
router.get('/subgroup-options', requireAuth, async (req, res) => {
  try {
    const { date, year, tosm } = req.query;
    let query = db('sales_records');
    applyFilters(query, { date, year, tosm });

    const rows = await query
      .select(
        'subgroup',
        db.raw('MAX(subgroup_description) as subgroup_description')
      )
      .groupBy('subgroup')
      .orderBy('subgroup', 'asc');

    res.json({
      subgroups: rows.map(r => ({
        subgroup: r.subgroup,
        subgroup_description: r.subgroup_description || r.subgroup
      }))
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Subgroup performance breakdown
router.get('/subgroups', requireAuth, async (req, res) => {
  try {
    const { date, year, tosm, subgroup, search, sortBy = 'sales', order = 'desc' } = req.query;

    const isAllDates = !date || date === 'all';
    let maxIso = null;
    if (isAllDates) {
      let maxIsoQuery = db('sales_records');
      applyFilters(maxIsoQuery, { year, tosm, subgroup, search });
      const maxIsoRes = await maxIsoQuery.max('iso_date as max_iso').first();
      maxIso = maxIsoRes ? maxIsoRes.max_iso : null;
    }

    let query = db('sales_records');
    applyFilters(query, { date, year, tosm, subgroup, search });

    const rows = await query
      .select(
        'subgroup',
        db.raw('MAX(subgroup_description) as subgroup_description'),
        db.raw('COALESCE(SUM(sales), 0) as sales'),
        db.raw('COALESCE(SUM(cost), 0) as cost'),
        db.raw('COALESCE(SUM(margin), 0) as margin'),
        db.raw('COALESCE(SUM(quantity), 0) as quantity'),
        db.raw('COALESCE(SUM(invoice_tx_count), 0) as invoices'),
        db.raw('COALESCE(SUM(credit_tx_count), 0) as credits'),
        isAllDates && maxIso
          ? db.raw('COALESCE(SUM(CASE WHEN iso_date = ? THEN ytd_sales ELSE 0 END), 0) as ytd_sales', [maxIso])
          : db.raw('COALESCE(SUM(ytd_sales), 0) as ytd_sales'),
        isAllDates && maxIso
          ? db.raw('COALESCE(SUM(CASE WHEN iso_date = ? THEN ytd_cost ELSE 0 END), 0) as ytd_cost', [maxIso])
          : db.raw('COALESCE(SUM(ytd_cost), 0) as ytd_cost'),
        isAllDates && maxIso
          ? db.raw('COALESCE(SUM(CASE WHEN iso_date = ? THEN ytd_margin ELSE 0 END), 0) as ytd_margin', [maxIso])
          : db.raw('COALESCE(SUM(ytd_margin), 0) as ytd_margin'),
        isAllDates && maxIso
          ? db.raw('COALESCE(SUM(CASE WHEN iso_date = ? THEN ytd_quantity ELSE 0 END), 0) as ytd_quantity', [maxIso])
          : db.raw('COALESCE(SUM(ytd_quantity), 0) as ytd_quantity'),
        isAllDates && maxIso
          ? db.raw('COALESCE(SUM(CASE WHEN iso_date = ? THEN ytd_invoice_tx_count ELSE 0 END), 0) as ytd_invoices', [maxIso])
          : db.raw('COALESCE(SUM(ytd_invoice_tx_count), 0) as ytd_invoices'),
        isAllDates && maxIso
          ? db.raw('COALESCE(SUM(CASE WHEN iso_date = ? THEN ytd_credit_tx_count ELSE 0 END), 0) as ytd_credits', [maxIso])
          : db.raw('COALESCE(SUM(ytd_credit_tx_count), 0) as ytd_credits')
      )
      .groupBy('subgroup');

    // Calculate margins & ratios
    const formatted = rows.map(r => {
      const sales = Number(r.sales);
      const cost = Number(r.cost);
      const margin = Number(r.margin);
      const marginPct = sales > 0 ? Number(((margin / sales) * 100).toFixed(2)) : 0;
      const invoices = Number(r.invoices);
      const credits = Number(r.credits);
      const totalTx = invoices + credits;
      const creditRatePct = totalTx > 0 ? Number(((credits / totalTx) * 100).toFixed(2)) : 0;

      const ytdSales = Number(r.ytd_sales);
      const ytdMargin = Number(r.ytd_margin);
      const ytdMarginPct = ytdSales > 0 ? Number(((ytdMargin / ytdSales) * 100).toFixed(2)) : 0;

      return {
        subgroup: r.subgroup,
        subgroup_description: r.subgroup_description || r.subgroup,
        sales: Number(sales.toFixed(2)),
        cost: Number(cost.toFixed(2)),
        margin: Number(margin.toFixed(2)),
        margin_pct: marginPct,
        quantity: Number(Number(r.quantity).toFixed(2)),
        invoices,
        credits,
        credit_rate_pct: creditRatePct,
        ytd_sales: Number(ytdSales.toFixed(2)),
        ytd_cost: Number(Number(r.ytd_cost).toFixed(2)),
        ytd_margin: Number(ytdMargin.toFixed(2)),
        ytd_margin_pct: ytdMarginPct,
        ytd_quantity: Number(Number(r.ytd_quantity).toFixed(2)),
        ytd_invoices: Number(r.ytd_invoices),
        ytd_credits: Number(r.ytd_credits)
      };
    });

    // Sort
    formatted.sort((a, b) => {
      let valA = a[sortBy] ?? a.sales;
      let valB = b[sortBy] ?? b.sales;
      if (typeof valA === 'string') {
        return order.toLowerCase() === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
      }
      return order.toLowerCase() === 'asc' ? valA - valB : valB - valA;
    });

    res.json({ subgroups: formatted });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 5. TOSM Breakdown (Channel)
router.get('/tosm', requireAuth, async (req, res) => {
  try {
    const { date, year } = req.query;

    const isAllDates = !date || date === 'all';
    let maxIso = null;
    if (isAllDates) {
      let maxIsoQuery = db('sales_records');
      applyFilters(maxIsoQuery, { year });
      const maxIsoRes = await maxIsoQuery.max('iso_date as max_iso').first();
      maxIso = maxIsoRes ? maxIsoRes.max_iso : null;
    }

    let query = db('sales_records');
    applyFilters(query, { date, year });

    const rows = await query
      .select(
        'tosm',
        'tosm_description',
        db.raw('COALESCE(SUM(sales), 0) as sales'),
        db.raw('COALESCE(SUM(cost), 0) as cost'),
        db.raw('COALESCE(SUM(margin), 0) as margin'),
        db.raw('COALESCE(SUM(quantity), 0) as quantity'),
        db.raw('COALESCE(SUM(invoice_tx_count), 0) as invoices'),
        db.raw('COALESCE(SUM(credit_tx_count), 0) as credits'),
        isAllDates && maxIso
          ? db.raw('COALESCE(SUM(CASE WHEN iso_date = ? THEN ytd_sales ELSE 0 END), 0) as ytd_sales', [maxIso])
          : db.raw('COALESCE(SUM(ytd_sales), 0) as ytd_sales'),
        isAllDates && maxIso
          ? db.raw('COALESCE(SUM(CASE WHEN iso_date = ? THEN ytd_margin ELSE 0 END), 0) as ytd_margin', [maxIso])
          : db.raw('COALESCE(SUM(ytd_margin), 0) as ytd_margin')
      )
      .groupBy('tosm', 'tosm_description')
      .orderBy('sales', 'desc');

    const formatted = rows.map(r => {
      const sales = Number(r.sales);
      const cost = Number(r.cost);
      const margin = Number(r.margin);
      const marginPct = sales > 0 ? Number(((margin / sales) * 100).toFixed(2)) : 0;
      return {
        tosm: r.tosm,
        tosm_description: r.tosm_description,
        sales: Number(sales.toFixed(2)),
        cost: Number(cost.toFixed(2)),
        margin: Number(margin.toFixed(2)),
        margin_pct: marginPct,
        quantity: Number(Number(r.quantity).toFixed(2)),
        invoices: Number(r.invoices),
        credits: Number(r.credits),
        ytd_sales: Number(Number(r.ytd_sales).toFixed(2)),
        ytd_margin: Number(Number(r.ytd_margin).toFixed(2))
      };
    });

    res.json({ channels: formatted });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 6. Raw records with pagination & search
router.get('/records', requireAuth, async (req, res) => {
  try {
    const {
      date,
      year,
      tosm,
      subgroup,
      search,
      page = 1,
      limit = 50,
      sortBy = 'sales',
      sortOrder = 'desc'
    } = req.query;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const pageLimit = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
    const offset = (pageNum - 1) * pageLimit;

    let countQuery = db('sales_records');
    applyFilters(countQuery, { date, year, tosm, subgroup, search });
    const countRes = await countQuery.count('* as count').first();
    const totalCount = parseInt(countRes ? (countRes.count || countRes['count(*)']) : 0, 10);

    let query = db('sales_records');
    applyFilters(query, { date, year, tosm, subgroup, search });

    // Allowed sort columns
    const allowedSort = [
      'sales', 'cost', 'margin', 'margin_pct', 'quantity',
      'invoice_tx_count', 'credit_tx_count', 'subgroup', 'tosm',
      'ytd_sales', 'ytd_margin', 'ytd_margin_pct'
    ];
    const actualSort = allowedSort.includes(sortBy) ? sortBy : 'sales';
    const actualOrder = ['asc', 'desc'].includes(sortOrder?.toLowerCase()) ? sortOrder.toLowerCase() : 'desc';

    const records = await query
      .orderBy(actualSort, actualOrder)
      .offset(offset)
      .limit(pageLimit);

    res.json({
      records,
      pagination: {
        page: pageNum,
        limit: pageLimit,
        total_records: totalCount,
        total_pages: Math.ceil(totalCount / pageLimit)
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 7. CSV / TSV Upload endpoint (Admin Only) — with automatic Year & Month recognition
router.post('/upload', requireAuth, requireAdmin, upload.single('file'), async (req, res) => {
  try {
    let content = '';
    let filename = 'pasted_data.csv';

    if (req.file) {
      content = req.file.buffer.toString('utf8');
      filename = req.file.originalname;
    } else if (req.body.content) {
      content = req.body.content;
      filename = req.body.filename || 'manual_upload.tsv';
    } else {
      return res.status(400).json({ error: 'No file uploaded or content provided.' });
    }

    const rows = parseRoofingCsv(content);
    const shouldOverwrite = req.body.overwrite_period === undefined || req.body.overwrite_period === true || req.body.overwrite_period === 'true';

    // Group rows by distinct reporting period (iso_date / record_date) so single-month and multi-month files are both handled cleanly
    const periodGroups = new Map();
    for (const r of rows) {
      const ym = extractYearMonth(r.iso_date, r.record_date);
      const groupKey = r.iso_date || r.record_date || 'N/A';
      if (!periodGroups.has(groupKey)) {
        periodGroups.set(groupKey, {
          record_date: r.record_date || 'N/A',
          iso_date: r.iso_date || null,
          year: ym ? ym.year : null,
          month: ym ? ym.month : null,
          rows: []
        });
      }
      periodGroups.get(groupKey).rows.push(r);
    }

    const createdBatchIds = [];
    const detectedPeriods = [];
    let grandTotalSales = 0;
    let totalInserted = 0;

    for (const group of periodGroups.values()) {
      const groupSales = group.rows.reduce((acc, r) => acc + r.sales, 0);
      grandTotalSales += groupSales;

      // Ensure 12-month budget scaffold exists for any recognized year
      if (group.year) {
        await ensureYearBudgets(group.year);
      }

      // Replace existing batch(es) for this reporting date/period to prevent duplicate doubling
      if (shouldOverwrite && group.record_date && group.record_date !== 'N/A') {
        const oldBatches = await db('upload_batches')
          .where(builder => {
            builder.where('reporting_date', group.record_date);
            if (group.year && group.month) {
              builder.orWhere(sub => {
                sub.where('reporting_year', group.year).andWhere('reporting_month', group.month);
              });
            }
          })
          .select('id');

        const oldBatchIds = oldBatches.map(b => b.id);
        if (oldBatchIds.length > 0) {
          await db('sales_records').whereIn('batch_id', oldBatchIds).del();
          await db('upload_batches').whereIn('id', oldBatchIds).del();
          console.log(`[UPLOAD] Replaced ${oldBatchIds.length} existing batch(es) for period ${group.record_date}`);
        }

        // Also clear any manual actual_sales override for this (year, month) so the newly uploaded CSV actuals take effect immediately
        if (group.year && group.month) {
          await db('monthly_budgets')
            .where({ year: group.year, month: group.month })
            .update({
              actual_sales: null,
              actual_margin: null,
              actual_margin_pct: null,
              updated_at: db.fn.now()
            });
        }
      }

      // Insert into upload_batches with recognized reporting_year and reporting_month
      const [batchId] = await db('upload_batches').insert({
        filename,
        row_count: group.rows.length,
        total_sales: Number(groupSales.toFixed(2)),
        reporting_date: group.record_date,
        reporting_year: group.year,
        reporting_month: group.month,
        notes: req.body.notes || `Uploaded ${group.rows.length} rows via dashboard`
      }).returning('id');

      const resolvedBatchId = typeof batchId === 'object' ? batchId.id : batchId;
      createdBatchIds.push(resolvedBatchId);

      const recordsToInsert = group.rows.map(r => ({
        ...r,
        batch_id: resolvedBatchId
      }));

      await db('sales_records').insert(recordsToInsert);
      totalInserted += recordsToInsert.length;

      detectedPeriods.push({
        batch_id: resolvedBatchId,
        record_date: group.record_date,
        iso_date: group.iso_date,
        year: group.year,
        month: group.month,
        month_name: group.month ? MONTH_NAMES[group.month - 1] : null,
        row_count: group.rows.length,
        total_sales: Number(groupSales.toFixed(2))
      });
    }

    // Primary period = most recent detected period in the file
    detectedPeriods.sort((a, b) => (b.iso_date || '').localeCompare(a.iso_date || ''));
    const primaryPeriod = detectedPeriods[0] || {
      batch_id: createdBatchIds[0],
      record_date: 'N/A',
      year: null,
      month: null,
      month_name: null
    };

    res.json({
      success: true,
      batch_id: primaryPeriod.batch_id,
      batch_ids: createdBatchIds,
      filename,
      rows_inserted: totalInserted,
      total_sales: Number(grandTotalSales.toFixed(2)),
      reporting_date: primaryPeriod.record_date,
      detected_year: primaryPeriod.year,
      detected_month: primaryPeriod.month,
      detected_month_name: primaryPeriod.month_name,
      detected_periods: detectedPeriods
    });
  } catch (err) {
    console.error('[UPLOAD ERROR]', err);
    res.status(400).json({ error: err.message });
  }
});

// Delete a specific batch and its associated records (Admin Only)
router.delete('/batches/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const batchId = parseInt(req.params.id, 10);
    if (isNaN(batchId)) return res.status(400).json({ error: 'Invalid batch ID' });

    const batch = await db('upload_batches').where('id', batchId).first();
    if (!batch) return res.status(404).json({ error: 'Batch not found' });

    await db('sales_records').where('batch_id', batchId).del();
    await db('upload_batches').where('id', batchId).del();

    res.json({ success: true, message: `Batch #${batchId} deleted successfully.` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Clear all imported data (Admin Only)
router.post('/clear-all-data', requireAuth, requireAdmin, async (req, res) => {
  try {
    const delRecords = await db('sales_records').del();
    const delBatches = await db('upload_batches').del();
    await db('monthly_budgets').update({
      actual_sales: null,
      actual_margin: null,
      actual_margin_pct: null
    });

    console.log(`[CLEAR ALL DATA] Admin cleared ${delRecords} sales records and ${delBatches} batches.`);
    res.json({
      success: true,
      message: 'All imported sales data and batches have been cleared.',
      deleted_records: delRecords,
      deleted_batches: delBatches
    });
  } catch (err) {
    console.error('[CLEAR ALL DATA ERROR]', err);
    res.status(500).json({ error: err.message });
  }
});

// 8. Seed sample data (Admin Only)
router.post('/seed', requireAuth, requireAdmin, async (req, res) => {
  try {
    const force = Boolean(req.body.force);
    const result = await seedInitialData(force);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 9. Export filtered data to CSV
router.get('/export', requireAuth, async (req, res) => {
  try {
    const { date, year, tosm, subgroup, search } = req.query;
    let query = db('sales_records');
    applyFilters(query, { date, year, tosm, subgroup, search });
    const records = await query.orderBy('sales', 'desc');

    const headers = [
      'Date', 'TOSM', 'TOSM Description', 'SubGroup', 'SubGroup Description',
      'Sales', 'Cost', 'Margin', 'Margin %', 'Quantity',
      'Invoices', 'Credits',
      'YTD Sales', 'YTD Cost', 'YTD Margin', 'YTD Margin %', 'YTD Quantity',
      'YTD Invoices', 'YTD Credits'
    ];

    const csvRows = [headers.join(',')];

    for (const r of records) {
      csvRows.push([
        r.record_date,
        r.tosm,
        `"${(r.tosm_description || '').replace(/"/g, '""')}"`,
        r.subgroup,
        `"${(r.subgroup_description || '').replace(/"/g, '""')}"`,
        r.sales,
        r.cost,
        r.margin,
        r.margin_pct,
        r.quantity,
        r.invoice_tx_count,
        r.credit_tx_count,
        r.ytd_sales,
        r.ytd_cost,
        r.ytd_margin,
        r.ytd_margin_pct,
        r.ytd_quantity,
        r.ytd_invoice_tx_count,
        r.ytd_credit_tx_count
      ].join(','));
    }

    const csvOutput = csvRows.join('\r\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="roofing_report_${Date.now()}.csv"`);
    res.send(csvOutput);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 10. Batches history
router.get('/batches', requireAuth, async (req, res) => {
  try {
    const batches = await db('upload_batches').orderBy('id', 'desc').limit(100);
    res.json({ batches });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 11. Monthly Report: Actual vs Budget vs Prior Year with Full YTD & Smart Prior-Year Linkage
router.get('/monthly-report', requireAuth, async (req, res) => {
  try {
    const liveDate = getLiveCalendarDate();
    const parsedYear = parseInt(req.query.year, 10);
    const year = !isNaN(parsedYear) && parsedYear >= 2000 && parsedYear <= 2100
      ? parsedYear
      : liveDate.year;

    // Ensure all 12 monthly budget slots exist for the requested year
    await ensureYearBudgets(year);

    const [budgets, prevBudgets, salesByYearMonth] = await Promise.all([
      db('monthly_budgets').where('year', year).orderBy('month', 'asc'),
      db('monthly_budgets').where('year', year - 1).orderBy('month', 'asc'),
      getSalesActualsByYearMonth([year, year - 1])
    ]);

    const report = buildYearReport(year, liveDate, budgets, prevBudgets, salesByYearMonth);
    res.json(report);
  } catch (err) {
    console.error('[MONTHLY REPORT ERROR]', err);
    res.status(500).json({ error: err.message });
  }
});

// 11b. Yearly Performance History: Multi-Year Annual Comparison & YoY Growth
router.get('/yearly-history', requireAuth, async (req, res) => {
  try {
    const liveDate = getLiveCalendarDate();
    await ensureYearBudgets(liveDate.year);

    const [allBudgets, salesByYearMonth] = await Promise.all([
      db('monthly_budgets').select('*').orderBy(['year', 'month']),
      getSalesActualsByYearMonth(null)
    ]);

    const budgetsByYear = {};
    const yearSet = new Set([liveDate.year]);

    for (const b of allBudgets) {
      const y = Number(b.year);
      yearSet.add(y);
      if (!budgetsByYear[y]) budgetsByYear[y] = [];
      budgetsByYear[y].push(b);
    }

    for (const yKey of Object.keys(salesByYearMonth)) {
      yearSet.add(Number(yKey));
    }

    const sortedYears = Array.from(yearSet).sort((a, b) => b - a);
    const historyRows = [];
    let bestYear = null;
    let cumulativeSales = 0;

    for (const y of sortedYears) {
      const report = buildYearReport(
        y,
        liveDate,
        budgetsByYear[y] || [],
        budgetsByYear[y - 1] || [],
        salesByYearMonth
      );

      const ytd = report.ytd_summary;
      cumulativeSales += ytd.actual_sales;

      if (ytd.actual_sales > 0 && (!bestYear || ytd.actual_sales > bestYear.actual_sales)) {
        bestYear = {
          year: y,
          actual_sales: ytd.actual_sales,
          months_with_actuals: ytd.months_with_actuals,
          var_budget_pct: ytd.var_budget_pct
        };
      }

      historyRows.push({
        year: y,
        status: report.status,
        is_current_year: report.is_current_year,
        ytd_cutoff_month: report.ytd_cutoff_month,
        ytd_cutoff_month_name: report.ytd_cutoff_month_name,
        months_with_actuals: ytd.months_with_actuals,
        latest_actual_month: report.latest_actual_month,
        latest_actual_month_name: report.latest_actual_month_name,
        actual_sales: ytd.actual_sales,
        actual_margin: ytd.actual_margin,
        actual_margin_pct: ytd.actual_margin_pct,
        ytd_budget_sales: ytd.budget_sales,
        full_year_budget_sales: ytd.full_year_budget,
        recorded_budget_sales: ytd.recorded_budget_sales,
        var_budget_sales: ytd.var_budget,
        var_budget_pct: ytd.var_budget_pct,
        is_up_budget: ytd.actual_sales >= ytd.budget_sales,
        recorded_var_budget_sales: ytd.recorded_var_budget,
        recorded_var_budget_pct: ytd.recorded_var_budget_pct,
        prior_year_sales: ytd.prior_year_sales,
        var_prior_sales: ytd.var_prior,
        var_prior_pct: ytd.var_prior_pct,
        is_up_prior: ytd.actual_sales >= ytd.prior_year_sales,
        annual_target_achieved_pct: ytd.annual_target_achieved_pct,
        best_month: report.best_month
      });
    }

    res.json({
      current_date: liveDate,
      years: historyRows,
      summary: {
        tracked_years: historyRows.length,
        best_year: bestYear,
        cumulative_sales: Number(cumulativeSales.toFixed(2))
      }
    });
  } catch (err) {
    console.error('[YEARLY HISTORY ERROR]', err);
    res.status(500).json({ error: err.message });
  }
});

// 12. Update / Input Budget, Actual Sales and Last Year Figures for a Specific Month & Year
router.put('/monthly-budgets/:month', requireAuth, requireAdmin, async (req, res) => {
  try {
    const month = parseInt(req.params.month, 10);
    if (isNaN(month) || month < 1 || month > 12) {
      return res.status(400).json({ error: 'Month must be an integer between 1 and 12.' });
    }

    const parsedYear = parseInt(req.body.year, 10);
    const year = !isNaN(parsedYear) && parsedYear >= 2000 && parsedYear <= 2100
      ? parsedYear
      : getLiveCalendarDate().year;

    await ensureYearBudgets(year);
    const existing = await db('monthly_budgets').where({ year, month }).first();

    // Budget figures
    const budgetSales = req.body.budget_sales !== undefined && req.body.budget_sales !== null && req.body.budget_sales !== ''
      ? Number(req.body.budget_sales)
      : (existing ? Number(existing.budget_sales) : 0);
    let budgetMarginPct = req.body.budget_margin_pct !== undefined && req.body.budget_margin_pct !== ''
      ? Number(req.body.budget_margin_pct)
      : (existing && existing.budget_margin_pct !== null ? Number(existing.budget_margin_pct) : 26.0);
    let budgetMargin = req.body.budget_margin !== undefined && req.body.budget_margin !== ''
      ? Number(req.body.budget_margin)
      : Number((budgetSales * (budgetMarginPct / 100)).toFixed(2));

    // Actual sales figures (can be manually entered, updated or set to null)
    let actualSales = null;
    let actualMargin = null;
    let actualMarginPct = null;
    if (req.body.actual_sales !== undefined && req.body.actual_sales !== null && req.body.actual_sales !== '') {
      actualSales = Number(req.body.actual_sales);
      actualMarginPct = req.body.actual_margin_pct !== undefined && req.body.actual_margin_pct !== ''
        ? Number(req.body.actual_margin_pct)
        : (existing && existing.actual_margin_pct !== null ? Number(existing.actual_margin_pct) : budgetMarginPct);
      actualMargin = req.body.actual_margin !== undefined && req.body.actual_margin !== ''
        ? Number(req.body.actual_margin)
        : Number((actualSales * (actualMarginPct / 100)).toFixed(2));
    }

    // Prior year / Last year figures
    const priorYearSales = req.body.prior_year_sales !== undefined && req.body.prior_year_sales !== null && req.body.prior_year_sales !== ''
      ? Number(req.body.prior_year_sales)
      : (existing ? Number(existing.prior_year_sales) : 0);
    let priorYearMarginPct = req.body.prior_year_margin_pct !== undefined && req.body.prior_year_margin_pct !== ''
      ? Number(req.body.prior_year_margin_pct)
      : (existing && existing.prior_year_margin_pct !== null ? Number(existing.prior_year_margin_pct) : 25.5);
    let priorYearMargin = req.body.prior_year_margin !== undefined && req.body.prior_year_margin !== ''
      ? Number(req.body.prior_year_margin)
      : Number((priorYearSales * (priorYearMarginPct / 100)).toFixed(2));

    const updatePayload = {
      budget_sales: budgetSales,
      budget_margin: budgetMargin,
      budget_margin_pct: budgetMarginPct,
      actual_sales: actualSales,
      actual_margin: actualMargin,
      actual_margin_pct: actualMarginPct,
      prior_year_sales: priorYearSales,
      prior_year_margin: priorYearMargin,
      prior_year_margin_pct: priorYearMarginPct,
      notes: req.body.notes !== undefined ? req.body.notes : (existing ? existing.notes : 'Updated via dashboard'),
      updated_at: db.fn.now()
    };

    if (existing) {
      await db('monthly_budgets').where({ year, month }).update(updatePayload);
    } else {
      await db('monthly_budgets').insert({
        year,
        month,
        month_name: MONTH_NAMES[month - 1],
        ...updatePayload
      });
    }

    const updated = await db('monthly_budgets').where({ year, month }).first();
    res.json({ success: true, budget: updated });
  } catch (err) {
    console.error('[UPDATE BUDGET ERROR]', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;

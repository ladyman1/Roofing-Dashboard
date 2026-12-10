// Roofing Department Dashboard Controller
document.addEventListener('DOMContentLoaded', () => {
  const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  const MONTH_NAME_MAP = {
    jan: 1, january: 1,
    feb: 2, february: 2,
    mar: 3, march: 3,
    apr: 4, april: 4,
    may: 5,
    jun: 6, june: 6,
    jul: 7, july: 7,
    aug: 8, august: 8,
    sep: 9, sept: 9, september: 9,
    oct: 10, october: 10,
    nov: 11, november: 11,
    dec: 12, december: 12
  };

  function getLiveDate() {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const day = now.getDate();
    const monthName = MONTH_NAMES[month - 1];
    return {
      year,
      month,
      day,
      monthName,
      dateKey: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      label: `${day} ${monthName.slice(0, 3)} ${year}`
    };
  }

  const initialLive = getLiveDate();

  // Theme State (Default is 'light' / White View)
  let currentTheme = localStorage.getItem('roofing_theme') || 'light';

  // Dashboard Data State & Auth
  const state = {
    token: localStorage.getItem('roofing_token') || null,
    user: JSON.parse(localStorage.getItem('roofing_user') || 'null'),
    activeTab: 'overview', // 'overview' | 'monthly' | 'history'
    overviewYear: String(initialLive.year),
    date: 'all',
    tosm: 'all',
    subgroup: 'all',
    search: '',
    sortBy: 'sales',
    sortOrder: 'desc',
    selectedFile: null,
    subgroupsData: [],
    subgroupOptions: [],
    kpisData: null,
    availableYears: [initialLive.year],
    selectedYear: initialLive.year,
    monthlyReportData: null,
    monthlyFocus: String(initialLive.month), // Defaults to current live calendar month forever
    lineChartMode: 'monthly', // 'monthly' | 'ytd'
    yearlyHistoryData: null,
    editModalReportCache: null,
    userPinnedPeriod: false,
    lastLiveDateKey: initialLive.dateKey
  };

  // Chart instances
  let chartRevMarginInstance = null;
  let chartChannelInstance = null;
  let chartMarginRankInstance = null;
  let chartReturnRiskInstance = null;
  let chartBudgetComparisonInstance = null;
  let chartYearlyHistoryInstance = null;

  // Currency & number formatters
  const formatCurrency = (val) => {
    if (val === null || val === undefined) return '—';
    const num = Number(val) || 0;
    return new Intl.NumberFormat('en-GB', {
      style: 'currency',
      currency: 'GBP',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(num);
  };

  const formatShortCurrency = (val) => {
    if (val === null || val === undefined) return '—';
    const num = Number(val) || 0;
    if (Math.abs(num) >= 1000000) return `£${(num / 1000000).toFixed(1)}m`;
    if (Math.abs(num) >= 1000) return `£${(num / 1000).toFixed(1)}k`;
    return formatCurrency(num);
  };

  const formatNumber = (val, decimals = 0) => {
    if (val === null || val === undefined) return '—';
    const num = Number(val) || 0;
    return new Intl.NumberFormat('en-GB', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    }).format(num);
  };

  const formatPct = (val, withSign = false) => {
    if (val === null || val === undefined) return '—';
    const num = Number(val) || 0;
    const sign = withSign && num > 0 ? '+' : '';
    return `${sign}${num.toFixed(2)}%`;
  };

  // DOM Elements
  const el = {
    btnThemeToggle: document.getElementById('btnThemeToggle'),
    themeIcon: document.getElementById('themeIcon'),
    dbBadge: document.getElementById('dbBadge'),
    dbName: document.getElementById('dbName'),
    liveDateText: document.getElementById('liveDateText'),
    overviewFilterYear: document.getElementById('overviewFilterYear'),
    filterDate: document.getElementById('filterDate'),
    filterTosm: document.getElementById('filterTosm'),
    filterSubgroup: document.getElementById('filterSubgroup'),
    filterSearch: document.getElementById('filterSearch'),
    activeSubgroupBanner: document.getElementById('activeSubgroupBanner'),
    activeSubgroupLabel: document.getElementById('activeSubgroupLabel'),
    btnClearSubgroupFilter: document.getElementById('btnClearSubgroupFilter'),
    btnTableClearSubgroup: document.getElementById('btnTableClearSubgroup'),
    btnRefresh: document.getElementById('btnRefresh'),
    btnExport: document.getElementById('btnExport'),
    btnOpenUpload: document.getElementById('btnOpenUpload'),
    btnOpenBatches: document.getElementById('btnOpenBatches'),
    tableSortBy: document.getElementById('tableSortBy'),
    chartPeriodLabel: document.getElementById('chartPeriodLabel'),

    // Views & Nav Tabs
    tabNavOverview: document.getElementById('tabNavOverview'),
    tabNavMonthly: document.getElementById('tabNavMonthly'),
    tabNavHistory: document.getElementById('tabNavHistory'),
    viewOverview: document.getElementById('viewOverview'),
    viewMonthly: document.getElementById('viewMonthly'),
    viewHistory: document.getElementById('viewHistory'),

    // Cards (Overview)
    cardSales: document.getElementById('cardSales'),
    cardYtdSales: document.getElementById('cardYtdSales'),
    cardMargin: document.getElementById('cardMargin'),
    cardCost: document.getElementById('cardCost'),
    cardMarginPct: document.getElementById('cardMarginPct'),
    cardYtdMarginPct: document.getElementById('cardYtdMarginPct'),
    lblCardInvoices: document.getElementById('lblCardInvoices'),
    cardInvoices: document.getElementById('cardInvoices'),
    cardCredits: document.getElementById('cardCredits'),
    lblCardYtdInvoices: document.getElementById('lblCardYtdInvoices'),
    cardYtdInvoices: document.getElementById('cardYtdInvoices'),
    cardCreditRate: document.getElementById('cardCreditRate'),

    // Bars
    barQuantity: document.getElementById('barQuantity'),
    barYtdQuantity: document.getElementById('barYtdQuantity'),
    barCreditSales: document.getElementById('barCreditSales'),
    barCreditPct: document.getElementById('barCreditPct'),
    barCashSales: document.getElementById('barCashSales'),
    barCashPct: document.getElementById('barCashPct'),
    kpiRecordCount: document.getElementById('kpiRecordCount'),
    kpiCreditShare: document.getElementById('kpiCreditShare'),

    // Minis
    miniCreditSales: document.getElementById('miniCreditSales'),
    miniCashSales: document.getElementById('miniCashSales'),
    miniCreditCategories: document.getElementById('miniCreditCategories'),
    miniCashCategories: document.getElementById('miniCashCategories'),

    // Subgroups Table
    subgroupsTableBody: document.getElementById('subgroupsTableBody'),
    subgroupsTableFoot: document.getElementById('subgroupsTableFoot'),

    // Monthly Report View Elements
    monthlyFilterYear: document.getElementById('monthlyFilterYear'),
    monthlyFilterMonth: document.getElementById('monthlyFilterMonth'),
    monthlyStatusBadge: document.getElementById('monthlyStatusBadge'),
    btnOpenEditBudget: document.getElementById('btnOpenEditBudget'),
    btnLineChartMonthly: document.getElementById('btnLineChartMonthly'),
    btnLineChartYtd: document.getElementById('btnLineChartYtd'),
    monthlyChartTitle: document.getElementById('monthlyChartTitle'),
    lblActualLegend: document.getElementById('lblActualLegend'),
    lblPriorYearLegend: document.getElementById('lblPriorYearLegend'),
    monthlyTableTitle: document.getElementById('monthlyTableTitle'),
    thPriorYearSales: document.getElementById('thPriorYearSales'),
    lblMonthActual: document.getElementById('lblMonthActual'),
    lblBudgetSubLabel: document.getElementById('lblBudgetSubLabel'),
    mbActualSubNote: document.getElementById('mbActualSubNote'),
    lblMonthPrior: document.getElementById('lblMonthPrior'),
    lblPriorSubLabel: document.getElementById('lblPriorSubLabel'),
    lblYtdCardTitle: document.getElementById('lblYtdCardTitle'),
    lblYtdSubLabel: document.getElementById('lblYtdSubLabel'),
    mbYtdPacingNote: document.getElementById('mbYtdPacingNote'),
    mbActualSales: document.getElementById('mbActualSales'),
    mbBudgetSales: document.getElementById('mbBudgetSales'),
    mbVarBudgetBadge: document.getElementById('mbVarBudgetBadge'),
    mbVarPriorSales: document.getElementById('mbVarPriorSales'),
    mbPriorSales: document.getElementById('mbPriorSales'),
    mbVarPriorBadge: document.getElementById('mbVarPriorBadge'),
    mbYtdActual: document.getElementById('mbYtdActual'),
    mbYtdBudget: document.getElementById('mbYtdBudget'),
    mbYtdVarianceBadge: document.getElementById('mbYtdVarianceBadge'),
    monthlyTableBody: document.getElementById('monthlyTableBody'),
    monthlyTableFoot: document.getElementById('monthlyTableFoot'),

    // Yearly Performance History Elements
    btnHistoryUpload: document.getElementById('btnHistoryUpload'),
    historySubtitleBadge: document.getElementById('historySubtitleBadge'),
    histCurrentYearLabel: document.getElementById('histCurrentYearLabel'),
    histCurrentYearSales: document.getElementById('histCurrentYearSales'),
    histCurrentYearSub: document.getElementById('histCurrentYearSub'),
    histCurrentYearBadge: document.getElementById('histCurrentYearBadge'),
    histBestYearLabel: document.getElementById('histBestYearLabel'),
    histBestYearSales: document.getElementById('histBestYearSales'),
    histTotalSales: document.getElementById('histTotalSales'),
    histTrackedYearsCount: document.getElementById('histTrackedYearsCount'),
    yearlyHistoryTableBody: document.getElementById('yearlyHistoryTableBody'),

    // Edit Budget Modal
    editBudgetModal: document.getElementById('editBudgetModal'),
    btnCloseEditBudget: document.getElementById('btnCloseEditBudget'),
    btnCancelEditBudget: document.getElementById('btnCancelEditBudget'),
    formEditBudget: document.getElementById('formEditBudget'),
    editSelectYear: document.getElementById('editSelectYear'),
    editSelectMonth: document.getElementById('editSelectMonth'),
    editBudgetTargetHeading: document.getElementById('editBudgetTargetHeading'),
    editActualHeading: document.getElementById('editActualHeading'),
    editPriorYearHeading: document.getElementById('editPriorYearHeading'),
    editPriorYearHint: document.getElementById('editPriorYearHint'),
    inputBudgetSales: document.getElementById('inputBudgetSales'),
    inputActualSales: document.getElementById('inputActualSales'),
    inputPriorSales: document.getElementById('inputPriorSales'),
    inputBudgetNotes: document.getElementById('inputBudgetNotes'),
    editBudgetStatus: document.getElementById('editBudgetStatus'),

    // Upload & Batches Modals
    uploadModal: document.getElementById('uploadModal'),
    btnCloseUpload: document.getElementById('btnCloseUpload'),
    btnCancelUpload: document.getElementById('btnCancelUpload'),
    tabBtnFile: document.getElementById('tabBtnFile'),
    tabBtnPaste: document.getElementById('tabBtnPaste'),
    tabContentFile: document.getElementById('tabContentFile'),
    tabContentPaste: document.getElementById('tabContentPaste'),
    dropzone: document.getElementById('dropzone'),
    fileInput: document.getElementById('fileInput'),
    selectedFileInfo: document.getElementById('selectedFileInfo'),
    selectedFileName: document.getElementById('selectedFileName'),
    selectedFileSize: document.getElementById('selectedFileSize'),
    btnRemoveFile: document.getElementById('btnRemoveFile'),
    pasteContent: document.getElementById('pasteContent'),
    uploadDetectedPeriodBanner: document.getElementById('uploadDetectedPeriodBanner'),
    uploadDetectedPeriodText: document.getElementById('uploadDetectedPeriodText'),
    btnSubmitUpload: document.getElementById('btnSubmitUpload'),
    btnResetSeed: document.getElementById('btnResetSeed'),
    btnClearAllData: document.getElementById('btnClearAllData'),
    uploadStatus: document.getElementById('uploadStatus'),

    batchesModal: document.getElementById('batchesModal'),
    btnCloseBatches: document.getElementById('btnCloseBatches'),
    btnDismissBatches: document.getElementById('btnDismissBatches'),
    btnClearAllBatches: document.getElementById('btnClearAllBatches'),
    batchesDbDialect: document.getElementById('batchesDbDialect'),
    batchesTableBody: document.getElementById('batchesTableBody'),

    // Auth & Navigation User Controls
    btnManageUsers: document.getElementById('btnManageUsers'),
    userProfileChip: document.getElementById('userProfileChip'),
    navUsername: document.getElementById('navUsername'),
    navUserRoleBadge: document.getElementById('navUserRoleBadge'),
    btnLogout: document.getElementById('btnLogout'),

    // Login Modal
    loginModal: document.getElementById('loginModal'),
    formLogin: document.getElementById('formLogin'),
    loginUsername: document.getElementById('loginUsername'),
    loginPassword: document.getElementById('loginPassword'),
    loginAlert: document.getElementById('loginAlert'),
    btnLoginSubmit: document.getElementById('btnLoginSubmit'),

    // User Management Modal
    userManagementModal: document.getElementById('userManagementModal'),
    btnCloseUserManagement: document.getElementById('btnCloseUserManagement'),
    btnDismissUserManagement: document.getElementById('btnDismissUserManagement'),
    formAddUser: document.getElementById('formAddUser'),
    newUserUsername: document.getElementById('newUserUsername'),
    newUserFullName: document.getElementById('newUserFullName'),
    newUserPassword: document.getElementById('newUserPassword'),
    newUserRole: document.getElementById('newUserRole'),
    addUserAlert: document.getElementById('addUserAlert'),
    btnCreateUser: document.getElementById('btnCreateUser'),
    userCountBadge: document.getElementById('userCountBadge'),
    usersTableBody: document.getElementById('usersTableBody'),

    // Reset Password Modal
    resetPasswordModal: document.getElementById('resetPasswordModal'),
    btnCloseResetPassword: document.getElementById('btnCloseResetPassword'),
    btnCancelResetPassword: document.getElementById('btnCancelResetPassword'),
    formResetPassword: document.getElementById('formResetPassword'),
    resetPasswordUserId: document.getElementById('resetPasswordUserId'),
    resetPasswordInput: document.getElementById('resetPasswordInput'),
    resetPasswordAlert: document.getElementById('resetPasswordAlert'),
    btnSaveNewPassword: document.getElementById('btnSaveNewPassword'),
    resetPasswordTitle: document.getElementById('resetPasswordTitle')
  };

  // --- Theme Management (Light by default) ---
  function applyTheme(theme) {
    currentTheme = theme;
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
      el.themeIcon.className = 'fa-solid fa-sun text-amber-400';
      el.btnThemeToggle.title = 'Switch to Light View';
    } else {
      document.documentElement.classList.remove('dark');
      el.themeIcon.className = 'fa-solid fa-moon text-sky-600';
      el.btnThemeToggle.title = 'Switch to Dark View';
    }
    localStorage.setItem('roofing_theme', theme);
  }

  function toggleTheme() {
    const nextTheme = currentTheme === 'dark' ? 'light' : 'dark';
    applyTheme(nextTheme);
    renderCharts();
    if (state.activeTab === 'monthly') {
      renderBudgetLineChart();
    }
    if (state.activeTab === 'history') {
      renderYearlyHistoryChart();
    }
    if (state.kpisData) {
      renderChannelChart(state.kpisData.period?.credit_sales, state.kpisData.period?.cash_sales);
    }
  }

  el.btnThemeToggle.addEventListener('click', toggleTheme);
  applyTheme(currentTheme);

  // Live Date Badge & Automatic Calendar Rollover Watcher
  function updateLiveDateDisplay() {
    const live = getLiveDate();
    if (el.liveDateText) {
      el.liveDateText.textContent = live.label;
    }
    return live;
  }

  async function checkCalendarRollover() {
    const live = updateLiveDateDisplay();
    if (live.dateKey !== state.lastLiveDateKey) {
      const prevParts = state.lastLiveDateKey.split('-').map(Number);
      const prevYear = prevParts[0];
      const prevMonth = prevParts[1];
      state.lastLiveDateKey = live.dateKey;

      const monthOrYearChanged = live.year !== prevYear || live.month !== prevMonth;
      if (monthOrYearChanged && !state.userPinnedPeriod) {
        state.selectedYear = live.year;
        state.overviewYear = String(live.year);
        state.monthlyFocus = String(live.month);
        if (state.token) {
          await loadYears();
          await loadDates();
          await reloadAll();
        }
      }
    }
  }

  updateLiveDateDisplay();
  setInterval(checkCalendarRollover, 60000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) checkCalendarRollover();
  });

  // Helper to get active theme chart colors
  function getChartColors() {
    const isDark = currentTheme === 'dark';
    return {
      textColor: isDark ? '#94a3b8' : '#475569',
      headingColor: isDark ? '#cbd5e1' : '#1e293b',
      gridColor: isDark ? 'rgba(51, 65, 85, 0.35)' : 'rgba(226, 232, 240, 0.8)',
      donutBorder: isDark ? '#0f172a' : '#ffffff',
      isDark
    };
  }

  // --- Authentication & Role-Based Access Control ---
  async function apiFetch(url, options = {}) {
    const headers = new Headers(options.headers || {});
    if (state.token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${state.token}`);
    }
    const updatedOptions = { ...options, headers };
    const res = await fetch(url, updatedOptions);

    if (res.status === 401) {
      handleUnauthorized('Session expired or authentication required. Please sign in.');
      throw new Error('Unauthorized');
    }
    return res;
  }

  function handleUnauthorized(msg = '') {
    state.token = null;
    state.user = null;
    localStorage.removeItem('roofing_token');
    localStorage.removeItem('roofing_user');
    applyUserPermissions(null);
    if (msg) showLoginAlert(msg, 'error');
  }

  function showLoginAlert(msg, type = 'error') {
    if (!el.loginAlert) return;
    el.loginAlert.textContent = msg;
    el.loginAlert.classList.remove('hidden');
    if (type === 'error') {
      el.loginAlert.className = 'p-3 rounded-lg text-xs bg-rose-50 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800';
    } else {
      el.loginAlert.className = 'p-3 rounded-lg text-xs bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800';
    }
  }

  function applyUserPermissions(user) {
    if (!user) {
      if (el.loginModal) el.loginModal.classList.remove('hidden');
      if (el.userProfileChip) el.userProfileChip.classList.add('hidden');
      return;
    }

    if (el.loginModal) el.loginModal.classList.add('hidden');
    if (el.userProfileChip) el.userProfileChip.classList.remove('hidden');
    if (el.navUsername) el.navUsername.textContent = user.full_name || user.username;

    const isAdmin = user.role === 'admin';
    if (el.navUserRoleBadge) {
      el.navUserRoleBadge.textContent = isAdmin ? 'Admin' : 'View Only';
      el.navUserRoleBadge.className = isAdmin
        ? 'text-[10px] font-bold text-sky-600 dark:text-sky-400 uppercase tracking-wider'
        : 'text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider';
    }

    // Toggle admin-only elements across the whole UI
    document.querySelectorAll('.admin-only').forEach(elem => {
      if (isAdmin) {
        elem.classList.remove('hidden');
      } else {
        elem.classList.add('hidden');
      }
    });
  }

  // --- Screen Navigation Tabs ---
  const activeTabClass = 'py-3 px-4 text-xs font-bold border-b-2 border-sky-600 text-sky-600 dark:text-sky-400 dark:border-sky-400 flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer';
  const inactiveTabClass = 'py-3 px-4 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 border-b-2 border-transparent flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer';

  function switchTab(tab) {
    state.activeTab = tab;
    el.tabNavOverview.className = tab === 'overview' ? activeTabClass : inactiveTabClass;
    el.tabNavMonthly.className = tab === 'monthly' ? activeTabClass : inactiveTabClass;
    if (el.tabNavHistory) el.tabNavHistory.className = tab === 'history' ? activeTabClass : inactiveTabClass;

    el.viewOverview.classList.toggle('hidden', tab !== 'overview');
    el.viewMonthly.classList.toggle('hidden', tab !== 'monthly');
    if (el.viewHistory) el.viewHistory.classList.toggle('hidden', tab !== 'history');

    if (tab === 'overview') {
      renderCharts();
    } else if (tab === 'monthly') {
      loadMonthlyReport();
    } else if (tab === 'history') {
      loadYearlyHistory();
    }
  }

  el.tabNavOverview.addEventListener('click', () => switchTab('overview'));
  el.tabNavMonthly.addEventListener('click', () => switchTab('monthly'));
  if (el.tabNavHistory) {
    el.tabNavHistory.addEventListener('click', () => switchTab('history'));
  }

  // 1. Fetch Health
  async function loadHealth() {
    try {
      const res = await fetch('/api/health');
      const data = await res.json();
      if (data.status === 'ok') {
        const isPg = data.is_postgres;
        el.dbName.textContent = isPg ? 'PostgreSQL' : 'SQLite';
        if (isPg) {
          el.dbBadge.className = 'text-xs px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800/60 font-mono font-semibold flex items-center gap-1.5';
        }
      }
    } catch (e) {
      console.warn('Could not check health endpoint', e);
    }
  }

  // 2a. Fetch Available Years
  async function loadYears() {
    try {
      const live = getLiveDate();
      const res = await apiFetch('/api/years');
      const data = await res.json();
      const yearSet = new Set([live.year, ...(data.years || []).map(Number)]);
      if (state.selectedYear) yearSet.add(Number(state.selectedYear));

      const sortedYears = Array.from(yearSet).filter(y => !isNaN(y)).sort((a, b) => b - a);
      state.availableYears = sortedYears;

      // Populate Monthly Tab Year Selector
      if (el.monthlyFilterYear) {
        el.monthlyFilterYear.innerHTML = sortedYears.map(y => {
          const tag = y === live.year ? ' (Current)' : '';
          return `<option value="${y}" ${y === state.selectedYear ? 'selected' : ''}>${y}${tag}</option>`;
        }).join('');
        el.monthlyFilterYear.value = String(state.selectedYear);
      }

      // Populate Overview Tab Year Selector
      if (el.overviewFilterYear) {
        const opts = sortedYears.map(y => {
          const tag = y === live.year ? ' (Current)' : '';
          return `<option value="${y}" ${String(y) === String(state.overviewYear) ? 'selected' : ''}>${y}${tag}</option>`;
        });
        opts.push(`<option value="all" ${state.overviewYear === 'all' ? 'selected' : ''}>All Years</option>`);
        el.overviewFilterYear.innerHTML = opts.join('');
        el.overviewFilterYear.value = String(state.overviewYear);
      }
    } catch (e) {
      console.warn('Could not load available years', e);
    }
  }

  // 2b. Fetch Dates (scoped to selected Overview Year)
  async function loadDates(preferredDate = null) {
    try {
      const live = getLiveDate();
      const params = new URLSearchParams();
      if (state.overviewYear && state.overviewYear !== 'all') {
        params.append('year', state.overviewYear);
      }
      const res = await apiFetch(`/api/dates?${params.toString()}`);
      const data = await res.json();
      const dates = data.dates || [];

      const yearLabel = state.overviewYear === 'all'
        ? 'All Years'
        : (Number(state.overviewYear) === live.year
          ? `Full YTD ${state.overviewYear} (Jan - ${live.monthName.slice(0, 3)})`
          : `Full Year ${state.overviewYear}`);

      if (dates.length > 0) {
        const targetDate = preferredDate !== null ? preferredDate : state.date;
        el.filterDate.innerHTML = `<option value="all">${yearLabel} — All Uploaded Months</option>`;

        let matchedExisting = targetDate === 'all';
        let currentMonthDateVal = null;

        dates.forEach((d) => {
          const opt = document.createElement('option');
          opt.value = d.date;
          const prettyLabel = d.month_name && d.year ? `${d.month_name} ${d.year} (${d.date})` : d.date;
          opt.textContent = prettyLabel;
          if (d.year === live.year && d.month === live.month) {
            currentMonthDateVal = d.date;
          }
          if (targetDate && targetDate !== 'all' && targetDate === d.date) {
            opt.selected = true;
            matchedExisting = true;
          }
          el.filterDate.appendChild(opt);
        });

        if (!matchedExisting) {
          // Default to current month's uploaded period if available, otherwise Full YTD ('all')
          el.filterDate.value = currentMonthDateVal || 'all';
        } else {
          el.filterDate.value = targetDate;
        }
        state.date = el.filterDate.value;
      } else {
        el.filterDate.innerHTML = `<option value="all">No Data Uploaded for ${state.overviewYear === 'all' ? 'Any Year' : state.overviewYear}</option>`;
        state.date = 'all';
      }
    } catch (e) {
      console.warn('Could not load dates', e);
    }
  }

  // 2c. Fetch SubGroup Dropdown Options (unfiltered catalog for active Year/Period/Channel)
  async function loadSubgroupOptions() {
    if (!el.filterSubgroup) return;
    try {
      const params = new URLSearchParams();
      if (state.date) params.append('date', state.date);
      if (state.overviewYear && state.overviewYear !== 'all') params.append('year', state.overviewYear);
      if (state.tosm && state.tosm !== 'all') params.append('tosm', state.tosm);

      const res = await apiFetch(`/api/subgroup-options?${params.toString()}`);
      const data = await res.json();
      const options = data.subgroups || [];
      state.subgroupOptions = options;

      const html = [
        '<option value="all">All SubGroups</option>',
        ...options.map(s => `<option value="${s.subgroup}">${s.subgroup} — ${s.subgroup_description}</option>`)
      ].join('');
      el.filterSubgroup.innerHTML = html;

      // Preserve active subgroup if still available in this period/year, otherwise reset
      const stillValid = state.subgroup === 'all' || options.some(s => s.subgroup === state.subgroup);
      if (!stillValid) {
        state.subgroup = 'all';
      }
      el.filterSubgroup.value = state.subgroup;
      updateActiveSubgroupBanner();
    } catch (e) {
      console.warn('Could not load subgroup options', e);
    }
  }

  function updateActiveSubgroupBanner() {
    const hasSubgroup = state.subgroup && state.subgroup !== 'all';
    const hasSearch = Boolean((state.search || '').trim());
    const isFiltered = hasSubgroup || hasSearch;

    if (el.activeSubgroupBanner && el.activeSubgroupLabel) {
      if (isFiltered) {
        const parts = [];
        if (hasSubgroup) {
          const match = state.subgroupOptions.find(s => s.subgroup === state.subgroup) ||
            state.subgroupsData.find(s => s.subgroup === state.subgroup);
          parts.push(match ? `${match.subgroup} — ${match.subgroup_description}` : state.subgroup);
        }
        if (hasSearch) {
          parts.push(`Search: "${state.search.trim()}"`);
        }
        el.activeSubgroupLabel.textContent = parts.join(' · ');
        el.activeSubgroupBanner.classList.remove('hidden');
      } else {
        el.activeSubgroupBanner.classList.add('hidden');
      }
    }

    if (el.btnTableClearSubgroup) {
      el.btnTableClearSubgroup.classList.toggle('hidden', !isFiltered);
    }
  }

  async function applySubgroupFilter(subgroupCode, { clearSearch = false, scrollToTop = false } = {}) {
    const nextVal = subgroupCode && subgroupCode !== 'all' ? String(subgroupCode).toUpperCase() : 'all';
    state.subgroup = nextVal;
    if (el.filterSubgroup) el.filterSubgroup.value = nextVal;

    if (clearSearch) {
      state.search = '';
      if (el.filterSearch) el.filterSearch.value = '';
    }

    updateActiveSubgroupBanner();
    await Promise.all([loadKpis(), loadSubgroups()]);

    if (scrollToTop && el.viewOverview) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  // 3. Fetch KPIs
  async function loadKpis() {
    try {
      const params = new URLSearchParams();
      if (state.date) params.append('date', state.date);
      if (state.overviewYear && state.overviewYear !== 'all') params.append('year', state.overviewYear);
      if (state.tosm && state.tosm !== 'all') params.append('tosm', state.tosm);
      if (state.subgroup && state.subgroup !== 'all') params.append('subgroup', state.subgroup);
      if (state.search && state.search.trim()) params.append('search', state.search.trim());

      const res = await apiFetch(`/api/kpis?${params.toString()}`);
      const data = await res.json();
      state.kpisData = data;

      const p = data.period || {};
      const y = data.ytd || {};
      const isFullYtd = state.date === 'all';

      el.cardSales.textContent = formatCurrency(p.sales);
      el.cardYtdSales.textContent = formatCurrency(y.sales);
      el.cardMargin.textContent = formatCurrency(p.margin);
      el.cardCost.textContent = formatCurrency(p.cost);
      el.cardMarginPct.textContent = formatPct(p.margin_pct);
      el.cardYtdMarginPct.textContent = formatPct(y.margin_pct);

      // Card 4: Monthly (Number of invoice transactions) & Yearly (YTD Number of invoice transactions)
      if (isFullYtd) {
        if (el.lblCardInvoices) el.lblCardInvoices.textContent = 'YTD Invoices & Returns';
        el.cardInvoices.textContent = formatNumber(y.invoices);
        el.cardCredits.textContent = `${formatNumber(y.credits)} YTD Credits`;
        if (el.lblCardYtdInvoices) el.lblCardYtdInvoices.textContent = 'Uploaded Months Sum:';
        if (el.cardYtdInvoices) el.cardYtdInvoices.textContent = formatNumber(p.invoices);
        el.cardCreditRate.textContent = formatPct(y.credit_rate_pct);
      } else {
        if (el.lblCardInvoices) el.lblCardInvoices.textContent = 'Monthly Invoices & Returns';
        el.cardInvoices.textContent = formatNumber(p.invoices);
        el.cardCredits.textContent = `${formatNumber(p.credits)} Credits`;
        if (el.lblCardYtdInvoices) el.lblCardYtdInvoices.textContent = 'YTD Invoices (Yearly):';
        if (el.cardYtdInvoices) el.cardYtdInvoices.textContent = formatNumber(y.invoices);
        el.cardCreditRate.textContent = formatPct(p.credit_rate_pct);
      }

      el.barQuantity.textContent = formatNumber(p.quantity, 2);
      el.barYtdQuantity.textContent = formatNumber(y.quantity, 2);
      el.barCreditSales.textContent = formatCurrency(p.credit_sales);
      el.barCreditPct.textContent = `${p.credit_share_pct || 0}%`;
      el.barCashSales.textContent = formatCurrency(p.cash_sales);
      el.barCashPct.textContent = `${p.cash_share_pct || 0}%`;

      el.kpiRecordCount.textContent = data.record_count || 0;
      el.kpiCreditShare.textContent = `${p.credit_share_pct || 0}%`;

      el.miniCreditSales.textContent = formatShortCurrency(p.credit_sales);
      el.miniCashSales.textContent = formatShortCurrency(p.cash_sales);
      if (el.miniCreditCategories) {
        const cc = p.credit_categories_count || 0;
        el.miniCreditCategories.textContent = `${cc} ${cc === 1 ? 'Category' : 'Categories'}`;
      }
      if (el.miniCashCategories) {
        const chc = p.cash_categories_count || 0;
        el.miniCashCategories.textContent = `${chc} ${chc === 1 ? 'Category' : 'Categories'}`;
      }

      renderChannelChart(p.credit_sales, p.cash_sales);
    } catch (e) {
      console.error('Error loading KPIs', e);
    }
  }

  // 4. Fetch Subgroups
  async function loadSubgroups() {
    try {
      const params = new URLSearchParams();
      if (state.date) params.append('date', state.date);
      if (state.overviewYear && state.overviewYear !== 'all') params.append('year', state.overviewYear);
      if (state.tosm && state.tosm !== 'all') params.append('tosm', state.tosm);
      if (state.subgroup && state.subgroup !== 'all') params.append('subgroup', state.subgroup);
      if (state.search && state.search.trim()) params.append('search', state.search.trim());
      params.append('sortBy', state.sortBy);
      params.append('order', state.sortOrder);

      const res = await apiFetch(`/api/subgroups?${params.toString()}`);
      const data = await res.json();
      state.subgroupsData = data.subgroups || [];

      if (el.chartPeriodLabel) {
        let baseLabel = '';
        if (state.date === 'all') {
          baseLabel = state.overviewYear === 'all' ? 'All Years (Cumulative)' : `Full YTD ${state.overviewYear}`;
        } else {
          const selectedOpt = el.filterDate.options[el.filterDate.selectedIndex];
          baseLabel = selectedOpt ? selectedOpt.textContent : state.date;
        }
        if (state.subgroup && state.subgroup !== 'all') {
          baseLabel += ` · ${state.subgroup}`;
        }
        el.chartPeriodLabel.textContent = baseLabel;
      }

      renderTable();
      renderCharts();
    } catch (e) {
      console.error('Error loading subgroups', e);
    }
  }

  // Render Table
  function renderTable() {
    const rows = state.subgroupsData || [];

    if (rows.length === 0) {
      el.subgroupsTableBody.innerHTML = `
        <tr>
          <td colspan="12" class="text-center py-6 text-slate-400">
            No categories matched the current filter.
          </td>
        </tr>
      `;
      el.subgroupsTableFoot.innerHTML = '';
      return;
    }

    let totSales = 0, totCost = 0, totMargin = 0, totQty = 0, totInv = 0, totCr = 0, totYtdSales = 0, totYtdMargin = 0, totYtdInv = 0;

    const html = rows.map(r => {
      totSales += r.sales;
      totCost += r.cost;
      totMargin += r.margin;
      totQty += r.quantity;
      totInv += r.invoices;
      totCr += r.credits;
      totYtdSales += r.ytd_sales;
      totYtdMargin += r.ytd_margin;
      totYtdInv += Number(r.ytd_invoices || 0);

      let marginBadgeClass = 'badge-margin-medium';
      if (r.margin_pct >= 35) marginBadgeClass = 'badge-margin-high';
      else if (r.margin_pct < 20) marginBadgeClass = 'badge-margin-low';

      let ytdBadgeClass = 'text-amber-600 dark:text-amber-400';
      if (r.ytd_margin_pct >= 35) ytdBadgeClass = 'text-emerald-600 dark:text-emerald-400';
      else if (r.ytd_margin_pct < 20) ytdBadgeClass = 'text-rose-600 dark:text-rose-400';

      const isSelected = state.subgroup === r.subgroup;
      const rowBg = isSelected ? 'bg-sky-50/80 dark:bg-sky-950/40' : '';

      return `
        <tr class="${rowBg} hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
          <td class="py-2.5 px-4 font-mono font-bold text-sky-600 dark:text-sky-400">
            <button type="button" class="btnSelectSubgroup hover:underline cursor-pointer" data-subgroup="${r.subgroup}" title="${isSelected ? 'Click to clear SubGroup filter' : `Filter dashboard to ${r.subgroup_description || r.subgroup}`}">
              ${r.subgroup}
            </button>
          </td>
          <td class="py-2.5 px-4">
            <button type="button" class="btnSelectSubgroup text-left font-medium ${isSelected ? 'text-sky-700 dark:text-sky-300 font-bold' : 'text-slate-900 dark:text-slate-100 hover:text-sky-600 dark:hover:text-sky-400'} hover:underline cursor-pointer inline-flex items-center gap-1.5 group" data-subgroup="${r.subgroup}" title="${isSelected ? 'Click to show all SubGroups' : `Click to filter page to ${r.subgroup_description || r.subgroup}`}">
              <span>${r.subgroup_description || '-'}</span>
              ${isSelected
                ? '<span class="text-[10px] px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-900 text-sky-700 dark:text-sky-300 font-semibold no-underline">Filtered ✕</span>'
                : '<i class="fa-solid fa-filter text-[10px] text-slate-300 dark:text-slate-600 group-hover:text-sky-500 transition-colors"></i>'}
            </button>
          </td>
          <td class="py-2.5 px-4 text-right font-semibold text-slate-900 dark:text-white">${formatCurrency(r.sales)}</td>
          <td class="py-2.5 px-4 text-right text-slate-500 dark:text-slate-400">${formatCurrency(r.cost)}</td>
          <td class="py-2.5 px-4 text-right font-semibold text-emerald-600 dark:text-emerald-400">${formatCurrency(r.margin)}</td>
          <td class="py-2.5 px-4 text-center">
            <span class="px-2 py-0.5 rounded text-[11px] font-bold ${marginBadgeClass}">
              ${formatPct(r.margin_pct)}
            </span>
          </td>
          <td class="py-2.5 px-4 text-right text-slate-600 dark:text-slate-300 font-mono">${formatNumber(r.quantity, 2)}</td>
          <td class="py-2.5 px-4 text-center text-slate-600 dark:text-slate-300 font-mono">
            <span class="text-slate-800 dark:text-slate-200">${formatNumber(r.invoices)}</span>
            <span class="text-slate-400 dark:text-slate-600">/</span>
            <span class="${r.credits > 0 ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-slate-400'}">${formatNumber(r.credits)}</span>
          </td>
          <td class="py-2.5 px-4 text-right font-mono ${r.credit_rate_pct > 5 ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-slate-500 dark:text-slate-400'}">
            ${formatPct(r.credit_rate_pct)}
          </td>
          <td class="py-2.5 px-4 text-right text-slate-600 dark:text-slate-300 font-mono">${formatCurrency(r.ytd_sales)}</td>
          <td class="py-2.5 px-4 text-right text-indigo-600 dark:text-indigo-400 font-mono font-semibold">${formatNumber(r.ytd_invoices)}</td>
          <td class="py-2.5 px-4 text-center font-bold ${ytdBadgeClass}">
            ${formatPct(r.ytd_margin_pct)}
          </td>
        </tr>
      `;
    }).join('');

    const overallMarginPct = totSales > 0 ? (totMargin / totSales) * 100 : 0;
    const overallYtdMarginPct = totYtdSales > 0 ? (totYtdMargin / totYtdSales) * 100 : 0;
    const overallReturnRate = (totInv + totCr) > 0 ? (totCr / (totInv + totCr)) * 100 : 0;

    el.subgroupsTableBody.innerHTML = html;

    el.subgroupsTableFoot.innerHTML = `
      <tr>
        <td class="py-3 px-4 font-bold text-sky-600 dark:text-sky-400" colspan="2">TOTAL / WEIGHTED AVERAGE</td>
        <td class="py-3 px-4 text-right text-slate-900 dark:text-white">${formatCurrency(totSales)}</td>
        <td class="py-3 px-4 text-right text-slate-500 dark:text-slate-400">${formatCurrency(totCost)}</td>
        <td class="py-3 px-4 text-right text-emerald-600 dark:text-emerald-400">${formatCurrency(totMargin)}</td>
        <td class="py-3 px-4 text-center text-amber-600 dark:text-amber-300">${formatPct(overallMarginPct)}</td>
        <td class="py-3 px-4 text-right text-slate-700 dark:text-slate-200">${formatNumber(totQty, 2)}</td>
        <td class="py-3 px-4 text-center font-mono">${formatNumber(totInv)} / ${formatNumber(totCr)}</td>
        <td class="py-3 px-4 text-right text-rose-600 dark:text-rose-300">${formatPct(overallReturnRate)}</td>
        <td class="py-3 px-4 text-right text-slate-900 dark:text-white">${formatCurrency(totYtdSales)}</td>
        <td class="py-3 px-4 text-right text-indigo-600 dark:text-indigo-400 font-mono">${formatNumber(totYtdInv)}</td>
        <td class="py-3 px-4 text-center text-amber-600 dark:text-amber-300">${formatPct(overallYtdMarginPct)}</td>
      </tr>
    `;

    // Wire up clickable Category Description & Code buttons
    el.subgroupsTableBody.querySelectorAll('.btnSelectSubgroup').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const clickedCode = e.currentTarget.getAttribute('data-subgroup');
        const nextSubgroup = state.subgroup === clickedCode ? 'all' : clickedCode;
        applySubgroupFilter(nextSubgroup, { clearSearch: true, scrollToTop: nextSubgroup !== 'all' });
      });
    });
  }

  // ==================== 5. MONTHLY BUDGET & PRIOR YEAR REPORT LOGIC ====================
  function populateMonthlyFocusDropdown(data) {
    if (!el.monthlyFilterMonth || !data) return;
    const live = getLiveDate();
    const year = data.year;
    const ytd = data.ytd_summary;
    const cutoffShort = (ytd.cutoff_month_name || 'Dec').slice(0, 3);

    let ytdOptionLabel = `Full YTD (Jan - ${cutoffShort} ${year})`;
    if (data.status === 'completed') {
      ytdOptionLabel = `Full YTD / Full Year (Jan - Dec ${year})`;
    } else if (data.status === 'upcoming') {
      ytdOptionLabel = `Full Year Plan (Jan - Dec ${year})`;
    } else if (ytd.cutoff_month === 1) {
      ytdOptionLabel = `Full YTD (Jan ${year})`;
    }

    const opts = [`<option value="ytd">${ytdOptionLabel}</option>`];
    data.months.forEach(m => {
      const isLiveCurrent = year === live.year && m.month === live.month;
      let suffix = '';
      if (isLiveCurrent) {
        suffix = m.has_actual ? ' (Current Month ✓)' : ' (Current Month)';
      } else if (m.has_actual) {
        suffix = ' ✓';
      }
      opts.push(`<option value="${m.month}">${m.month_name} ${year}${suffix}</option>`);
    });

    el.monthlyFilterMonth.innerHTML = opts.join('');

    // Normalize focus value ('all' -> 'ytd')
    let targetFocus = state.monthlyFocus === 'all' ? 'ytd' : String(state.monthlyFocus);
    const validVals = new Set(['ytd', ...data.months.map(m => String(m.month))]);
    if (!validVals.has(targetFocus)) {
      targetFocus = year === live.year ? String(live.month) : 'ytd';
    }
    el.monthlyFilterMonth.value = targetFocus;
    state.monthlyFocus = targetFocus;
  }

  async function loadMonthlyReport() {
    try {
      const year = state.selectedYear || getLiveDate().year;
      const res = await apiFetch(`/api/monthly-report?year=${year}`);
      const data = await res.json();
      state.monthlyReportData = data;

      populateMonthlyFocusDropdown(data);
      renderMonthlyReport();
    } catch (e) {
      console.error('Error loading monthly report', e);
    }
  }

  function renderMonthlyReport() {
    const data = state.monthlyReportData;
    if (!data || !data.months) return;

    const live = getLiveDate();
    const year = data.year;
    const prevYear = year - 1;
    const focusVal = el.monthlyFilterMonth.value || state.monthlyFocus;
    state.monthlyFocus = focusVal;

    // Update year-aware headings and column headers
    if (el.monthlyChartTitle) {
      el.monthlyChartTitle.textContent = `Performance Comparison: Budget, Actual / YTD & Last Year (${year})`;
    }
    if (el.lblPriorYearLegend) {
      el.lblPriorYearLegend.textContent = `Last Year (${prevYear})`;
    }
    if (el.monthlyTableTitle) {
      el.monthlyTableTitle.textContent = `Monthly Performance & Budget Variance Table (${year})`;
    }
    if (el.thPriorYearSales) {
      el.thPriorYearSales.textContent = `Last Year (${prevYear}) Sales (£)`;
    }

    // 1. Update Scorecards based on Full YTD or selected Focus Month
    if (focusVal === 'ytd' || focusVal === 'all') {
      const ytd = data.ytd_summary;
      const ytdRange = ytd.cutoff_month === 1 ? 'Jan' : `Jan – ${ytd.cutoff_month_name}`;
      const hasAnyActual = ytd.months_with_actuals > 0;

      el.lblMonthActual.textContent = `Full YTD Actual Sales (${ytdRange} ${year})`;
      el.mbActualSales.textContent = hasAnyActual ? formatCurrency(ytd.actual_sales) : 'No Actuals Yet';

      if (el.mbActualSubNote) {
        const latestSuffix = ytd.latest_month_name ? ` · Latest import: ${ytd.latest_month_name}` : '';
        el.mbActualSubNote.textContent = `${ytd.months_with_actuals} of ${ytd.ytd_months_count} YTD months recorded${latestSuffix}`;
        el.mbActualSubNote.classList.remove('hidden');
      }

      if (el.lblBudgetSubLabel) el.lblBudgetSubLabel.textContent = `YTD Budget (${ytdRange}):`;
      el.mbBudgetSales.textContent = formatCurrency(ytd.budget_sales);

      if (hasAnyActual && ytd.budget_sales > 0) {
        const isUpBud = ytd.var_budget >= 0;
        el.mbVarBudgetBadge.textContent = `${isUpBud ? '+' : ''}${formatCurrency(ytd.var_budget)} (${isUpBud ? '+' : ''}${ytd.var_budget_pct.toFixed(2)}%) ${isUpBud ? '▲ UP' : '▼ DOWN'}`;
        el.mbVarBudgetBadge.className = isUpBud
          ? 'px-2 py-0.5 rounded font-bold text-[11px] bg-emerald-50 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
          : 'px-2 py-0.5 rounded font-bold text-[11px] bg-rose-50 text-rose-700 dark:bg-rose-950/80 dark:text-rose-400 border border-rose-200 dark:border-rose-800';
      } else {
        el.mbVarBudgetBadge.textContent = hasAnyActual ? 'No Budget Set' : 'Awaiting Upload';
        el.mbVarBudgetBadge.className = 'px-2 py-0.5 rounded text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700 font-medium';
      }

      if (el.lblMonthPrior) el.lblMonthPrior.textContent = `Full YTD vs Last Year (${prevYear})`;
      if (el.lblPriorSubLabel) el.lblPriorSubLabel.textContent = `YTD ${prevYear}:`;
      el.mbPriorSales.textContent = formatCurrency(ytd.prior_year_sales);

      if (hasAnyActual && ytd.prior_year_sales > 0) {
        const isUpPrior = ytd.var_prior >= 0;
        el.mbVarPriorSales.textContent = `${isUpPrior ? '+' : ''}${formatCurrency(ytd.var_prior)}`;
        el.mbVarPriorBadge.textContent = `${isUpPrior ? '+' : ''}${ytd.var_prior_pct.toFixed(2)}% ${isUpPrior ? '▲' : '▼'}`;
        el.mbVarPriorBadge.className = isUpPrior
          ? 'px-2 py-0.5 rounded font-bold text-[11px] bg-emerald-50 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
          : 'px-2 py-0.5 rounded font-bold text-[11px] bg-rose-50 text-rose-700 dark:bg-rose-950/80 dark:text-rose-400 border border-rose-200 dark:border-rose-800';
      } else {
        el.mbVarPriorSales.textContent = '—';
        el.mbVarPriorBadge.textContent = ytd.prior_year_sales > 0 ? 'Awaiting Upload' : `No ${prevYear} Baseline`;
        el.mbVarPriorBadge.className = 'px-2 py-0.5 rounded text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700 font-medium';
      }

      // Scorecard 3: Annual Target Progress & Recorded-Months Pacing
      if (el.lblYtdCardTitle) el.lblYtdCardTitle.textContent = `Annual Target & Pacing (${year})`;
      if (el.lblYtdSubLabel) el.lblYtdSubLabel.textContent = `Full Year Budget:`;
      if (el.mbYtdActual) {
        el.mbYtdActual.textContent = ytd.full_year_budget > 0
          ? `${ytd.annual_target_achieved_pct.toFixed(1)}% of Target`
          : formatCurrency(ytd.actual_sales);
      }
      if (el.mbYtdBudget) el.mbYtdBudget.textContent = formatCurrency(ytd.full_year_budget);

      if (el.mbYtdPacingNote) {
        if (hasAnyActual && ytd.months_with_actuals < ytd.ytd_months_count && ytd.recorded_budget_sales > 0) {
          const isPaceUp = ytd.recorded_var_budget >= 0;
          el.mbYtdPacingNote.textContent = `Recorded months (${ytd.months_with_actuals}m) pacing: ${isPaceUp ? '+' : ''}${formatCurrency(ytd.recorded_var_budget)} (${isPaceUp ? '+' : ''}${ytd.recorded_var_budget_pct.toFixed(2)}%) vs budget`;
          el.mbYtdPacingNote.className = `text-[11px] mt-1 font-semibold ${isPaceUp ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`;
        } else if (hasAnyActual) {
          el.mbYtdPacingNote.textContent = `YTD Gross Margin: ${ytd.actual_margin_pct.toFixed(2)}% (${formatCurrency(ytd.actual_margin)})`;
          el.mbYtdPacingNote.className = 'text-[11px] mt-1 text-slate-500 dark:text-slate-400';
        } else {
          el.mbYtdPacingNote.classList.add('hidden');
        }
      }

      if (el.mbYtdVarianceBadge) {
        if (hasAnyActual && ytd.recorded_budget_sales > 0) {
          const isPaceUp = ytd.recorded_var_budget >= 0;
          el.mbYtdVarianceBadge.textContent = `${isPaceUp ? '+' : ''}${ytd.recorded_var_budget_pct.toFixed(1)}% ${isPaceUp ? '▲' : '▼'} (${ytd.months_with_actuals}m)`;
          el.mbYtdVarianceBadge.className = isPaceUp ? 'font-bold text-emerald-600 dark:text-emerald-400' : 'font-bold text-rose-600 dark:text-rose-400';
        } else {
          el.mbYtdVarianceBadge.textContent = `${ytd.months_with_actuals}/${ytd.ytd_months_count} mo`;
          el.mbYtdVarianceBadge.className = 'font-medium text-slate-400';
        }
      }

      if (data.is_current_year) {
        el.monthlyStatusBadge.textContent = `Full YTD ${year} (${ytdRange} ${year}) · ${ytd.months_with_actuals} of ${ytd.ytd_months_count} months recorded`;
        el.monthlyStatusBadge.className = 'text-xs px-2.5 py-1 rounded bg-sky-50 dark:bg-sky-950 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 font-semibold';
      } else if (data.status === 'completed') {
        el.monthlyStatusBadge.textContent = `Full Year ${year} (Jan – Dec ${year}) · ${ytd.months_with_actuals} of 12 months recorded`;
        el.monthlyStatusBadge.className = 'text-xs px-2.5 py-1 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-semibold';
      } else {
        el.monthlyStatusBadge.textContent = `Planning Year ${year} (Jan – Dec ${year})`;
        el.monthlyStatusBadge.className = 'text-xs px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 font-semibold';
      }
    } else {
      const monthNum = parseInt(focusVal, 10);
      const fallbackIdx = Math.min(Math.max(live.month - 1, 0), data.months.length - 1);
      const mData = data.months.find(m => m.month === monthNum) || data.months[fallbackIdx];
      const isLiveCurrent = year === live.year && mData.month === live.month;
      const isFutureMonth = year > live.year || (year === live.year && mData.month > live.month);

      el.lblMonthActual.textContent = `${mData.month_name} ${year} Actual Sales`;
      el.mbActualSales.textContent = mData.has_actual ? formatCurrency(mData.actual_sales) : 'Pending Upload';
      if (el.mbActualSubNote) el.mbActualSubNote.classList.add('hidden');
      if (el.lblBudgetSubLabel) el.lblBudgetSubLabel.textContent = 'Budget:';
      el.mbBudgetSales.textContent = formatCurrency(mData.budget_sales);

      if (el.lblMonthPrior) el.lblMonthPrior.textContent = `vs Last Year (${mData.month_name} ${prevYear})`;
      if (el.lblPriorSubLabel) el.lblPriorSubLabel.textContent = `${prevYear}:`;
      el.mbPriorSales.textContent = formatCurrency(mData.prior_year_sales);

      if (mData.has_actual) {
        if (mData.budget_sales > 0) {
          const isUpBud = mData.is_up_budget;
          el.mbVarBudgetBadge.textContent = `${isUpBud ? '+' : ''}${formatCurrency(mData.var_budget_sales)} (${isUpBud ? '+' : ''}${mData.var_budget_pct.toFixed(2)}%) ${isUpBud ? '▲ UP' : '▼ DOWN'}`;
          el.mbVarBudgetBadge.className = isUpBud
            ? 'px-2 py-0.5 rounded font-bold text-[11px] bg-emerald-50 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
            : 'px-2 py-0.5 rounded font-bold text-[11px] bg-rose-50 text-rose-700 dark:bg-rose-950/80 dark:text-rose-400 border border-rose-200 dark:border-rose-800';
        } else {
          el.mbVarBudgetBadge.textContent = 'No Budget Set';
          el.mbVarBudgetBadge.className = 'px-2 py-0.5 rounded text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700 font-medium';
        }

        if (mData.prior_year_sales > 0) {
          const isUpPrior = mData.is_up_prior;
          el.mbVarPriorSales.textContent = `${isUpPrior ? '+' : ''}${formatCurrency(mData.var_prior_sales)}`;
          el.mbVarPriorBadge.textContent = `${isUpPrior ? '+' : ''}${mData.var_prior_pct.toFixed(2)}% ${isUpPrior ? '▲' : '▼'}`;
          el.mbVarPriorBadge.className = isUpPrior
            ? 'px-2 py-0.5 rounded font-bold text-[11px] bg-emerald-50 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
            : 'px-2 py-0.5 rounded font-bold text-[11px] bg-rose-50 text-rose-700 dark:bg-rose-950/80 dark:text-rose-400 border border-rose-200 dark:border-rose-800';
        } else {
          el.mbVarPriorSales.textContent = '—';
          el.mbVarPriorBadge.textContent = `No ${prevYear} Data`;
          el.mbVarPriorBadge.className = 'px-2 py-0.5 rounded text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700 font-medium';
        }

        el.monthlyStatusBadge.textContent = `${mData.month_name} ${year}${isLiveCurrent ? ' (Current Month)' : ''}: Actuals Ingested & Verified`;
        el.monthlyStatusBadge.className = 'text-xs px-2.5 py-1 rounded bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-semibold';
      } else {
        el.mbVarBudgetBadge.textContent = isFutureMonth ? 'Upcoming Month' : 'Awaiting Monthly Upload';
        el.mbVarBudgetBadge.className = 'px-2 py-0.5 rounded text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700 font-medium';
        el.mbVarPriorSales.textContent = '—';
        el.mbVarPriorBadge.textContent = 'Target Only';
        el.mbVarPriorBadge.className = 'px-2 py-0.5 rounded text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700 font-medium';

        if (isLiveCurrent) {
          el.monthlyStatusBadge.textContent = `${mData.month_name} ${year} (Current Month): Awaiting Monthly Upload`;
          el.monthlyStatusBadge.className = 'text-xs px-2.5 py-1 rounded bg-sky-50 dark:bg-sky-950 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 font-semibold';
        } else if (isFutureMonth) {
          el.monthlyStatusBadge.textContent = `${mData.month_name} ${year}: Upcoming Target`;
          el.monthlyStatusBadge.className = 'text-xs px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 font-semibold';
        } else {
          el.monthlyStatusBadge.textContent = `${mData.month_name} ${year}: Target Active (No Actuals Uploaded Yet)`;
          el.monthlyStatusBadge.className = 'text-xs px-2.5 py-1 rounded bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 font-semibold';
        }
      }

      // Scorecard 3: Cumulative YTD through selected month
      const ytdRange = mData.month === 1 ? 'Jan' : `Jan – ${mData.month_name}`;
      if (el.lblYtdCardTitle) el.lblYtdCardTitle.textContent = `Cumulative YTD (${ytdRange} ${year})`;
      if (el.lblYtdSubLabel) el.lblYtdSubLabel.textContent = 'YTD Budget:';
      if (el.mbYtdPacingNote) el.mbYtdPacingNote.classList.add('hidden');

      // Sum recorded actuals up through selected month (even if selected month itself isn't uploaded yet)
      const recordedThruMonth = data.months.filter(m => m.month <= mData.month && m.has_actual);
      const cumActualThru = recordedThruMonth.reduce((sum, m) => sum + (m.actual_sales || 0), 0);

      if (recordedThruMonth.length > 0) {
        if (el.mbYtdActual) el.mbYtdActual.textContent = formatCurrency(cumActualThru);
        if (el.mbYtdBudget) el.mbYtdBudget.textContent = formatCurrency(mData.cum_budget_sales);
        if (el.mbYtdPacingNote && !mData.has_actual) {
          el.mbYtdPacingNote.textContent = `${recordedThruMonth.length} of ${mData.month} months recorded so far`;
          el.mbYtdPacingNote.className = 'text-[11px] mt-1 text-slate-500 dark:text-slate-400';
        }
        if (el.mbYtdVarianceBadge) {
          if (mData.cum_budget_sales > 0) {
            const varYtd = Number((cumActualThru - mData.cum_budget_sales).toFixed(2));
            const varYtdPct = (varYtd / mData.cum_budget_sales) * 100;
            const isUpYtd = varYtd >= 0;
            el.mbYtdVarianceBadge.textContent = `${isUpYtd ? '+' : ''}${formatCurrency(varYtd)} (${isUpYtd ? '+' : ''}${varYtdPct.toFixed(2)}%) ${isUpYtd ? '▲' : '▼'}`;
            el.mbYtdVarianceBadge.className = isUpYtd ? 'font-bold text-emerald-600 dark:text-emerald-400' : 'font-bold text-rose-600 dark:text-rose-400';
          } else {
            el.mbYtdVarianceBadge.textContent = 'No Budget';
            el.mbYtdVarianceBadge.className = 'font-medium text-slate-400';
          }
        }
      } else {
        if (el.mbYtdActual) el.mbYtdActual.textContent = '—';
        if (el.mbYtdBudget) el.mbYtdBudget.textContent = formatCurrency(mData.cum_budget_sales);
        if (el.mbYtdVarianceBadge) {
          el.mbYtdVarianceBadge.textContent = 'Target Only';
          el.mbYtdVarianceBadge.className = 'font-medium text-slate-400';
        }
      }
    }

    // 2. Render Line Chart (Budget, Actual / YTD, Last Year)
    renderBudgetLineChart();

    // 3. Render 12-Month Table
    renderMonthlyTable();
  }

  // Render Line Chart for Budget vs Actual / YTD vs Last Year
  function renderBudgetLineChart() {
    const data = state.monthlyReportData;
    if (!data || !data.chart_series) return;

    const c = getChartColors();
    const mode = state.lineChartMode; // 'monthly' | 'ytd'
    const series = mode === 'ytd' ? data.chart_series.ytd : data.chart_series.monthly;
    const prevYear = data.year - 1;

    el.lblActualLegend.textContent = mode === 'ytd' ? `Cumulative YTD Actual Sales (${data.year})` : `Actual Monthly Sales (${data.year})`;

    const ctx = document.getElementById('chartBudgetComparison').getContext('2d');
    if (chartBudgetComparisonInstance) chartBudgetComparisonInstance.destroy();

    chartBudgetComparisonInstance = new Chart(ctx, {
      type: 'line',
      data: {
        labels: data.chart_series.labels, // ['Jan', 'Feb', ...]
        datasets: [
          {
            label: mode === 'ytd' ? `YTD Budget (${data.year}) (£)` : `Budget Target (${data.year}) (£)`,
            data: series.budget,
            borderColor: '#6366f1',
            backgroundColor: 'rgba(99, 102, 241, 0.1)',
            borderWidth: 2.5,
            borderDash: [5, 4],
            pointBackgroundColor: '#6366f1',
            pointRadius: 4,
            pointHoverRadius: 6,
            tension: 0.25
          },
          {
            label: mode === 'ytd' ? `YTD Actual Sales (${data.year}) (£)` : `Actual Sales (${data.year}) (£)`,
            data: series.actual,
            borderColor: '#0284c7',
            backgroundColor: 'rgba(2, 132, 199, 0.15)',
            borderWidth: 3.5,
            pointBackgroundColor: '#0284c7',
            pointBorderColor: '#ffffff',
            pointBorderWidth: 2,
            pointRadius: 6,
            pointHoverRadius: 8,
            tension: 0.25,
            spanGaps: false
          },
          {
            label: mode === 'ytd' ? `Last Year (${prevYear}) YTD (£)` : `Last Year (${prevYear}) (£)`,
            data: series.prior_year,
            borderColor: '#f59e0b',
            backgroundColor: 'transparent',
            borderWidth: 2,
            borderDash: [2, 2],
            pointBackgroundColor: '#f59e0b',
            pointRadius: 4,
            pointHoverRadius: 6,
            tension: 0.25
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                if (ctx.parsed.y === null || ctx.parsed.y === undefined) return `${ctx.dataset.label}: Not recorded`;
                return `${ctx.dataset.label}: ${formatCurrency(ctx.parsed.y)}`;
              }
            }
          }
        },
        scales: {
          x: {
            ticks: { color: c.textColor, font: { size: 11, weight: '600' } },
            grid: { color: c.gridColor }
          },
          y: {
            ticks: {
              color: c.textColor,
              font: { size: 10 },
              callback: (val) => formatShortCurrency(val)
            },
            grid: { color: c.gridColor }
          }
        }
      }
    });
  }

  // Render 12-Month Comparison Table
  function renderMonthlyTable() {
    const data = state.monthlyReportData;
    if (!data || !data.months) return;

    const live = getLiveDate();
    const year = data.year;
    const prevYear = year - 1;
    const ytd = data.ytd_summary;
    const focusMonthNum = state.monthlyFocus !== 'ytd' && state.monthlyFocus !== 'all' ? parseInt(state.monthlyFocus, 10) : null;

    let fullActual = 0, fullBudget = 0, fullPrior = 0;

    const html = data.months.map(m => {
      if (m.has_actual) fullActual += m.actual_sales;
      fullBudget += m.budget_sales;
      fullPrior += m.prior_year_sales;

      const isCurrentCalendarMonth = year === live.year && m.month === live.month;
      const isFocusedRow = focusMonthNum === m.month;

      let statusBadge = '';
      if (m.has_actual) {
        if (m.budget_sales > 0 && m.prior_year_sales > 0 && m.is_up_budget && m.is_up_prior) {
          statusBadge = '<span class="px-2 py-0.5 rounded font-bold text-[10px] bg-emerald-50 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">▲ UP (Bud & PY)</span>';
        } else if (m.budget_sales > 0 && m.is_up_budget) {
          statusBadge = '<span class="px-2 py-0.5 rounded font-bold text-[10px] bg-emerald-50 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">▲ UP vs Bud</span>';
        } else if (m.budget_sales > 0) {
          statusBadge = '<span class="px-2 py-0.5 rounded font-bold text-[10px] bg-rose-50 text-rose-700 dark:bg-rose-950/80 dark:text-rose-400 border border-rose-200 dark:border-rose-800">▼ DOWN vs Bud</span>';
        } else {
          statusBadge = '<span class="px-2 py-0.5 rounded font-bold text-[10px] bg-sky-50 text-sky-700 dark:bg-sky-950/80 dark:text-sky-400 border border-sky-200 dark:border-sky-800">Recorded</span>';
        }
      } else {
        statusBadge = '<span class="px-2 py-0.5 rounded text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-400 font-medium">Pending</span>';
      }

      const varBudClass = m.has_actual && m.budget_sales > 0 ? (m.is_up_budget ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-rose-600 dark:text-rose-400 font-bold') : 'text-slate-400';
      const varPriorClass = m.has_actual && m.prior_year_sales > 0 ? (m.is_up_prior ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-rose-600 dark:text-rose-400 font-bold') : 'text-slate-400';

      const rowHighlight = isFocusedRow
        ? 'bg-sky-50/70 dark:bg-sky-950/30'
        : (isCurrentCalendarMonth ? 'bg-sky-50/30 dark:bg-sky-950/15' : '');

      const currentPill = isCurrentCalendarMonth
        ? '<span class="ml-1.5 text-[9px] px-1.5 py-0.5 rounded-full bg-sky-100 dark:bg-sky-900/70 text-sky-700 dark:text-sky-300 font-bold uppercase tracking-wide">Now</span>'
        : '';

      const autoPyTag = m.prior_year_source === 'previous_year_actuals'
        ? `<span class="ml-1 text-[9px] text-amber-500/80 font-sans" title="Auto-linked from ${prevYear} actuals">auto</span>`
        : '';

      return `
        <tr class="${rowHighlight} hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
          <td class="py-2.5 px-4 font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap">${m.month_name}${currentPill}</td>
          <td class="py-2.5 px-4 text-right font-semibold ${m.has_actual ? 'text-slate-900 dark:text-white' : 'text-slate-400'}">${formatCurrency(m.actual_sales)}</td>
          <td class="py-2.5 px-4 text-right font-mono text-indigo-600 dark:text-indigo-400">${formatCurrency(m.budget_sales)}</td>
          <td class="py-2.5 px-4 text-right font-mono ${varBudClass}">${m.has_actual && m.budget_sales > 0 ? `${m.is_up_budget ? '+' : ''}${formatCurrency(m.var_budget_sales)}` : '—'}</td>
          <td class="py-2.5 px-4 text-center font-mono ${varBudClass}">${m.has_actual && m.budget_sales > 0 ? formatPct(m.var_budget_pct, true) : '—'}</td>
          <td class="py-2.5 px-4 text-right font-mono text-amber-600 dark:text-amber-400">${formatCurrency(m.prior_year_sales)}${autoPyTag}</td>
          <td class="py-2.5 px-4 text-right font-mono ${varPriorClass}">${m.has_actual && m.prior_year_sales > 0 ? `${m.is_up_prior ? '+' : ''}${formatCurrency(m.var_prior_sales)}` : '—'}</td>
          <td class="py-2.5 px-4 text-center font-mono ${varPriorClass}">${m.has_actual && m.prior_year_sales > 0 ? formatPct(m.var_prior_pct, true) : '—'}</td>
          <td class="py-2.5 px-4 text-center">${statusBadge}</td>
          <td class="py-2.5 px-4 text-center">
            ${state.user && state.user.role === 'admin' ? `
            <button class="btnEditRowBudget px-2 py-0.5 rounded text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950 font-medium text-[11px] border border-sky-200 dark:border-sky-900" data-month="${m.month}">
              <i class="fa-solid fa-pen mr-1"></i>Edit
            </button>` : `<span class="text-slate-400 text-[11px] font-mono">—</span>`}
          </td>
        </tr>
      `;
    }).join('');

    el.monthlyTableBody.innerHTML = html;

    const ytdRange = ytd.cutoff_month === 1 ? 'Jan' : `Jan – ${ytd.cutoff_month_name.slice(0, 3)}`;
    const ytdLabel = data.is_current_year
      ? `FULL YTD ${year} (${ytdRange})`
      : `TOTAL ${year} (Jan – Dec)`;

    let footHtml = `
      <tr>
        <td class="py-3 px-4 font-bold text-sky-600 dark:text-sky-400 whitespace-nowrap">${ytdLabel}</td>
        <td class="py-3 px-4 text-right text-slate-900 dark:text-white">${formatCurrency(ytd.actual_sales)}</td>
        <td class="py-3 px-4 text-right text-indigo-600 dark:text-indigo-400">${formatCurrency(ytd.budget_sales)}</td>
        <td class="py-3 px-4 text-right ${ytd.var_budget >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}">${ytd.budget_sales > 0 ? `${ytd.var_budget >= 0 ? '+' : ''}${formatCurrency(ytd.var_budget)}` : '—'}</td>
        <td class="py-3 px-4 text-center ${ytd.var_budget >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}">${ytd.budget_sales > 0 ? formatPct(ytd.var_budget_pct, true) : '—'}</td>
        <td class="py-3 px-4 text-right text-amber-600 dark:text-amber-400">${formatCurrency(ytd.prior_year_sales)}</td>
        <td class="py-3 px-4 text-right ${ytd.var_prior >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}">${ytd.prior_year_sales > 0 ? `${ytd.var_prior >= 0 ? '+' : ''}${formatCurrency(ytd.var_prior)}` : '—'}</td>
        <td class="py-3 px-4 text-center ${ytd.var_prior >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}">${ytd.prior_year_sales > 0 ? formatPct(ytd.var_prior_pct, true) : '—'}</td>
        <td class="py-3 px-4 text-center text-slate-500 dark:text-slate-400" colspan="2">${ytd.months_with_actuals} of ${ytd.ytd_months_count} YTD mo recorded</td>
      </tr>
    `;

    // When mid-year (cutoff < 12), also show the full 12-month annual target row underneath
    if (ytd.cutoff_month < 12) {
      const fullVarBud = fullActual - fullBudget;
      const fullVarBudPct = fullBudget > 0 ? (fullVarBud / fullBudget) * 100 : 0;
      const fullVarPrior = fullActual - fullPrior;
      const fullVarPriorPct = fullPrior > 0 ? (fullVarPrior / fullPrior) * 100 : 0;

      footHtml += `
        <tr class="border-t border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold">
          <td class="py-2.5 px-4 whitespace-nowrap">FULL YEAR PLAN (${year})</td>
          <td class="py-2.5 px-4 text-right">${formatCurrency(fullActual)}</td>
          <td class="py-2.5 px-4 text-right">${formatCurrency(fullBudget)}</td>
          <td class="py-2.5 px-4 text-right">${fullBudget > 0 ? `${fullVarBud >= 0 ? '+' : ''}${formatCurrency(fullVarBud)}` : '—'}</td>
          <td class="py-2.5 px-4 text-center">${fullBudget > 0 ? formatPct(fullVarBudPct, true) : '—'}</td>
          <td class="py-2.5 px-4 text-right">${formatCurrency(fullPrior)}</td>
          <td class="py-2.5 px-4 text-right">${fullPrior > 0 ? `${fullVarPrior >= 0 ? '+' : ''}${formatCurrency(fullVarPrior)}` : '—'}</td>
          <td class="py-2.5 px-4 text-center">${fullPrior > 0 ? formatPct(fullVarPriorPct, true) : '—'}</td>
          <td class="py-2.5 px-4 text-center" colspan="2">12-Month Annual Target</td>
        </tr>
      `;
    }

    el.monthlyTableFoot.innerHTML = footHtml;

    // Wire up row edit buttons
    document.querySelectorAll('.btnEditRowBudget').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const m = parseInt(e.currentTarget.getAttribute('data-month'), 10);
        openEditBudgetModal(m, year);
      });
    });
  }

  // --- Monthly Controls Event Handlers ---
  if (el.monthlyFilterYear) {
    el.monthlyFilterYear.addEventListener('change', () => {
      const chosenYear = parseInt(el.monthlyFilterYear.value, 10);
      const live = getLiveDate();
      state.selectedYear = chosenYear;
      state.userPinnedPeriod = chosenYear !== live.year;
      // Default to current month when switching back to live year, otherwise Full YTD for historical/other years
      state.monthlyFocus = chosenYear === live.year ? String(live.month) : 'ytd';
      loadMonthlyReport();
    });
  }

  el.monthlyFilterMonth.addEventListener('change', () => {
    const live = getLiveDate();
    state.monthlyFocus = el.monthlyFilterMonth.value;
    state.userPinnedPeriod = !(state.selectedYear === live.year && state.monthlyFocus === String(live.month));
    renderMonthlyReport();
  });

  el.btnLineChartMonthly.addEventListener('click', () => {
    state.lineChartMode = 'monthly';
    el.btnLineChartMonthly.className = 'px-3 py-1 rounded-md bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs transition-all';
    el.btnLineChartYtd.className = 'px-3 py-1 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all';
    renderBudgetLineChart();
  });

  el.btnLineChartYtd.addEventListener('click', () => {
    state.lineChartMode = 'ytd';
    el.btnLineChartYtd.className = 'px-3 py-1 rounded-md bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs transition-all';
    el.btnLineChartMonthly.className = 'px-3 py-1 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all';
    renderBudgetLineChart();
  });

  // ==================== 5b. YEARLY PERFORMANCE HISTORY ====================
  async function loadYearlyHistory() {
    try {
      const res = await apiFetch('/api/yearly-history');
      const data = await res.json();
      state.yearlyHistoryData = data;
      renderYearlyHistory();
    } catch (e) {
      console.error('Error loading yearly history', e);
    }
  }

  function renderYearlyHistory() {
    const data = state.yearlyHistoryData;
    if (!data || !data.years) return;

    const live = getLiveDate();
    const years = data.years;
    const summary = data.summary || {};

    if (el.historySubtitleBadge) {
      el.historySubtitleBadge.textContent = `${years.length} ${years.length === 1 ? 'Year' : 'Years'} Tracked · Live Date: ${live.label}`;
    }

    // Card 1: Current Year Standing
    const curRow = years.find(y => y.is_current_year) || years[0];
    if (curRow) {
      const range = curRow.ytd_cutoff_month === 1 ? 'Jan' : `Jan – ${curRow.ytd_cutoff_month_name.slice(0, 3)}`;
      if (el.histCurrentYearLabel) el.histCurrentYearLabel.textContent = `${curRow.year} Standing (${range})`;
      if (el.histCurrentYearSales) el.histCurrentYearSales.textContent = formatCurrency(curRow.actual_sales);
      if (el.histCurrentYearSub) el.histCurrentYearSub.textContent = `${curRow.months_with_actuals} of ${curRow.ytd_cutoff_month} YTD months`;
      if (el.histCurrentYearBadge) {
        if (curRow.ytd_budget_sales > 0 && curRow.months_with_actuals > 0) {
          const isUp = curRow.var_budget_sales >= 0;
          el.histCurrentYearBadge.textContent = `${isUp ? '+' : ''}${curRow.var_budget_pct.toFixed(1)}% vs Bud ${isUp ? '▲' : '▼'}`;
          el.histCurrentYearBadge.className = isUp ? 'font-bold text-emerald-600 dark:text-emerald-400' : 'font-bold text-rose-600 dark:text-rose-400';
        } else {
          el.histCurrentYearBadge.textContent = 'Target Active';
          el.histCurrentYearBadge.className = 'font-medium text-slate-400';
        }
      }
    }

    // Card 2: Best Performing Year
    if (summary.best_year) {
      if (el.histBestYearLabel) el.histBestYearLabel.textContent = String(summary.best_year.year);
      if (el.histBestYearSales) el.histBestYearSales.textContent = `${formatCurrency(summary.best_year.actual_sales)} (${summary.best_year.months_with_actuals}m)`;
    } else {
      if (el.histBestYearLabel) el.histBestYearLabel.textContent = '—';
      if (el.histBestYearSales) el.histBestYearSales.textContent = 'No actuals recorded yet';
    }

    // Card 3: Cumulative Multi-Year Sales
    if (el.histTotalSales) el.histTotalSales.textContent = formatCurrency(summary.cumulative_sales || 0);
    if (el.histTrackedYearsCount) el.histTrackedYearsCount.textContent = `${years.length} ${years.length === 1 ? 'Year' : 'Years'}`;

    // Annual Ledger Table
    if (el.yearlyHistoryTableBody) {
      if (years.length === 0) {
        el.yearlyHistoryTableBody.innerHTML = '<tr><td colspan="10" class="py-8 text-center text-slate-400">No yearly records yet. Import monthly CSV figures to build annual history.</td></tr>';
      } else {
        el.yearlyHistoryTableBody.innerHTML = years.map(y => {
          let statusPill = '';
          if (y.status === 'current') {
            statusPill = '<span class="px-2 py-0.5 rounded font-bold text-[10px] bg-sky-50 text-sky-700 dark:bg-sky-950/80 dark:text-sky-300 border border-sky-200 dark:border-sky-800">Current YTD</span>';
          } else if (y.status === 'completed') {
            statusPill = '<span class="px-2 py-0.5 rounded font-bold text-[10px] bg-emerald-50 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">Completed</span>';
          } else {
            statusPill = '<span class="px-2 py-0.5 rounded font-bold text-[10px] bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700">Upcoming</span>';
          }

          const hasActual = y.months_with_actuals > 0;
          const varBudHtml = hasActual && y.ytd_budget_sales > 0
            ? `<span class="${y.is_up_budget ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'} font-bold font-mono">${y.is_up_budget ? '+' : ''}${formatCurrency(y.var_budget_sales)} <span class="text-[10px]">(${y.is_up_budget ? '+' : ''}${y.var_budget_pct.toFixed(1)}%)</span></span>`
            : '<span class="text-slate-400">—</span>';

          const varPriorHtml = hasActual && y.prior_year_sales > 0
            ? `<span class="${y.is_up_prior ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'} font-bold font-mono">${y.is_up_prior ? '+' : ''}${formatCurrency(y.var_prior_sales)} <span class="text-[10px]">(${y.is_up_prior ? '+' : ''}${y.var_prior_pct.toFixed(1)}%)</span></span>`
            : '<span class="text-slate-400">—</span>';

          const bestMonthHtml = y.best_month
            ? `<span class="font-medium text-slate-800 dark:text-slate-200">${y.best_month.month_name}</span> <span class="text-slate-400 font-mono text-[11px]">(${formatShortCurrency(y.best_month.sales)})</span>`
            : '<span class="text-slate-400">—</span>';

          return `
            <tr class="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
              <td class="py-3 px-4 font-black text-sm text-slate-900 dark:text-white">${y.year}</td>
              <td class="py-3 px-4 text-center">${statusPill}</td>
              <td class="py-3 px-4 text-center font-mono text-slate-700 dark:text-slate-300">${y.months_with_actuals} / ${y.ytd_cutoff_month}</td>
              <td class="py-3 px-4 text-right font-bold text-slate-900 dark:text-white">${hasActual ? formatCurrency(y.actual_sales) : '<span class="text-slate-400 font-normal">Pending</span>'}</td>
              <td class="py-3 px-4 text-right font-mono text-indigo-600 dark:text-indigo-400">${formatCurrency(y.ytd_budget_sales)}</td>
              <td class="py-3 px-4 text-right">${varBudHtml}</td>
              <td class="py-3 px-4 text-right">${varPriorHtml}</td>
              <td class="py-3 px-4 text-center font-mono font-bold text-amber-600 dark:text-amber-400">${hasActual ? formatPct(y.actual_margin_pct) : '—'}</td>
              <td class="py-3 px-4">${bestMonthHtml}</td>
              <td class="py-3 px-4 text-center">
                <button class="btnInspectYear px-2.5 py-1 rounded text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950 font-semibold text-[11px] border border-sky-200 dark:border-sky-900 transition-colors" data-year="${y.year}">
                  View Year <i class="fa-solid fa-arrow-right ml-1"></i>
                </button>
              </td>
            </tr>
          `;
        }).join('');

        document.querySelectorAll('.btnInspectYear').forEach(btn => {
          btn.addEventListener('click', (e) => {
            const targetYear = parseInt(e.currentTarget.getAttribute('data-year'), 10);
            const liveNow = getLiveDate();
            state.selectedYear = targetYear;
            state.userPinnedPeriod = targetYear !== liveNow.year;
            state.monthlyFocus = targetYear === liveNow.year ? String(liveNow.month) : 'ytd';
            if (el.monthlyFilterYear) el.monthlyFilterYear.value = String(targetYear);
            switchTab('monthly');
          });
        });
      }
    }

    renderYearlyHistoryChart();
  }

  function renderYearlyHistoryChart() {
    const data = state.yearlyHistoryData;
    const canvas = document.getElementById('chartYearlyHistory');
    if (!data || !data.years || !canvas) return;

    const c = getChartColors();
    const chronological = [...data.years].sort((a, b) => a.year - b.year);

    const ctx = canvas.getContext('2d');
    if (chartYearlyHistoryInstance) chartYearlyHistoryInstance.destroy();

    chartYearlyHistoryInstance = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: chronological.map(y => y.is_current_year ? `${y.year} (YTD)` : String(y.year)),
        datasets: [
          {
            label: 'Actual Sales (£)',
            data: chronological.map(y => y.actual_sales),
            backgroundColor: 'rgba(2, 132, 199, 0.85)',
            borderColor: '#0284c7',
            borderWidth: 1,
            borderRadius: 6
          },
          {
            label: 'YTD / Annual Budget (£)',
            data: chronological.map(y => y.ytd_budget_sales),
            backgroundColor: 'rgba(99, 102, 241, 0.35)',
            borderColor: '#6366f1',
            borderWidth: 2,
            borderRadius: 6
          },
          {
            label: 'Prior Year Benchmark (£)',
            data: chronological.map(y => y.prior_year_sales),
            backgroundColor: 'rgba(245, 158, 11, 0.35)',
            borderColor: '#f59e0b',
            borderWidth: 2,
            borderRadius: 6
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'top',
            labels: { color: c.textColor, font: { size: 11 } }
          },
          tooltip: {
            callbacks: {
              label: (ctx) => `${ctx.dataset.label}: ${formatCurrency(ctx.parsed.y)}`
            }
          }
        },
        scales: {
          x: {
            ticks: { color: c.textColor, font: { size: 11, weight: '700' } },
            grid: { display: false }
          },
          y: {
            ticks: {
              color: c.textColor,
              font: { size: 10 },
              callback: (val) => formatShortCurrency(val)
            },
            grid: { color: c.gridColor }
          }
        }
      }
    });
  }

  if (el.btnHistoryUpload) {
    el.btnHistoryUpload.addEventListener('click', () => {
      el.uploadStatus.className = 'hidden';
      el.uploadModal.classList.remove('hidden');
    });
  }

  // --- Edit Monthly Figures Modal (Budget, Actual Sales, Last Year — Any Year) ---
  function populateEditModalSelectors(targetYear, targetMonth) {
    const live = getLiveDate();
    const minTracked = state.availableYears.length > 0 ? Math.min(...state.availableYears) : live.year;
    const maxTracked = state.availableYears.length > 0 ? Math.max(...state.availableYears) : live.year;

    const yearSet = new Set([
      ...state.availableYears,
      live.year,
      live.year + 1,
      minTracked - 1,
      maxTracked + 1,
      targetYear
    ]);
    const sorted = Array.from(yearSet).filter(y => y >= 2000 && y <= 2100).sort((a, b) => b - a);

    if (el.editSelectYear) {
      el.editSelectYear.innerHTML = sorted.map(y => `<option value="${y}">${y}</option>`).join('');
      el.editSelectYear.value = String(targetYear);
    }

    if (el.editSelectMonth) {
      el.editSelectMonth.innerHTML = MONTH_NAMES.map((name, idx) =>
        `<option value="${idx + 1}">${name} ${targetYear}</option>`
      ).join('');
      el.editSelectMonth.value = String(targetMonth);
    }

    const monthName = MONTH_NAMES[targetMonth - 1] || '';
    if (el.editBudgetTargetHeading) el.editBudgetTargetHeading.textContent = `1. Budget Target (${targetYear})`;
    if (el.editActualHeading) el.editActualHeading.textContent = `2. Actual Sales (${monthName} ${targetYear})`;
    if (el.editPriorYearHeading) el.editPriorYearHeading.textContent = `3. Last Year Figures (${monthName} ${targetYear - 1})`;
  }

  async function openEditBudgetModal(monthNum = null, yearNum = null) {
    const live = getLiveDate();
    const targetYear = yearNum || state.selectedYear || live.year;
    const targetMonth = monthNum || live.month;

    el.editBudgetStatus.className = 'hidden';
    populateEditModalSelectors(targetYear, targetMonth);

    let reportData = state.monthlyReportData && state.monthlyReportData.year === targetYear
      ? state.monthlyReportData
      : (state.editModalReportCache && state.editModalReportCache.year === targetYear ? state.editModalReportCache : null);

    if (!reportData) {
      try {
        const res = await apiFetch(`/api/monthly-report?year=${targetYear}`);
        reportData = await res.json();
        state.editModalReportCache = reportData;
      } catch (err) {
        console.error('Could not fetch monthly figures for edit modal', err);
      }
    }

    if (reportData && reportData.months) {
      const mData = reportData.months.find(m => m.month === targetMonth);
      if (mData) {
        el.inputBudgetSales.value = mData.budget_sales !== null && mData.budget_sales !== undefined ? mData.budget_sales : '';
        el.inputActualSales.value = mData.has_actual && mData.actual_sales !== null ? mData.actual_sales : '';
        el.inputPriorSales.value = mData.prior_year_sales !== null && mData.prior_year_sales !== undefined ? mData.prior_year_sales : '';
        el.inputBudgetNotes.value = mData.notes || '';

        if (el.editPriorYearHint) {
          if (mData.prior_year_source === 'previous_year_actuals') {
            el.editPriorYearHint.textContent = `Auto-linked from ${targetYear - 1} actuals`;
            el.editPriorYearHint.classList.remove('hidden');
          } else {
            el.editPriorYearHint.classList.add('hidden');
          }
        }
      }
    }
    el.editBudgetModal.classList.remove('hidden');
  }

  el.btnOpenEditBudget.addEventListener('click', () => {
    const live = getLiveDate();
    const focusVal = el.monthlyFilterMonth.value;
    const m = (focusVal === 'ytd' || focusVal === 'all' || !focusVal) ? live.month : parseInt(focusVal, 10);
    openEditBudgetModal(m, state.selectedYear);
  });

  if (el.editSelectYear) {
    el.editSelectYear.addEventListener('change', () => {
      const y = parseInt(el.editSelectYear.value, 10);
      const m = parseInt(el.editSelectMonth.value, 10) || getLiveDate().month;
      openEditBudgetModal(m, y);
    });
  }

  el.editSelectMonth.addEventListener('change', () => {
    const y = el.editSelectYear ? parseInt(el.editSelectYear.value, 10) : state.selectedYear;
    const m = parseInt(el.editSelectMonth.value, 10);
    openEditBudgetModal(m, y);
  });

  const closeEditBudgetModal = () => {
    el.editBudgetModal.classList.add('hidden');
  };

  el.btnCloseEditBudget.addEventListener('click', closeEditBudgetModal);
  el.btnCancelEditBudget.addEventListener('click', closeEditBudgetModal);

  el.formEditBudget.addEventListener('submit', async (e) => {
    e.preventDefault();
    const year = el.editSelectYear ? parseInt(el.editSelectYear.value, 10) : state.selectedYear;
    const month = parseInt(el.editSelectMonth.value, 10);
    const budgetSales = el.inputBudgetSales.value !== '' ? Number(el.inputBudgetSales.value) : 0;

    // Actual sales: null if blank (clears manual or falls back to CSV), number if filled
    const actualSales = el.inputActualSales.value !== '' ? Number(el.inputActualSales.value) : null;

    // Last year / Prior year figures
    const priorYearSales = el.inputPriorSales.value !== '' ? Number(el.inputPriorSales.value) : 0;
    const notes = el.inputBudgetNotes.value.trim();

    try {
      const res = await apiFetch(`/api/monthly-budgets/${month}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          year,
          budget_sales: budgetSales,
          actual_sales: actualSales,
          prior_year_sales: priorYearSales,
          notes
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update monthly figures');

      el.editBudgetStatus.textContent = `${MONTH_NAMES[month - 1]} ${year} figures saved successfully!`;
      el.editBudgetStatus.className = 'p-2.5 rounded-lg text-xs bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800';

      state.editModalReportCache = null;
      state.selectedYear = year;
      await loadYears();
      await Promise.all([loadMonthlyReport(), loadYearlyHistory()]);
      setTimeout(closeEditBudgetModal, 900);
    } catch (err) {
      el.editBudgetStatus.textContent = err.message;
      el.editBudgetStatus.className = 'p-2.5 rounded-lg text-xs bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800';
    }
  });

  // --- Overview Charts (Revenue & Channel & Risk) ---
  function renderCharts() {
    const c = getChartColors();
    const data = [...state.subgroupsData];
    if (data.length === 0) {
      if (chartRevMarginInstance) { chartRevMarginInstance.destroy(); chartRevMarginInstance = null; }
      if (chartMarginRankInstance) { chartMarginRankInstance.destroy(); chartMarginRankInstance = null; }
      if (chartReturnRiskInstance) { chartReturnRiskInstance.destroy(); chartReturnRiskInstance = null; }
      return;
    }

    data.sort((a, b) => b.sales - a.sales);
    const labels = data.map(d => `${d.subgroup} - ${d.subgroup_description}`);
    const salesArr = data.map(d => d.sales);
    const marginArr = data.map(d => d.margin);

    const ctxRevMargin = document.getElementById('chartRevenueMargin').getContext('2d');
    if (chartRevMarginInstance) chartRevMarginInstance.destroy();

    chartRevMarginInstance = new Chart(ctxRevMargin, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Sales Revenue (£)',
            data: salesArr,
            backgroundColor: 'rgba(2, 132, 199, 0.85)',
            borderColor: '#0284c7',
            borderWidth: 1,
            borderRadius: 4
          },
          {
            label: 'Gross Margin (£)',
            data: marginArr,
            backgroundColor: 'rgba(16, 185, 129, 0.85)',
            borderColor: '#10b981',
            borderWidth: 1,
            borderRadius: 4
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'top',
            labels: { color: c.textColor, font: { size: 11 } }
          },
          tooltip: {
            callbacks: {
              label: (ctx) => `${ctx.dataset.label}: ${formatCurrency(ctx.parsed.y)}`
            }
          }
        },
        scales: {
          x: {
            ticks: {
              color: c.textColor,
              font: { size: 10 },
              maxRotation: 45,
              minRotation: 30,
              callback: function(val, index) {
                const item = data[index];
                return item ? item.subgroup : '';
              }
            },
            grid: { display: false }
          },
          y: {
            ticks: {
              color: c.textColor,
              font: { size: 10 },
              callback: (val) => formatShortCurrency(val)
            },
            grid: { color: c.gridColor }
          }
        }
      }
    });

    const marginRankData = [...data].sort((a, b) => b.margin_pct - a.margin_pct);
    const rankLabels = marginRankData.map(d => `${d.subgroup} (${d.subgroup_description})`);
    const rankPct = marginRankData.map(d => d.margin_pct);
    const rankColors = marginRankData.map(d => {
      if (d.margin_pct >= 35) return 'rgba(16, 185, 129, 0.85)';
      if (d.margin_pct >= 25) return 'rgba(245, 158, 11, 0.85)';
      return 'rgba(244, 63, 94, 0.85)';
    });

    const ctxRank = document.getElementById('chartMarginRank').getContext('2d');
    if (chartMarginRankInstance) chartMarginRankInstance.destroy();

    chartMarginRankInstance = new Chart(ctxRank, {
      type: 'bar',
      data: {
        labels: rankLabels,
        datasets: [{
          label: 'Gross Margin %',
          data: rankPct,
          backgroundColor: rankColors,
          borderRadius: 4
        }]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => `Gross Margin: ${formatPct(ctx.parsed.x)}`
            }
          }
        },
        scales: {
          x: {
            ticks: {
              color: c.textColor,
              font: { size: 10 },
              callback: (val) => `${val}%`
            },
            grid: { color: c.gridColor }
          },
          y: {
            ticks: { color: c.textColor, font: { size: 10 } },
            grid: { display: false }
          }
        }
      }
    });

    const isSubgroupFiltered = (state.subgroup && state.subgroup !== 'all') || Boolean((state.search || '').trim());
    const riskData = (isSubgroupFiltered ? [...data] : [...data].filter(d => d.credits > 0 || d.invoices > 50))
      .sort((a, b) => b.credit_rate_pct - a.credit_rate_pct);
    const riskLabels = riskData.map(d => d.subgroup);
    const riskRates = riskData.map(d => d.credit_rate_pct);

    const ctxRisk = document.getElementById('chartReturnRisk').getContext('2d');
    if (chartReturnRiskInstance) chartReturnRiskInstance.destroy();

    chartReturnRiskInstance = new Chart(ctxRisk, {
      type: 'bar',
      data: {
        labels: riskLabels,
        datasets: [
          {
            label: 'Credit Return Rate (%)',
            data: riskRates,
            backgroundColor: 'rgba(244, 63, 94, 0.85)',
            borderRadius: 4
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: c.textColor, font: { size: 11 } } },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const item = riskData[ctx.dataIndex];
                return `Return Rate: ${formatPct(ctx.parsed.y)} (${item.credits} credits / ${item.invoices} invoices)`;
              }
            }
          }
        },
        scales: {
          x: { ticks: { color: c.textColor, font: { size: 10 } }, grid: { display: false } },
          y: {
            ticks: { color: c.textColor, font: { size: 10 }, callback: (val) => `${val}%` },
            grid: { color: c.gridColor }
          }
        }
      }
    });
  }

  function renderChannelChart(creditSales = 0, cashSales = 0) {
    const c = getChartColors();
    const ctxChannel = document.getElementById('chartChannelSplit').getContext('2d');
    if (chartChannelInstance) chartChannelInstance.destroy();

    chartChannelInstance = new Chart(ctxChannel, {
      type: 'doughnut',
      data: {
        labels: ['Credit Stock Sales', 'Cash Stock Sales'],
        datasets: [{
          data: [creditSales, cashSales],
          backgroundColor: ['#0284c7', '#14b8a6'],
          hoverBackgroundColor: ['#0369a1', '#0d9488'],
          borderColor: c.donutBorder,
          borderWidth: 3
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: c.textColor, font: { size: 11 }, padding: 12 }
          },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const total = creditSales + cashSales;
                const pct = total > 0 ? ((ctx.parsed / total) * 100).toFixed(1) : 0;
                return `${ctx.label}: ${formatCurrency(ctx.parsed)} (${pct}%)`;
              }
            }
          }
        },
        cutout: '70%'
      }
    });
  }

  // Load All Dashboard Data
  async function reloadAll() {
    await loadSubgroupOptions();
    await Promise.all([
      loadKpis(),
      loadSubgroups(),
      loadMonthlyReport(),
      loadYearlyHistory()
    ]);
  }

  // Global Filter Events
  if (el.overviewFilterYear) {
    el.overviewFilterYear.addEventListener('change', async () => {
      state.overviewYear = el.overviewFilterYear.value;
      state.date = 'all';
      await loadDates('all');
      await loadSubgroupOptions();
      await Promise.all([loadKpis(), loadSubgroups()]);
    });
  }

  el.filterDate.addEventListener('change', async () => {
    state.date = el.filterDate.value;
    await loadSubgroupOptions();
    await Promise.all([loadKpis(), loadSubgroups()]);
  });

  el.filterTosm.addEventListener('change', async () => {
    state.tosm = el.filterTosm.value;
    await loadSubgroupOptions();
    await Promise.all([loadKpis(), loadSubgroups()]);
  });

  if (el.filterSubgroup) {
    el.filterSubgroup.addEventListener('change', () => {
      applySubgroupFilter(el.filterSubgroup.value);
    });
  }

  if (el.btnClearSubgroupFilter) {
    el.btnClearSubgroupFilter.addEventListener('click', () => {
      applySubgroupFilter('all', { clearSearch: true });
    });
  }

  if (el.btnTableClearSubgroup) {
    el.btnTableClearSubgroup.addEventListener('click', () => {
      applySubgroupFilter('all', { clearSearch: true });
    });
  }

  let searchDebounceTimer = null;
  el.filterSearch.addEventListener('input', (e) => {
    state.search = e.target.value;
    updateActiveSubgroupBanner();
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      Promise.all([loadKpis(), loadSubgroups()]);
    }, 250);
  });

  el.tableSortBy.addEventListener('change', () => {
    state.sortBy = el.tableSortBy.value;
    loadSubgroups();
  });

  el.btnRefresh.addEventListener('click', () => {
    el.btnRefresh.classList.add('animate-spin');
    loadYears()
      .then(() => loadDates())
      .then(() => reloadAll())
      .finally(() => {
        setTimeout(() => el.btnRefresh.classList.remove('animate-spin'), 400);
      });
  });

  el.btnExport.addEventListener('click', () => {
    const params = new URLSearchParams();
    if (state.date) params.append('date', state.date);
    if (state.overviewYear && state.overviewYear !== 'all') params.append('year', state.overviewYear);
    if (state.tosm && state.tosm !== 'all') params.append('tosm', state.tosm);
    if (state.subgroup && state.subgroup !== 'all') params.append('subgroup', state.subgroup);
    if (state.search) params.append('search', state.search);
    if (state.token) params.append('token', state.token);
    window.location.href = `/api/export?${params.toString()}`;
  });

  // Client-side Period/Year Preview for Upload Modal
  function parseClientYearMonth(rawDate) {
    if (!rawDate) return null;
    const str = String(rawDate).trim().replace(/^"|"$/g, '');
    let m;
    if ((m = str.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})$/))) {
      const month = parseInt(m[2], 10), year = parseInt(m[3], 10);
      if (month >= 1 && month <= 12 && year >= 2000 && year <= 2100) return { year, month };
    }
    if ((m = str.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2})$/))) {
      const month = parseInt(m[2], 10), year = 2000 + parseInt(m[3], 10);
      if (month >= 1 && month <= 12) return { year, month };
    }
    if ((m = str.match(/^(\d{4})[\/\-\.](\d{1,2})(?:[\/\-\.](\d{1,2}))?/))) {
      const year = parseInt(m[1], 10), month = parseInt(m[2], 10);
      if (month >= 1 && month <= 12 && year >= 2000 && year <= 2100) return { year, month };
    }
    if ((m = str.match(/^(\d{1,2})[\/\-](\d{4})$/))) {
      const month = parseInt(m[1], 10), year = parseInt(m[2], 10);
      if (month >= 1 && month <= 12 && year >= 2000 && year <= 2100) return { year, month };
    }
    if ((m = str.match(/^(?:\d{1,2}[\s\-\/])?([A-Za-z]+)[\s\-\/,]+(\d{2,4})$/))) {
      const month = MONTH_NAME_MAP[m[1].toLowerCase()];
      const year = m[2].length === 2 ? 2000 + parseInt(m[2], 10) : parseInt(m[2], 10);
      if (month && year >= 2000 && year <= 2100) return { year, month };
    }
    return null;
  }

  function previewPeriodsInText(text) {
    if (!el.uploadDetectedPeriodBanner || !el.uploadDetectedPeriodText) return;
    if (!text || !text.trim()) {
      el.uploadDetectedPeriodBanner.classList.add('hidden');
      return;
    }

    const lines = text.split(/\r\n|\n|\r/).filter(l => l.trim().length > 0);
    if (lines.length < 2) {
      el.uploadDetectedPeriodBanner.classList.add('hidden');
      return;
    }

    const header = lines[0];
    const tabCount = (header.match(/\t/g) || []).length;
    const commaCount = (header.match(/,/g) || []).length;
    const semiCount = (header.match(/;/g) || []).length;
    const delim = tabCount > commaCount && tabCount > semiCount ? '\t' : (semiCount > commaCount ? ';' : ',');

    const cols = header.split(delim).map(h => h.trim().replace(/^"|"$/g, '').toLowerCase());
    const dateIdx = cols.findIndex(c => c === 'date' || c === 'record_date');
    if (dateIdx === -1) {
      el.uploadDetectedPeriodBanner.classList.add('hidden');
      return;
    }

    const foundMap = new Map();
    let dataRows = 0;
    for (let i = 1; i < lines.length; i++) {
      const parts = lines[i].split(delim);
      if (parts.length <= dateIdx) continue;
      const ym = parseClientYearMonth(parts[dateIdx]);
      dataRows++;
      if (ym) {
        const key = `${ym.year}-${String(ym.month).padStart(2, '0')}`;
        if (!foundMap.has(key)) foundMap.set(key, { ...ym, count: 0 });
        foundMap.get(key).count++;
      }
    }

    if (foundMap.size === 0) {
      el.uploadDetectedPeriodBanner.classList.add('hidden');
      return;
    }

    const periods = Array.from(foundMap.values());
    const labels = periods.map(p => `${MONTH_NAMES[p.month - 1]} ${p.year}`);
    const newYears = [...new Set(periods.map(p => p.year))].filter(y => !state.availableYears.includes(y));
    const newYearNote = newYears.length > 0
      ? ` — New year (${newYears.join(', ')}) will be added to Yearly History automatically!`
      : '';

    el.uploadDetectedPeriodText.textContent = `Detected Period: ${labels.join(', ')} (${dataRows} rows)${newYearNote}`;
    el.uploadDetectedPeriodBanner.classList.remove('hidden');
  }

  // Modal Handling: Upload
  el.btnOpenUpload.addEventListener('click', () => {
    el.uploadStatus.className = 'hidden';
    if (el.uploadDetectedPeriodBanner) el.uploadDetectedPeriodBanner.classList.add('hidden');
    el.uploadModal.classList.remove('hidden');
  });

  const closeUploadModal = () => {
    el.uploadModal.classList.add('hidden');
    state.selectedFile = null;
    el.fileInput.value = '';
    el.selectedFileInfo.classList.add('hidden');
    el.dropzone.classList.remove('hidden');
    el.pasteContent.value = '';
    if (el.uploadDetectedPeriodBanner) el.uploadDetectedPeriodBanner.classList.add('hidden');
  };

  el.btnCloseUpload.addEventListener('click', closeUploadModal);
  el.btnCancelUpload.addEventListener('click', closeUploadModal);

  el.tabBtnFile.addEventListener('click', () => {
    el.tabBtnFile.className = 'py-2 px-4 text-sky-600 dark:text-sky-400 border-b-2 border-sky-500 transition-colors font-semibold';
    el.tabBtnPaste.className = 'py-2 px-4 text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors';
    el.tabContentFile.classList.remove('hidden');
    el.tabContentPaste.classList.add('hidden');
  });

  el.tabBtnPaste.addEventListener('click', () => {
    el.tabBtnPaste.className = 'py-2 px-4 text-sky-600 dark:text-sky-400 border-b-2 border-sky-500 transition-colors font-semibold';
    el.tabBtnFile.className = 'py-2 px-4 text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors';
    el.tabContentPaste.classList.remove('hidden');
    el.tabContentFile.classList.add('hidden');
    previewPeriodsInText(el.pasteContent.value);
  });

  el.pasteContent.addEventListener('input', () => {
    previewPeriodsInText(el.pasteContent.value);
  });

  // Drag & Drop
  el.dropzone.addEventListener('click', () => el.fileInput.click());
  el.dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    el.dropzone.classList.add('dragover');
  });
  el.dropzone.addEventListener('dragleave', () => el.dropzone.classList.remove('dragover'));
  el.dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    el.dropzone.classList.remove('dragover');
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileSelected(e.dataTransfer.files[0]);
    }
  });

  el.fileInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files.length > 0) {
      handleFileSelected(e.target.files[0]);
    }
  });

  function handleFileSelected(file) {
    state.selectedFile = file;
    el.selectedFileName.textContent = file.name;
    el.selectedFileSize.textContent = `(${(file.size / 1024).toFixed(1)} KB)`;
    el.dropzone.classList.add('hidden');
    el.selectedFileInfo.classList.remove('hidden');

    // Read file text to preview detected year & month immediately
    const reader = new FileReader();
    reader.onload = (ev) => {
      previewPeriodsInText(String(ev.target.result || ''));
    };
    reader.readAsText(file.slice(0, 128 * 1024));
  }

  el.btnRemoveFile.addEventListener('click', () => {
    state.selectedFile = null;
    el.fileInput.value = '';
    el.selectedFileInfo.classList.add('hidden');
    el.dropzone.classList.remove('hidden');
    if (el.uploadDetectedPeriodBanner) el.uploadDetectedPeriodBanner.classList.add('hidden');
  });

  async function applyPostUploadState(data) {
    if (data.detected_year) {
      state.selectedYear = data.detected_year;
      state.overviewYear = String(data.detected_year);
      if (data.detected_month) {
        state.monthlyFocus = String(data.detected_month);
      }
    }
    await loadYears();
    await loadDates(data.reporting_date || 'all');
    await reloadAll();
  }

  // Submit Upload
  el.btnSubmitUpload.addEventListener('click', async () => {
    el.uploadStatus.className = 'hidden';
    const modeRadio = document.querySelector('input[name="uploadMode"]:checked');
    const overwritePeriod = modeRadio ? modeRadio.value === 'overwrite' : true;

    if (state.selectedFile) {
      const formData = new FormData();
      formData.append('file', state.selectedFile);
      formData.append('overwrite_period', overwritePeriod);

      el.btnSubmitUpload.disabled = true;
      el.btnSubmitUpload.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Ingesting...';

      try {
        const res = await apiFetch('/api/upload', { method: 'POST', body: formData });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Upload failed');

        const periodDesc = data.detected_month_name && data.detected_year
          ? `${data.detected_month_name} ${data.detected_year}`
          : data.reporting_date;
        showUploadStatus(`Successfully ingested ${data.rows_inserted} records for ${periodDesc}! (Batch #${data.batch_id})`, 'success');
        await applyPostUploadState(data);
        setTimeout(closeUploadModal, 1400);
      } catch (err) {
        showUploadStatus(err.message, 'error');
      } finally {
        el.btnSubmitUpload.disabled = false;
        el.btnSubmitUpload.innerHTML = '<i class="fa-solid fa-check"></i> Process & Ingest';
      }
      return;
    }

    const pasted = el.pasteContent.value.trim();
    if (pasted) {
      el.btnSubmitUpload.disabled = true;
      el.btnSubmitUpload.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Ingesting...';

      try {
        const res = await apiFetch('/api/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            content: pasted,
            filename: 'monthly_upload.tsv',
            overwrite_period: overwritePeriod
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Upload failed');

        const periodDesc = data.detected_month_name && data.detected_year
          ? `${data.detected_month_name} ${data.detected_year}`
          : data.reporting_date;
        showUploadStatus(`Successfully parsed & stored ${data.rows_inserted} records for ${periodDesc}!`, 'success');
        await applyPostUploadState(data);
        setTimeout(closeUploadModal, 1400);
      } catch (err) {
        showUploadStatus(err.message, 'error');
      } finally {
        el.btnSubmitUpload.disabled = false;
        el.btnSubmitUpload.innerHTML = '<i class="fa-solid fa-check"></i> Process & Ingest';
      }
      return;
    }

    showUploadStatus('Please select a file or paste text before submitting.', 'error');
  });

  function showUploadStatus(msg, type) {
    el.uploadStatus.textContent = msg;
    if (type === 'success') {
      el.uploadStatus.className = 'p-3 rounded-lg text-xs bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800';
    } else {
      el.uploadStatus.className = 'p-3 rounded-lg text-xs bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800';
    }
  }

  // Reset to Baseline Sample
  el.btnResetSeed.addEventListener('click', async () => {
    if (!confirm('Reset database to the baseline sample dataset? All incremental batches will be replaced.')) {
      return;
    }
    try {
      const res = await apiFetch('/api/seed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force: true })
      });
      const data = await res.json();
      if (data.success) {
        showUploadStatus(`Database reset to ${data.count} baseline records!`, 'success');
        await loadYears();
        await loadDates('all');
        await reloadAll();
        setTimeout(closeUploadModal, 1200);
      } else {
        showUploadStatus(data.error || 'Failed to reset seed data', 'error');
      }
    } catch (e) {
      showUploadStatus(e.message, 'error');
    }
  });

  // Clear All Imported Data (Admin Only)
  async function clearAllImportedData() {
    if (!confirm('Are you sure you want to delete ALL imported batches and sales records? This will clear all data and start completely fresh. This cannot be undone.')) {
      return;
    }
    try {
      const res = await apiFetch('/api/clear-all-data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const data = await res.json();
      if (data.success) {
        showUploadStatus(`All imported data cleared! (${data.deleted_records} records removed)`, 'success');
        await loadYears();
        await loadDates('all');
        await reloadAll();
        if (el.batchesModal && !el.batchesModal.classList.contains('hidden')) {
          await refreshBatchesList();
        }
        setTimeout(() => {
          closeUploadModal();
        }, 1200);
      } else {
        alert(data.error || 'Failed to clear data');
      }
    } catch (e) {
      alert('Error clearing data: ' + e.message);
    }
  }

  if (el.btnClearAllData) {
    el.btnClearAllData.addEventListener('click', clearAllImportedData);
  }

  if (el.btnClearAllBatches) {
    el.btnClearAllBatches.addEventListener('click', clearAllImportedData);
  }

  // Batches Modal with Delete Batch support
  async function refreshBatchesList() {
    try {
      const healthRes = await fetch('/api/health');
      const healthData = await healthRes.json();
      el.batchesDbDialect.textContent = healthData.database || 'SQLite';

      const batchesRes = await apiFetch('/api/batches');
      const batchesData = await batchesRes.json();
      const batches = batchesData.batches || [];

      if (batches.length === 0) {
        el.batchesTableBody.innerHTML = '<tr><td colspan="8" class="p-3 text-center text-slate-400">No batches found</td></tr>';
      } else {
        const isAdmin = state.user && state.user.role === 'admin';
        el.batchesTableBody.innerHTML = batches.map(b => `
          <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/50">
            <td class="p-2.5 font-mono text-sky-600 dark:text-sky-400 font-bold">#${b.id}</td>
            <td class="p-2.5 font-medium text-slate-800 dark:text-white">${b.filename}</td>
            <td class="p-2.5 text-center font-mono font-bold text-slate-700 dark:text-slate-200">${b.reporting_year || '—'}</td>
            <td class="p-2.5 text-right font-mono">${b.row_count}</td>
            <td class="p-2.5 text-right font-mono text-emerald-600 dark:text-emerald-400 font-semibold">${formatCurrency(b.total_sales)}</td>
            <td class="p-2.5 font-semibold text-slate-700 dark:text-slate-300">${b.reporting_date || '-'}</td>
            <td class="p-2.5 text-slate-500 dark:text-slate-400 text-[11px]">${new Date(b.uploaded_at).toLocaleDateString()}</td>
            <td class="p-2.5 text-center">
              ${isAdmin ? `
              <button data-batch-id="${b.id}" class="btnDeleteBatch px-2 py-0.5 rounded text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950 font-medium text-[11px] border border-rose-200 dark:border-rose-900 transition-colors">
                <i class="fa-solid fa-trash-can mr-1"></i>Delete
              </button>` : `<span class="text-slate-400 text-[11px] font-mono">—</span>`}
            </td>
          </tr>
        `).join('');

        if (isAdmin) {
          document.querySelectorAll('.btnDeleteBatch').forEach(btn => {
            btn.addEventListener('click', async (e) => {
              const batchId = e.currentTarget.getAttribute('data-batch-id');
              if (!confirm(`Delete Batch #${batchId} and all associated records?`)) return;

              try {
                const delRes = await apiFetch(`/api/batches/${batchId}`, { method: 'DELETE' });
                const delJson = await delRes.json();
                if (delJson.success) {
                  await refreshBatchesList();
                  await loadYears();
                  await loadDates();
                  await reloadAll();
                } else {
                  alert(delJson.error || 'Failed to delete batch');
                }
              } catch (err) {
                alert('Error deleting batch: ' + err.message);
              }
            });
          });
        }
      }
    } catch (e) {
      console.error(e);
    }
  }

  el.btnOpenBatches.addEventListener('click', async () => {
    await refreshBatchesList();
    el.batchesModal.classList.remove('hidden');
  });

  el.btnCloseBatches.addEventListener('click', () => el.batchesModal.classList.add('hidden'));
  el.btnDismissBatches.addEventListener('click', () => el.batchesModal.classList.add('hidden'));

  // ==================== USER MANAGEMENT (ADMIN ONLY) ====================
  async function loadUsers() {
    try {
      const res = await apiFetch('/api/users');
      const data = await res.json();
      const users = data.users || [];

      if (el.userCountBadge) {
        el.userCountBadge.textContent = `${users.length} ${users.length === 1 ? 'user' : 'users'}`;
      }

      if (users.length === 0) {
        el.usersTableBody.innerHTML = '<tr><td colspan="5" class="p-3 text-center text-slate-400">No users found</td></tr>';
        return;
      }

      el.usersTableBody.innerHTML = users.map(u => {
        const isCurrent = state.user && state.user.id === u.id;
        const isAdminRole = u.role === 'admin';
        const roleBadge = isAdminRole
          ? '<span class="px-2 py-0.5 rounded font-bold text-[10px] bg-sky-50 text-sky-700 dark:bg-sky-950 dark:text-sky-300 border border-sky-200 dark:border-sky-800">Admin</span>'
          : '<span class="px-2 py-0.5 rounded font-medium text-[10px] bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700">Viewer</span>';

        const createdDate = u.created_at ? new Date(u.created_at).toLocaleDateString() : '—';

        return `
          <tr class="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
            <td class="p-2.5 font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <span>${u.username}</span>
              ${isCurrent ? '<span class="text-[9px] px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 font-semibold">(You)</span>' : ''}
            </td>
            <td class="p-2.5 text-slate-600 dark:text-slate-300">${u.full_name || '—'}</td>
            <td class="p-2.5 text-center">${roleBadge}</td>
            <td class="p-2.5 text-slate-500 dark:text-slate-400 text-[11px]">${createdDate}</td>
            <td class="p-2.5 text-center space-x-1">
              <button class="btnOpenResetPass px-2 py-0.5 rounded text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950 font-medium text-[11px] border border-amber-200 dark:border-amber-900 transition-colors" data-id="${u.id}" data-username="${u.username}">
                <i class="fa-solid fa-key mr-1"></i>Password
              </button>
              ${!isCurrent ? `
              <button class="btnDeleteUserRow px-2 py-0.5 rounded text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950 font-medium text-[11px] border border-rose-200 dark:border-rose-900 transition-colors" data-id="${u.id}" data-username="${u.username}">
                <i class="fa-solid fa-trash-can mr-1"></i>Delete
              </button>` : ''}
            </td>
          </tr>
        `;
      }).join('');

      // Wire up reset password buttons
      document.querySelectorAll('.btnOpenResetPass').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const id = e.currentTarget.getAttribute('data-id');
          const username = e.currentTarget.getAttribute('data-username');
          openResetPasswordModal(id, username);
        });
      });

      // Wire up delete user buttons
      document.querySelectorAll('.btnDeleteUserRow').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          const id = e.currentTarget.getAttribute('data-id');
          const username = e.currentTarget.getAttribute('data-username');
          if (!confirm(`Are you sure you want to delete user account "${username}"?`)) return;

          try {
            const delRes = await apiFetch(`/api/users/${id}`, { method: 'DELETE' });
            const delData = await delRes.json();
            if (!delRes.ok) throw new Error(delData.error || 'Failed to delete user');
            await loadUsers();
          } catch (err) {
            alert(err.message);
          }
        });
      });
    } catch (err) {
      console.error('Error loading users:', err);
    }
  }

  function openUserManagementModal() {
    if (el.addUserAlert) el.addUserAlert.className = 'hidden';
    if (el.formAddUser) el.formAddUser.reset();
    loadUsers();
    el.userManagementModal.classList.remove('hidden');
  }

  if (el.btnManageUsers) {
    el.btnManageUsers.addEventListener('click', openUserManagementModal);
  }
  if (el.btnCloseUserManagement) {
    el.btnCloseUserManagement.addEventListener('click', () => el.userManagementModal.classList.add('hidden'));
  }
  if (el.btnDismissUserManagement) {
    el.btnDismissUserManagement.addEventListener('click', () => el.userManagementModal.classList.add('hidden'));
  }

  // Create User Form
  if (el.formAddUser) {
    el.formAddUser.addEventListener('submit', async (e) => {
      e.preventDefault();
      el.addUserAlert.className = 'hidden';

      const username = el.newUserUsername.value.trim();
      const full_name = el.newUserFullName.value.trim();
      const password = el.newUserPassword.value;
      const role = el.newUserRole.value;

      el.btnCreateUser.disabled = true;
      el.btnCreateUser.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Creating...';

      try {
        const res = await apiFetch('/api/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, full_name, password, role })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to create user');

        el.addUserAlert.textContent = `User "${data.user.username}" created successfully with ${data.user.role === 'admin' ? 'Administrator' : 'View Only'} access!`;
        el.addUserAlert.className = 'p-2.5 rounded-lg text-xs bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800';

        el.formAddUser.reset();
        await loadUsers();
      } catch (err) {
        el.addUserAlert.textContent = err.message;
        el.addUserAlert.className = 'p-2.5 rounded-lg text-xs bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800';
      } finally {
        el.btnCreateUser.disabled = false;
        el.btnCreateUser.innerHTML = '<i class="fa-solid fa-plus"></i> Create User';
      }
    });
  }

  // Reset / Assign Password Modal
  function openResetPasswordModal(userId, username) {
    if (el.resetPasswordAlert) el.resetPasswordAlert.className = 'hidden';
    el.resetPasswordUserId.value = userId;
    el.resetPasswordTitle.textContent = `Assign Password for "${username}"`;
    el.resetPasswordInput.value = '';
    el.resetPasswordModal.classList.remove('hidden');
    el.resetPasswordInput.focus();
  }

  if (el.btnCloseResetPassword) {
    el.btnCloseResetPassword.addEventListener('click', () => el.resetPasswordModal.classList.add('hidden'));
  }
  if (el.btnCancelResetPassword) {
    el.btnCancelResetPassword.addEventListener('click', () => el.resetPasswordModal.classList.add('hidden'));
  }

  if (el.formResetPassword) {
    el.formResetPassword.addEventListener('submit', async (e) => {
      e.preventDefault();
      const userId = el.resetPasswordUserId.value;
      const newPassword = el.resetPasswordInput.value;

      el.btnSaveNewPassword.disabled = true;
      el.btnSaveNewPassword.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving...';

      try {
        const res = await apiFetch(`/api/users/${userId}/password`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: newPassword })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to update password');

        el.resetPasswordAlert.textContent = data.message || 'Password updated successfully!';
        el.resetPasswordAlert.className = 'p-2.5 rounded-lg text-xs bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800';

        setTimeout(() => {
          el.resetPasswordModal.classList.add('hidden');
        }, 1200);
      } catch (err) {
        el.resetPasswordAlert.textContent = err.message;
        el.resetPasswordAlert.className = 'p-2.5 rounded-lg text-xs bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800';
      } finally {
        el.btnSaveNewPassword.disabled = false;
        el.btnSaveNewPassword.innerHTML = 'Save Password';
      }
    });
  }

  // ==================== LOGIN & LOGOUT HANDLERS ====================
  if (el.formLogin) {
    el.formLogin.addEventListener('submit', async (e) => {
      e.preventDefault();
      el.loginAlert.classList.add('hidden');
      const username = el.loginUsername.value.trim();
      const password = el.loginPassword.value;

      el.btnLoginSubmit.disabled = true;
      el.btnLoginSubmit.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Signing in...';

      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password })
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Invalid credentials.');
        }

        state.token = data.token;
        state.user = data.user;
        localStorage.setItem('roofing_token', data.token);
        localStorage.setItem('roofing_user', JSON.stringify(data.user));

        applyUserPermissions(data.user);
        await loadYears();
        await loadDates();
        await reloadAll();
      } catch (err) {
        showLoginAlert(err.message, 'error');
      } finally {
        el.btnLoginSubmit.disabled = false;
        el.btnLoginSubmit.innerHTML = '<i class="fa-solid fa-right-to-bracket"></i> Sign In';
      }
    });
  }

  if (el.btnLogout) {
    el.btnLogout.addEventListener('click', () => {
      handleUnauthorized('You have signed out successfully.');
    });
  }

  // ==================== BOOT APPLICATION ====================
  async function initApp() {
    loadHealth();

    if (!state.token) {
      applyUserPermissions(null);
      return;
    }

    try {
      const res = await apiFetch('/api/auth/me');
      if (res.ok) {
        const data = await res.json();
        state.user = data.user;
        localStorage.setItem('roofing_user', JSON.stringify(data.user));
        applyUserPermissions(state.user);
        await loadYears();
        await loadDates();
        await reloadAll();
      } else {
        handleUnauthorized();
      }
    } catch (e) {
      console.warn('Authentication check failed:', e);
      handleUnauthorized();
    }
  }

  initApp();
});

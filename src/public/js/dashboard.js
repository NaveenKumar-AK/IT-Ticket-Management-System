(function initManagerDashboard() {
  const root = document.getElementById('dashboardRoot');
  if (!root) return;

  const defaultThreshold = Number(root.dataset.defaultThreshold || 3);

  const loadingState = document.getElementById('dashboardLoadingState');
  const forbiddenState = document.getElementById('dashboardForbiddenState');
  const forbiddenMessageEl = document.getElementById('dashboardForbiddenMessage');
  const errorState = document.getElementById('dashboardErrorState');
  const errorMessageEl = document.getElementById('dashboardErrorMessage');
  const retryBtn = document.getElementById('dashboardRetryBtn');
  const contentEl = document.getElementById('dashboardContent');

  const subtitleEl = document.getElementById('dashboardSubtitle');
  const thresholdForm = document.getElementById('thresholdForm');
  const thresholdInput = document.getElementById('thresholdDaysInput');
  const thresholdErrorEl = document.getElementById('thresholdError');
  const workloadWarningBanner = document.getElementById('workloadWarningBanner');

  const kpiUnassigned = document.getElementById('kpiUnassigned');
  const kpiOverdueLabel = document.getElementById('kpiOverdueLabel');
  const kpiOverdue = document.getElementById('kpiOverdue');
  const kpiClosedMonth = document.getElementById('kpiClosedMonth');
  const kpiClosedCompare = document.getElementById('kpiClosedCompare');
  const kpiAvgResolution = document.getElementById('kpiAvgResolution');

  const statusChartList = document.getElementById('statusChartList');
  const techWorkloadList = document.getElementById('techWorkloadList');

  const ageingTableHeading = document.getElementById('ageingTableHeading');
  const ageingEmptyState = document.getElementById('ageingEmptyState');
  const ageingEmptyDesc = document.getElementById('ageingEmptyDesc');
  const ageingTableWrapper = document.getElementById('ageingTableWrapper');
  const ageingTableBody = document.getElementById('ageingTableBody');

  const oldestUnassignedSection = document.getElementById('oldestUnassignedSection');
  const oldestUnassignedBody = document.getElementById('oldestUnassignedBody');

  let currentThreshold = defaultThreshold;

  function showOnlyState(which) {
    loadingState.classList.toggle('is-hidden', which !== 'loading');
    forbiddenState.classList.toggle('is-hidden', which !== 'forbidden');
    errorState.classList.toggle('is-hidden', which !== 'error');
    contentEl.classList.toggle('is-hidden', which !== 'data');
  }

  function statusClass(status) {
    switch (status) {
      case 'New':
        return 'status-new';
      case 'In Progress':
        return 'status-progress';
      case 'Resolved':
        return 'status-resolved';
      case 'Reopened':
        return 'status-reopened';
      default:
        return 'status-new';
    }
  }

  function statusBarColor(status) {
    switch (status) {
      case 'New':
        return 'bar-new';
      case 'In Progress':
        return 'bar-progress';
      case 'Resolved':
        return 'bar-resolved';
      case 'Reopened':
        return 'bar-reopened';
      default:
        return 'bar-new';
    }
  }

  function createEl(tag, className, textContent) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (textContent !== undefined) el.textContent = textContent;
    return el;
  }

  function renderStatusBreakdown(countsByStatus = {}) {
    statusChartList.textContent = '';
    const entries = Object.entries(countsByStatus);
    const total = entries.reduce((sum, [, count]) => sum + count, 0);

    entries.forEach(([status, count]) => {
      const pct = total > 0 ? Math.round((count / total) * 100) : 0;

      const row = createEl('div', 'bar-row');
      const header = createEl('div', 'bar-row-header');
      header.appendChild(createEl('span', 'bar-label', status));
      header.appendChild(createEl('span', 'bar-value', `${count} (${pct}%)`));

      const track = createEl('div', 'bar-track');
      const fill = createEl('div', `bar-fill ${statusBarColor(status)}`);
      fill.style.width = `${pct}%`;
      track.appendChild(fill);

      row.appendChild(header);
      row.appendChild(track);
      statusChartList.appendChild(row);
    });
  }

  function renderTechnicianWorkload(rows = []) {
    techWorkloadList.textContent = '';
    const maxTotal = Math.max(1, ...rows.map((r) => r.total));

    rows.forEach((row) => {
      if (row.isUnassignedBucket && row.total === 0) {
        return;
      }

      const item = createEl('div', 'tech-workload-row');

      const topLine = createEl('div', 'tech-workload-top');
      const nameWrap = createEl('div', 'tech-name-wrap');
      nameWrap.appendChild(createEl('strong', 'tech-name', row.name));
      if (row.isManager) {
        nameWrap.appendChild(createEl('span', 'category-pill', 'Manager'));
      }
      if (row.isUnassignedBucket) {
        nameWrap.appendChild(createEl('span', 'assignee-unassigned', 'Legacy'));
      }
      topLine.appendChild(nameWrap);

      const metricsWrap = createEl('div', 'tech-metrics-wrap');
      metricsWrap.appendChild(
        createEl(
          'span',
          'tech-counts-text',
          `Open: ${row.open} · In Progress: ${row.inProgress} · Resolved: ${row.resolved}`
        )
      );
      if (!row.isUnassignedBucket) {
        const transferWrap = createEl('span', 'tech-transfer-pills');
        transferWrap.appendChild(createEl('span', 'transfer-in-pill', `In: ${row.transfersIn || 0}`));
        transferWrap.appendChild(createEl('span', 'transfer-out-pill', `Out: ${row.transfersOut || 0}`));
        metricsWrap.appendChild(transferWrap);
      }
      topLine.appendChild(metricsWrap);

      const track = createEl('div', 'stacked-bar-track');
      const openPct = Math.round((row.open / maxTotal) * 100);
      const resolvedPct = Math.round((row.resolved / maxTotal) * 100);

      const openBar = createEl('div', 'stacked-bar-open');
      openBar.style.width = `${openPct}%`;
      openBar.title = `Open: ${row.open}`;

      const resolvedBar = createEl('div', 'stacked-bar-resolved');
      resolvedBar.style.width = `${resolvedPct}%`;
      resolvedBar.title = `Resolved: ${row.resolved}`;

      track.appendChild(openBar);
      track.appendChild(resolvedBar);

      item.appendChild(topLine);
      item.appendChild(track);
      techWorkloadList.appendChild(item);
    });
  }

  function renderAgeingTable(ageingData) {
    ageingTableBody.textContent = '';
    const items = (ageingData && ageingData.items) || [];
    const threshold = ageingData ? ageingData.thresholdDays : currentThreshold;

    if (ageingTableHeading) {
      ageingTableHeading.textContent = `Ageing Tickets (> ${threshold} days) — ${items.length}`;
    }

    if (items.length === 0) {
      ageingEmptyDesc.textContent = `No open tickets have been open longer than ${threshold} day${threshold === 1 ? '' : 's'}.`;
      ageingEmptyState.classList.remove('is-hidden');
      ageingTableWrapper.classList.add('is-hidden');
      return;
    }

    ageingEmptyState.classList.add('is-hidden');
    ageingTableWrapper.classList.remove('is-hidden');

    items.forEach((ticket) => {
      const tr = document.createElement('tr');
      tr.classList.add('is-overdue');

      const tdNum = createEl('td');
      const numLink = createEl('a', 'ticket-key-link', ticket.ticketNumber);
      numLink.href = `/tickets/${ticket._id}`;
      tdNum.appendChild(numLink);

      const tdTitle = createEl('td');
      const titleLink = createEl('a', 'ticket-title-link', ticket.title);
      titleLink.href = `/tickets/${ticket._id}`;
      const sub = createEl('div', 'ticket-requester', `Requested by ${ticket.requesterName || 'Anonymous'}`);
      tdTitle.appendChild(titleLink);
      tdTitle.appendChild(sub);

      const tdCat = createEl('td');
      tdCat.appendChild(createEl('span', 'category-pill', ticket.category));

      const tdStatus = createEl('td');
      tdStatus.appendChild(createEl('span', `status-badge ${statusClass(ticket.status)}`, ticket.status));

      const tdAssignee = createEl('td');
      if (ticket.assignee) {
        tdAssignee.appendChild(createEl('span', 'assignee-chip', ticket.assignee));
      } else {
        tdAssignee.appendChild(createEl('span', 'assignee-unassigned', 'Unassigned'));
      }

      const tdAge = createEl('td');
      const ageStack = createEl('div', 'age-stack');
      ageStack.appendChild(createEl('span', 'age-label', ticket.ageLabel));
      ageStack.appendChild(createEl('span', 'overdue-badge', `+${ticket.daysOverThreshold}d overdue`));
      tdAge.appendChild(ageStack);

      tr.appendChild(tdNum);
      tr.appendChild(tdTitle);
      tr.appendChild(tdCat);
      tr.appendChild(tdStatus);
      tr.appendChild(tdAssignee);
      tr.appendChild(tdAge);
      ageingTableBody.appendChild(tr);
    });
  }

  function renderOldestUnassigned(data) {
    oldestUnassignedBody.textContent = '';
    const items = data.oldestUnassigned || [];

    if (!data.unassignedCount || items.length === 0) {
      oldestUnassignedSection.classList.add('is-hidden');
      return;
    }

    oldestUnassignedSection.classList.remove('is-hidden');
    items.forEach((ticket) => {
      const tr = document.createElement('tr');

      const tdNum = createEl('td');
      const numLink = createEl('a', 'ticket-key-link', ticket.ticketNumber);
      numLink.href = `/tickets/${ticket._id}`;
      tdNum.appendChild(numLink);

      const tdTitle = createEl('td');
      const titleLink = createEl('a', 'ticket-title-link', ticket.title);
      titleLink.href = `/tickets/${ticket._id}`;
      const sub = createEl('div', 'ticket-requester', `Requested by ${ticket.requesterName || 'Anonymous'}`);
      tdTitle.appendChild(titleLink);
      tdTitle.appendChild(sub);

      const tdCat = createEl('td');
      tdCat.appendChild(createEl('span', 'category-pill', ticket.category));

      const tdStatus = createEl('td');
      tdStatus.appendChild(createEl('span', `status-badge ${statusClass(ticket.status)}`, ticket.status));

      const tdAge = createEl('td');
      tdAge.appendChild(createEl('span', 'age-label', ticket.ageLabel));

      tr.appendChild(tdNum);
      tr.appendChild(tdTitle);
      tr.appendChild(tdCat);
      tr.appendChild(tdStatus);
      tr.appendChild(tdAge);
      oldestUnassignedBody.appendChild(tr);
    });
  }

  function renderDashboard(data) {
    currentThreshold = data.thresholdDays;
    if (thresholdInput) {
      thresholdInput.value = String(data.thresholdDays);
    }

    subtitleEl.textContent = `Month: ${data.currentMonthLabel} (${data.timeZone}) · Threshold: ${data.thresholdDays} day${data.thresholdDays === 1 ? '' : 's'}`;

    if (data.workloadBalance && data.workloadBalance.isImbalanced && data.workloadBalance.message) {
      workloadWarningBanner.textContent = data.workloadBalance.message;
      workloadWarningBanner.classList.remove('is-hidden');
    } else {
      workloadWarningBanner.textContent = '';
      workloadWarningBanner.classList.add('is-hidden');
    }

    kpiUnassigned.textContent = String(data.unassignedCount || 0);
    kpiOverdueLabel.textContent = `Overdue (> ${data.thresholdDays}d)`;
    kpiOverdue.textContent = String((data.ageingTickets && data.ageingTickets.count) || 0);
    kpiClosedMonth.textContent = String(data.closedThisMonth || 0);
    kpiClosedCompare.textContent = `vs. ${data.closedLastMonth || 0} in ${data.prevMonthLabel}`;
    kpiAvgResolution.textContent = `${data.averageResolutionDays || 0}d`;

    renderStatusBreakdown(data.countsByStatus);
    renderTechnicianWorkload(data.countsByTechnician);
    renderAgeingTable(data.ageingTickets);
    renderOldestUnassigned(data);
  }

  async function fetchDashboard() {
    showOnlyState('loading');
    try {
      const data = await window.api.get(
        `/api/dashboard?thresholdDays=${encodeURIComponent(currentThreshold)}`,
        { silentErrorToast: true }
      );
      renderDashboard(data);
      showOnlyState('data');
    } catch (err) {
      if (err.status === 403) {
        if (forbiddenMessageEl) {
          forbiddenMessageEl.textContent =
            err.message ||
            'Manager privileges are required to view the analytics dashboard.';
        }
        showOnlyState('forbidden');
        return;
      }

      if (errorMessageEl) {
        errorMessageEl.textContent = err.message || 'Unable to load manager dashboard.';
      }
      showOnlyState('error');
    }
  }

  if (thresholdForm) {
    thresholdForm.addEventListener('submit', (event) => {
      event.preventDefault();
      if (thresholdErrorEl) thresholdErrorEl.textContent = '';
      if (thresholdInput) thresholdInput.classList.remove('is-invalid');

      const val = Number(thresholdInput ? thresholdInput.value : defaultThreshold);
      if (!Number.isInteger(val) || val < 1 || val > 60) {
        if (thresholdErrorEl) {
          thresholdErrorEl.textContent = 'Enter a whole number between 1 and 60 days';
        }
        if (thresholdInput) thresholdInput.classList.add('is-invalid');
        return;
      }

      currentThreshold = val;
      fetchDashboard();
    });
  }

  if (retryBtn) {
    retryBtn.addEventListener('click', fetchDashboard);
  }

  window.addEventListener('identity:change', fetchDashboard);

  fetchDashboard();
})();

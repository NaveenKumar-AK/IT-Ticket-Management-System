(function initTicketsListPage() {
  const tableBody = document.getElementById('ticketsTableBody');
  if (!tableBody) return;

  const searchInput = document.getElementById('filterSearch');
  const statusSelect = document.getElementById('filterStatus');
  const assigneeSelect = document.getElementById('filterAssignee');
  const sortSelect = document.getElementById('filterSort');
  const clearFiltersBtn = document.getElementById('clearFiltersBtn');

  const loadingState = document.getElementById('ticketsLoadingState');
  const errorState = document.getElementById('ticketsErrorState');
  const errorMessageEl = document.getElementById('ticketsErrorMessage');
  const retryLoadBtn = document.getElementById('retryLoadBtn');

  const emptyState = document.getElementById('ticketsEmptyState');
  const emptyTitleEl = document.getElementById('emptyStateTitle');
  const emptyDescEl = document.getElementById('emptyStateDescription');
  const emptyRaiseBtn = document.getElementById('emptyRaiseBtn');
  const emptyClearBtn = document.getElementById('emptyClearBtn');

  const tableWrapper = document.getElementById('ticketsTableWrapper');
  const paginationBar = document.getElementById('paginationBar');
  const paginationInfo = document.getElementById('paginationInfo');
  const pageIndicator = document.getElementById('pageIndicator');
  const prevPageBtn = document.getElementById('prevPageBtn');
  const nextPageBtn = document.getElementById('nextPageBtn');
  const summaryText = document.getElementById('queueSummaryText');

  const DEFAULT_LIMIT = 20;
  let debounceTimer = null;
  let activeRequestId = 0;

  const state = {
    status: '',
    assignee: '',
    q: '',
    sort: 'default',
    page: 1,
    limit: DEFAULT_LIMIT,
  };

  function hydrateFromUrl() {
    const params = new URLSearchParams(window.location.search);
    state.status = params.get('status') || '';
    state.assignee = params.get('assignee') || '';
    state.q = params.get('q') || '';
    state.sort = params.get('sort') || 'default';
    const parsedPage = Number(params.get('page') || '1');
    state.page = Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

    if (searchInput) searchInput.value = state.q;
    if (statusSelect) statusSelect.value = state.status;
    if (assigneeSelect) assigneeSelect.value = state.assignee;
    if (sortSelect) sortSelect.value = state.sort;
  }

  function syncUrlFromState() {
    const params = new URLSearchParams();
    if (state.status) params.set('status', state.status);
    if (state.assignee) params.set('assignee', state.assignee);
    if (state.q) params.set('q', state.q);
    if (state.sort && state.sort !== 'default') params.set('sort', state.sort);
    if (state.page > 1) params.set('page', String(state.page));

    const queryStr = params.toString();
    const targetUrl = queryStr ? `${window.location.pathname}?${queryStr}` : window.location.pathname;
    window.history.replaceState(null, '', targetUrl);
  }

  function hasActiveFilters() {
    return Boolean(state.status || state.assignee || state.q || (state.sort && state.sort !== 'default'));
  }

  function updateClearButtons() {
    const active = Boolean(state.status || state.assignee || state.q);
    if (clearFiltersBtn) {
      clearFiltersBtn.classList.toggle('is-hidden', !active);
    }
  }

  function showOnlyState(which) {
    loadingState.classList.toggle('is-hidden', which !== 'loading');
    errorState.classList.toggle('is-hidden', which !== 'error');
    emptyState.classList.toggle('is-hidden', which !== 'empty');
    tableWrapper.classList.toggle('is-hidden', which !== 'data');
    paginationBar.classList.toggle('is-hidden', which !== 'data');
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

  function levelClass(level) {
    return `level-${String(level || 'unset').toLowerCase()}`;
  }

  function createEl(tag, className, textContent) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (textContent !== undefined) el.textContent = textContent;
    return el;
  }

  function renderRows(items) {
    tableBody.innerHTML = '';

    items.forEach((ticket) => {
      const tr = document.createElement('tr');
      if (ticket.isOverdue) {
        tr.classList.add('is-overdue');
      }

      // Ticket Number
      const tdNum = createEl('td', 'col-ticket-num');
      const numLink = createEl('a', 'ticket-key-link', ticket.ticketNumber);
      numLink.href = `/tickets/${ticket._id}`;
      tdNum.appendChild(numLink);
      tr.appendChild(tdNum);

      // Title & Requester
      const tdTitle = createEl('td', 'col-title');
      const titleLink = createEl('a', 'ticket-title-link', ticket.title);
      titleLink.href = `/tickets/${ticket._id}`;
      const requesterSub = createEl('div', 'ticket-requester', `Requested by ${ticket.requesterName || 'Anonymous'}`);
      tdTitle.appendChild(titleLink);
      tdTitle.appendChild(requesterSub);
      tr.appendChild(tdTitle);

      // Category
      const tdCat = createEl('td', 'col-category');
      tdCat.appendChild(createEl('span', 'category-pill', ticket.category));
      tr.appendChild(tdCat);

      // Status
      const tdStatus = createEl('td', 'col-status');
      tdStatus.appendChild(createEl('span', `status-badge ${statusClass(ticket.status)}`, ticket.status));
      tr.appendChild(tdStatus);

      // Priority & Claimed Urgency (both visible & visually distinct)
      const tdUrgPri = createEl('td', 'col-priority-urgency');
      const stack = createEl('div', 'priority-urgency-stack');

      const priorityPill = createEl(
        'span',
        `priority-pill ${ticket.priority ? levelClass(ticket.priority) : 'priority-unset'}`,
        `Priority: ${ticket.priority || 'Not set'}`
      );
      const urgencyTag = createEl(
        'span',
        `urgency-tag ${levelClass(ticket.claimedUrgency)}`,
        `Urgency: ${ticket.claimedUrgency}`
      );
      stack.appendChild(priorityPill);
      stack.appendChild(urgencyTag);
      tdUrgPri.appendChild(stack);
      tr.appendChild(tdUrgPri);

      // Assignee
      const tdAssignee = createEl('td', 'col-assignee');
      if (ticket.assignee) {
        tdAssignee.appendChild(createEl('span', 'assignee-chip', ticket.assignee));
      } else {
        tdAssignee.appendChild(createEl('span', 'assignee-unassigned', 'Unassigned'));
      }
      tr.appendChild(tdAssignee);

      // Age + Overdue badge
      const tdAge = createEl('td', 'col-age');
      const ageStack = createEl('div', 'age-stack');
      ageStack.appendChild(createEl('span', 'age-label', ticket.ageLabel));
      if (ticket.isOverdue) {
        ageStack.appendChild(
          createEl('span', 'overdue-badge', `+${ticket.daysOverThreshold}d overdue`)
        );
      }
      tdAge.appendChild(ageStack);
      tr.appendChild(tdAge);

      tableBody.appendChild(tr);
    });
  }

  function renderPagination(data) {
    const startIdx = data.total === 0 ? 0 : (data.page - 1) * data.limit + 1;
    const endIdx = Math.min(data.total, data.page * data.limit);

    if (paginationInfo) {
      paginationInfo.textContent = `Showing ${startIdx}–${endIdx} of ${data.total} ticket${data.total === 1 ? '' : 's'}`;
    }
    if (pageIndicator) {
      const safePages = Math.max(1, data.totalPages || 1);
      pageIndicator.textContent = `Page ${data.page} of ${safePages}`;
    }
    if (prevPageBtn) {
      prevPageBtn.disabled = data.page <= 1;
    }
    if (nextPageBtn) {
      nextPageBtn.disabled = data.page >= data.totalPages;
    }
    if (summaryText) {
      summaryText.textContent = `${data.total} matching ticket${data.total === 1 ? '' : 's'} · Open oldest-first, then resolved by most recent.`;
    }
  }

  function renderEmptyState() {
    const filtered = hasActiveFilters();
    if (emptyTitleEl) {
      emptyTitleEl.textContent = filtered ? 'No matching tickets found' : 'No tickets logged yet';
    }
    if (emptyDescEl) {
      emptyDescEl.textContent = filtered
        ? 'No tickets match your current search or filter criteria. Try broadening or clearing your filters.'
        : 'Centralise employee hardware, software, network, and access requests by raising the first ticket.';
    }
    if (emptyRaiseBtn) {
      emptyRaiseBtn.classList.toggle('is-hidden', filtered);
    }
    if (emptyClearBtn) {
      emptyClearBtn.classList.toggle('is-hidden', !filtered);
    }
    showOnlyState('empty');
  }

  async function fetchTickets() {
    const requestId = ++activeRequestId;
    syncUrlFromState();
    updateClearButtons();
    showOnlyState('loading');

    const params = new URLSearchParams();
    if (state.status) params.set('status', state.status);
    if (state.assignee) params.set('assignee', state.assignee);
    if (state.q) params.set('q', state.q);
    if (state.sort) params.set('sort', state.sort);
    params.set('page', String(state.page));
    params.set('limit', String(state.limit));

    try {
      const data = await window.api.get(`/api/tickets?${params.toString()}`, {
        silentErrorToast: true,
      });

      if (requestId !== activeRequestId) return;

      if (!data.items || data.items.length === 0) {
        if (data.total > 0 && state.page > 1) {
          state.page = Math.max(1, data.totalPages || 1);
          fetchTickets();
          return;
        }
        if (summaryText) {
          summaryText.textContent = `0 matching tickets`;
        }
        renderEmptyState();
        return;
      }

      renderRows(data.items);
      renderPagination(data);
      showOnlyState('data');
    } catch (err) {
      if (requestId !== activeRequestId) return;
      if (errorMessageEl) {
        errorMessageEl.textContent = err.message || 'Unable to load tickets right now.';
      }
      showOnlyState('error');
    }
  }

  function clearAllFilters() {
    state.status = '';
    state.assignee = '';
    state.q = '';
    state.sort = 'default';
    state.page = 1;
    if (searchInput) searchInput.value = '';
    if (statusSelect) statusSelect.value = '';
    if (assigneeSelect) assigneeSelect.value = '';
    if (sortSelect) sortSelect.value = 'default';
    fetchTickets();
  }

  if (searchInput) {
    searchInput.addEventListener('input', () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        state.q = searchInput.value.trim();
        state.page = 1;
        fetchTickets();
      }, 300);
    });
  }

  if (statusSelect) {
    statusSelect.addEventListener('change', () => {
      state.status = statusSelect.value;
      state.page = 1;
      fetchTickets();
    });
  }

  if (assigneeSelect) {
    assigneeSelect.addEventListener('change', () => {
      state.assignee = assigneeSelect.value;
      state.page = 1;
      fetchTickets();
    });
  }

  if (sortSelect) {
    sortSelect.addEventListener('change', () => {
      state.sort = sortSelect.value;
      state.page = 1;
      fetchTickets();
    });
  }

  if (clearFiltersBtn) {
    clearFiltersBtn.addEventListener('click', clearAllFilters);
  }
  if (emptyClearBtn) {
    emptyClearBtn.addEventListener('click', clearAllFilters);
  }
  if (retryLoadBtn) {
    retryLoadBtn.addEventListener('click', fetchTickets);
  }

  if (prevPageBtn) {
    prevPageBtn.addEventListener('click', () => {
      if (state.page > 1) {
        state.page -= 1;
        fetchTickets();
      }
    });
  }

  if (nextPageBtn) {
    nextPageBtn.addEventListener('click', () => {
      state.page += 1;
      fetchTickets();
    });
  }

  window.addEventListener('identity:change', fetchTickets);

  hydrateFromUrl();
  fetchTickets();
})();

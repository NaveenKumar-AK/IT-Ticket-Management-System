(function initTicketsListPage() {
  const tableBody = document.getElementById('ticketsTableBody');
  if (!tableBody) return;

  const searchInput = document.getElementById('filterSearch');
  const statusSelect = document.getElementById('filterStatus');
  const assigneeSelect = document.getElementById('filterAssignee');
  const sortSelect = document.getElementById('filterSort');
  const clearFiltersBtn = document.getElementById('clearFiltersBtn');

  const techScopeTabs = document.getElementById('techScopeTabs');
  const scopeMyTicketsBtn = document.getElementById('scopeMyTicketsBtn');
  const scopeAllTicketsBtn = document.getElementById('scopeAllTicketsBtn');
  const assigneeFilterField = document.getElementById('assigneeFilterField');
  const queueTitleEl = document.getElementById('ticketsQueueTitle');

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
    explicitAll: false,
  };

  function getActiveIdentity() {
    if (typeof window.getIdentity === 'function') {
      return window.getIdentity();
    }
    return { role: 'employee', name: 'Jordan Lee', isManager: false };
  }

  function isTechnicianIdentity(identity = getActiveIdentity()) {
    return Boolean(identity && identity.role === 'technician' && identity.name);
  }

  function isManagerIdentity(identity = getActiveIdentity()) {
    return Boolean(isTechnicianIdentity(identity) && identity.isManager);
  }

  function hydrateFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const identity = getActiveIdentity();
    const isTech = isTechnicianIdentity(identity);
    const isMgr = isManagerIdentity(identity);

    state.status = params.get('status') || '';
    state.q = params.get('q') || '';
    state.sort = params.get('sort') || 'default';
    state.explicitAll = isMgr && params.get('scope') === 'all';

    if (isMgr) {
      if (params.has('assignee')) {
        state.assignee = params.get('assignee') || '';
        if (!state.assignee) {
          state.explicitAll = true;
        }
      } else if (!state.explicitAll) {
        // Default manager queue view starts on "My tickets" with toggle to "All tickets"
        state.assignee = identity.name;
      } else {
        state.assignee = '';
      }
    } else if (isTech) {
      state.assignee = '';
    } else {
      state.assignee = '';
    }

    const parsedPage = Number(params.get('page') || '1');
    state.page = Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

    syncFilterInputs();
  }

  function syncFilterInputs() {
    if (searchInput) searchInput.value = state.q;
    if (statusSelect) statusSelect.value = state.status;
    if (assigneeSelect) assigneeSelect.value = state.assignee;
    if (sortSelect) sortSelect.value = state.sort;
    syncScopeTabs();
  }

  function syncScopeTabs() {
    const identity = getActiveIdentity();
    const isTech = isTechnicianIdentity(identity);
    const isMgr = isManagerIdentity(identity);

    if (queueTitleEl) {
      queueTitleEl.textContent = isMgr
        ? state.assignee === identity.name
          ? 'My Assigned Tickets'
          : 'All Support Tickets'
        : isTech
          ? 'My Assigned Tickets'
          : 'My Support Tickets';
    }

    if (assigneeFilterField) {
      assigneeFilterField.classList.toggle('is-hidden', !isMgr);
    }
    if (techScopeTabs) {
      techScopeTabs.classList.toggle('is-hidden', !isMgr);
    }
    if (isMgr && scopeMyTicketsBtn && scopeAllTicketsBtn) {
      const isMyTickets = state.assignee === identity.name;
      const isAllTickets = !state.assignee;
      scopeMyTicketsBtn.classList.toggle('is-active', isMyTickets);
      scopeAllTicketsBtn.classList.toggle('is-active', isAllTickets);
    }
  }

  function syncUrlFromState() {
    const params = new URLSearchParams();
    if (state.status) params.set('status', state.status);
    if (state.assignee && isManagerIdentity()) params.set('assignee', state.assignee);
    if (!state.assignee && state.explicitAll && isManagerIdentity()) {
      params.set('scope', 'all');
    }
    if (state.q) params.set('q', state.q);
    if (state.sort && state.sort !== 'default') params.set('sort', state.sort);
    if (state.page > 1) params.set('page', String(state.page));

    const queryStr = params.toString();
    const targetUrl = queryStr ? `${window.location.pathname}?${queryStr}` : window.location.pathname;
    window.history.replaceState(null, '', targetUrl);
  }

  function hasActiveFilters() {
    const identity = getActiveIdentity();
    const isMgr = isManagerIdentity(identity);
    const hasCustomAssignee = isMgr && Boolean(state.assignee && state.assignee !== identity.name);
    return Boolean(state.status || hasCustomAssignee || state.q || (state.sort && state.sort !== 'default'));
  }

  function updateClearButtons() {
    const active = hasActiveFilters();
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

  function hasTransferEntry(ticket) {
    if (typeof ticket.isTransferred === 'boolean') {
      return ticket.isTransferred;
    }
    return Array.isArray(ticket.history) && ticket.history.some((entry) => entry.type === 'transferred');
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

      // Assignee + Transferred badge
      const tdAssignee = createEl('td', 'col-assignee');
      const assigneeStack = createEl('div', 'assignee-stack');
      if (ticket.assignee) {
        assigneeStack.appendChild(createEl('span', 'assignee-chip', ticket.assignee));
      } else {
        assigneeStack.appendChild(createEl('span', 'assignee-unassigned', 'Unassigned'));
      }
      if (hasTransferEntry(ticket)) {
        const badge = createEl('span', 'transferred-badge', 'Transferred');
        badge.title = 'Ticket has been transferred between technicians';
        assigneeStack.appendChild(badge);
      }
      tdAssignee.appendChild(assigneeStack);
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
      const identity = getActiveIdentity();
      const isMgr = isManagerIdentity(identity);
      const isTech = isTechnicianIdentity(identity);
      let scopeLabel;
      if (isMgr) {
        scopeLabel =
          state.assignee === identity.name
            ? `My tickets (${identity.name})`
            : state.assignee === 'unassigned'
              ? 'Legacy unassigned queue'
              : state.assignee
                ? `Filtered: ${state.assignee}`
                : 'All tickets';
      } else if (isTech) {
        scopeLabel = `My assigned tickets (${identity.name})`;
      } else {
        scopeLabel = `My raised tickets (${identity.name})`;
      }
      summaryText.textContent = `${scopeLabel} · ${data.total} ticket${data.total === 1 ? '' : 's'} · Open oldest-first, then resolved by most recent.`;
    }
  }

  function renderEmptyState() {
    const filtered = hasActiveFilters();
    const identity = getActiveIdentity();
    const isMgr = isManagerIdentity(identity);
    const isTech = isTechnicianIdentity(identity);
    const isMyTicketsEmpty = !filtered && isMgr && state.assignee === identity.name;

    if (emptyTitleEl) {
      if (filtered) {
        emptyTitleEl.textContent = 'No matching tickets found';
      } else if (!isMgr && !isTech) {
        emptyTitleEl.textContent = 'You have not raised any tickets yet';
      } else if (isTech || isMyTicketsEmpty) {
        emptyTitleEl.textContent = 'Your assigned queue is clear';
      } else {
        emptyTitleEl.textContent = 'No tickets logged yet';
      }
    }
    if (emptyDescEl) {
      if (filtered) {
        emptyDescEl.textContent =
          'No tickets match your current search or filter criteria. Try broadening or clearing your filters.';
      } else if (!isMgr && !isTech) {
        emptyDescEl.textContent =
          'Raise an IT support request to track its status, priority, and updates here.';
      } else if (isTech && !isMgr) {
        emptyDescEl.textContent = `No tickets are currently assigned to or raised by ${identity.name}.`;
      } else if (isMyTicketsEmpty) {
        emptyDescEl.textContent = `No tickets are currently assigned to ${identity.name}. You can switch to "All tickets" or raise a new ticket.`;
      } else {
        emptyDescEl.textContent =
          'Centralise employee hardware, software, network, and access requests by raising the first ticket.';
      }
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
    syncScopeTabs();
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
          summaryText.textContent = '0 matching tickets';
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
    const identity = getActiveIdentity();
    state.status = '';
    state.q = '';
    state.sort = 'default';
    state.page = 1;
    state.explicitAll = false;
    state.assignee = isManagerIdentity(identity) ? identity.name : '';
    syncFilterInputs();
    fetchTickets();
  }

  if (scopeMyTicketsBtn) {
    scopeMyTicketsBtn.addEventListener('click', () => {
      const identity = getActiveIdentity();
      if (!isManagerIdentity(identity)) return;
      state.assignee = identity.name;
      state.explicitAll = false;
      state.page = 1;
      syncFilterInputs();
      fetchTickets();
    });
  }

  if (scopeAllTicketsBtn) {
    scopeAllTicketsBtn.addEventListener('click', () => {
      if (!isManagerIdentity()) return;
      state.assignee = '';
      state.explicitAll = true;
      state.page = 1;
      syncFilterInputs();
      fetchTickets();
    });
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
      state.explicitAll = !state.assignee && isTechnicianIdentity();
      state.page = 1;
      syncScopeTabs();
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

  window.addEventListener('identity:change', (event) => {
    const nextIdentity = (event && event.detail) || getActiveIdentity();
    if (isManagerIdentity(nextIdentity)) {
      state.assignee = nextIdentity.name;
      state.explicitAll = false;
    } else {
      state.assignee = '';
      state.explicitAll = false;
    }
    state.page = 1;
    syncFilterInputs();
    fetchTickets();
  });

  hydrateFromUrl();
  fetchTickets();
})();

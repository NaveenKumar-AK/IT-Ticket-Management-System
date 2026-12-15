(function initTicketDetailPage() {
  const root = document.getElementById('ticketDetailRoot');
  if (!root) return;

  const ticketId = root.dataset.ticketId;
  let allTechnicians = [];
  try {
    allTechnicians = JSON.parse(root.dataset.technicians || '[]');
  } catch {
    allTechnicians = [];
  }
  const NOTE_MIN = Number(root.dataset.noteMin || 10);
  const NOTE_MAX = Number(root.dataset.noteMax || 500);

  const loadingState = document.getElementById('detailLoadingState');
  const errorState = document.getElementById('detailErrorState');
  const errorMessageEl = document.getElementById('detailErrorMessage');
  const retryBtn = document.getElementById('detailRetryBtn');
  const detailContent = document.getElementById('detailContent');

  const ticketNumberEl = document.getElementById('detailTicketNumber');
  const statusBadgeEl = document.getElementById('detailStatusBadge');
  const transferredBadgeEl = document.getElementById('detailTransferredBadge');
  const overdueBadgeEl = document.getElementById('detailOverdueBadge');
  const titleEl = document.getElementById('detailTitle');
  const subtitleEl = document.getElementById('detailSubtitle');
  const descriptionEl = document.getElementById('detailDescription');
  const resolutionBoxEl = document.getElementById('detailResolutionBox');
  const resolutionNoteEl = document.getElementById('detailResolutionNote');
  const commentCountEl = document.getElementById('detailCommentCount');
  const commentsListEl = document.getElementById('detailCommentsList');
  const auditTimelineEl = document.getElementById('auditTimelineList');

  const assigneeEl = document.getElementById('detailAssignee');
  const categoryEl = document.getElementById('detailCategory');
  const priorityEl = document.getElementById('detailPriority');
  const urgencyEl = document.getElementById('detailUrgency');
  const requesterEl = document.getElementById('detailRequester');
  const reopenCountEl = document.getElementById('detailReopenCount');
  const createdAtEl = document.getElementById('detailCreatedAt');

  const openTransferBtn = document.getElementById('openTransferModalBtn');
  const transferModal = document.getElementById('transferModal');
  const closeTransferBtn = document.getElementById('closeTransferModalBtn');
  const cancelTransferBtn = document.getElementById('cancelTransferBtn');
  const transferForm = document.getElementById('transferTicketForm');
  const transferCurrentAssigneeEl = document.getElementById('transferCurrentAssignee');
  const transferToSelect = document.getElementById('transferToSelect');
  const transferToErrorEl = document.getElementById('transferToError');
  const transferNoteInput = document.getElementById('transferNoteInput');
  const transferNoteCounterEl = document.getElementById('transferNoteCounter');
  const transferNoteErrorEl = document.getElementById('transferNoteError');
  const transferModalErrorEl = document.getElementById('transferModalError');
  const submitTransferBtn = document.getElementById('submitTransferBtn');
  const transferSpinner = document.getElementById('transferSpinner');
  const transferSubmitLabel = document.getElementById('transferSubmitLabel');

  let currentTicket = null;

  function getActiveIdentity() {
    if (typeof window.getIdentity === 'function') {
      return window.getIdentity();
    }
    return { role: 'employee', name: 'Jordan Lee', isManager: false };
  }

  function showOnlyState(which) {
    loadingState.classList.toggle('is-hidden', which !== 'loading');
    errorState.classList.toggle('is-hidden', which !== 'error');
    detailContent.classList.toggle('is-hidden', which !== 'data');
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

  function formatRelativeTime(isoDate) {
    if (!isoDate) return '';
    const date = new Date(isoDate);
    if (Number.isNaN(date.getTime())) return '';

    const diffMs = Math.max(0, Date.now() - date.getTime());
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} ${mins === 1 ? 'minute' : 'minutes'} ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
    const days = Math.floor(hours / 24);
    return `${days} ${days === 1 ? 'day' : 'days'} ago`;
  }

  function formatAbsoluteDate(isoDate) {
    if (!isoDate) return '-';
    const date = new Date(isoDate);
    if (Number.isNaN(date.getTime())) return '-';
    return date.toLocaleString();
  }

  function canTransfer(ticket, identity) {
    if (!ticket || !identity) return false;
    if (identity.role !== 'technician') return false;
    if (ticket.status === 'Resolved') return false;
    return ticket.assignee === identity.name || Boolean(identity.isManager);
  }

  function updateTransferButtonVisibility() {
    if (!openTransferBtn || !currentTicket) return;
    const allowed = canTransfer(currentTicket, getActiveIdentity());
    openTransferBtn.classList.toggle('is-hidden', !allowed);
  }

  function renderComments(comments = []) {
    commentsListEl.textContent = '';
    commentCountEl.textContent = String(comments.length);

    if (comments.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'muted-empty-text';
      empty.textContent = 'No comments yet.';
      commentsListEl.appendChild(empty);
      return;
    }

    comments.forEach((comment) => {
      const card = document.createElement('article');
      card.className = 'comment-item';

      const meta = document.createElement('div');
      meta.className = 'comment-meta';

      const author = document.createElement('strong');
      author.textContent = comment.author;

      const roleTag = document.createElement('span');
      roleTag.className = 'category-pill';
      roleTag.textContent = comment.role === 'technician' ? 'Technician' : 'Employee';

      const time = document.createElement('span');
      time.className = 'timeline-time';
      time.textContent = formatRelativeTime(comment.createdAt);
      time.title = formatAbsoluteDate(comment.createdAt);

      meta.appendChild(author);
      meta.appendChild(roleTag);
      meta.appendChild(time);

      const body = document.createElement('p');
      body.className = 'comment-body';
      body.textContent = comment.text;

      card.appendChild(meta);
      card.appendChild(body);
      commentsListEl.appendChild(card);
    });
  }

  function formatHistoryHeadline(entry) {
    switch (entry.type) {
      case 'created':
        return `Ticket raised by ${entry.by}`;
      case 'auto_assigned':
        return `Auto-assigned to ${entry.to} (${entry.method === 'round_robin' ? 'round-robin' : 'system'})`;
      case 'transferred':
        return `Transferred from ${entry.from || 'Unassigned'} to ${entry.to} by ${entry.by}`;
      case 'status_changed':
        return `Status changed from ${entry.from || 'New'} to ${entry.to} by ${entry.by}`;
      case 'priority_changed':
        return `Priority set to ${entry.to} by ${entry.by}`;
      case 'commented':
        return `Comment added by ${entry.by}`;
      default:
        return `${entry.type} by ${entry.by}`;
    }
  }

  function renderAuditTimeline(history = []) {
    auditTimelineEl.textContent = '';

    if (history.length === 0) {
      const emptyLi = document.createElement('li');
      emptyLi.className = 'muted-empty-text';
      emptyLi.textContent = 'No audit events recorded.';
      auditTimelineEl.appendChild(emptyLi);
      return;
    }

    history.forEach((entry) => {
      const li = document.createElement('li');
      li.className = `timeline-item timeline-type-${entry.type}`;

      const dot = document.createElement('span');
      dot.className = 'timeline-dot';
      dot.setAttribute('aria-hidden', 'true');

      const body = document.createElement('div');
      body.className = 'timeline-content';

      const headlineRow = document.createElement('div');
      headlineRow.className = 'timeline-headline-row';

      const headline = document.createElement('span');
      headline.className = 'timeline-headline';
      headline.textContent = formatHistoryHeadline(entry);

      const time = document.createElement('span');
      time.className = 'timeline-time';
      time.textContent = formatRelativeTime(entry.at);
      time.title = formatAbsoluteDate(entry.at);

      headlineRow.appendChild(headline);
      headlineRow.appendChild(time);
      body.appendChild(headlineRow);

      if (entry.reason) {
        const reasonEl = document.createElement('p');
        reasonEl.className = 'timeline-reason';
        reasonEl.textContent = `Note: ${entry.reason}`;
        body.appendChild(reasonEl);
      }

      li.appendChild(dot);
      li.appendChild(body);
      auditTimelineEl.appendChild(li);
    });
  }

  function renderTicket(ticket) {
    currentTicket = ticket;

    ticketNumberEl.textContent = ticket.ticketNumber;
    statusBadgeEl.textContent = ticket.status;
    statusBadgeEl.className = `status-badge ${statusClass(ticket.status)}`;

    const isTransferred =
      typeof ticket.isTransferred === 'boolean'
        ? ticket.isTransferred
        : Array.isArray(ticket.history) && ticket.history.some((h) => h.type === 'transferred');
    transferredBadgeEl.classList.toggle('is-hidden', !isTransferred);

    if (ticket.isOverdue) {
      overdueBadgeEl.textContent = `+${ticket.daysOverThreshold}d overdue`;
      overdueBadgeEl.classList.remove('is-hidden');
    } else {
      overdueBadgeEl.classList.add('is-hidden');
    }

    titleEl.textContent = ticket.title;
    subtitleEl.textContent = `Requested by ${ticket.requesterName || 'Anonymous'} · ${ticket.ageLabel || ''}`;
    descriptionEl.textContent = ticket.description && ticket.description.trim()
      ? ticket.description
      : 'No additional description provided.';

    if (ticket.resolutionNote && ticket.resolutionNote.trim()) {
      resolutionNoteEl.textContent = ticket.resolutionNote;
      resolutionBoxEl.classList.remove('is-hidden');
    } else {
      resolutionNoteEl.textContent = '';
      resolutionBoxEl.classList.add('is-hidden');
    }

    assigneeEl.textContent = '';
    if (ticket.assignee) {
      const chip = document.createElement('span');
      chip.className = 'assignee-chip';
      chip.textContent = ticket.assignee;
      assigneeEl.appendChild(chip);
    } else {
      const unassigned = document.createElement('span');
      unassigned.className = 'assignee-unassigned';
      unassigned.textContent = 'Unassigned';
      assigneeEl.appendChild(unassigned);
    }

    categoryEl.textContent = ticket.category;
    priorityEl.textContent = ticket.priority || 'Not set';
    urgencyEl.textContent = ticket.claimedUrgency;
    requesterEl.textContent = ticket.requesterName || 'Anonymous';
    reopenCountEl.textContent = String(ticket.reopenCount || 0);
    createdAtEl.textContent = formatAbsoluteDate(ticket.createdAt);

    renderComments(ticket.comments || []);
    renderAuditTimeline(ticket.history || []);
    updateTransferButtonVisibility();
  }

  function updateNoteCounter() {
    if (!transferNoteInput || !transferNoteCounterEl) return;
    const len = transferNoteInput.value.trim().length;
    transferNoteCounterEl.textContent = `${transferNoteInput.value.length} / ${NOTE_MAX} (min ${NOTE_MIN})`;
    transferNoteCounterEl.classList.toggle('is-near-limit', len > 0 && len < NOTE_MIN);
  }

  function clearModalErrors() {
    if (transferToErrorEl) transferToErrorEl.textContent = '';
    if (transferNoteErrorEl) transferNoteErrorEl.textContent = '';
    if (transferToSelect) transferToSelect.classList.remove('is-invalid');
    if (transferNoteInput) transferNoteInput.classList.remove('is-invalid');
    if (transferModalErrorEl) {
      transferModalErrorEl.textContent = '';
      transferModalErrorEl.classList.add('is-hidden');
    }
  }

  function openTransferModal() {
    if (!currentTicket || !transferModal) return;
    clearModalErrors();

    transferCurrentAssigneeEl.textContent = currentTicket.assignee || 'Unassigned';

    // Populate dropdown with ONLY the other technicians
    transferToSelect.textContent = '';
    const defaultOpt = document.createElement('option');
    defaultOpt.value = '';
    defaultOpt.textContent = 'Select target technician...';
    transferToSelect.appendChild(defaultOpt);

    allTechnicians
      .filter((name) => name !== currentTicket.assignee)
      .forEach((name) => {
        const opt = document.createElement('option');
        opt.value = name;
        opt.textContent = name;
        transferToSelect.appendChild(opt);
      });

    transferNoteInput.value = '';
    updateNoteCounter();

    transferModal.classList.remove('is-hidden');
    transferToSelect.focus();
  }

  function closeTransferModal() {
    if (!transferModal) return;
    transferModal.classList.add('is-hidden');
    if (openTransferBtn && !openTransferBtn.classList.contains('is-hidden')) {
      openTransferBtn.focus();
    }
  }

  function setSubmittingTransfer(isSubmitting) {
    if (submitTransferBtn) submitTransferBtn.disabled = isSubmitting;
    if (transferSpinner) transferSpinner.classList.toggle('is-hidden', !isSubmitting);
    if (transferSubmitLabel) {
      transferSubmitLabel.textContent = isSubmitting ? 'Transferring...' : 'Confirm Transfer';
    }
  }

  async function fetchTicket() {
    showOnlyState('loading');
    try {
      const data = await window.api.get(`/api/tickets/${encodeURIComponent(ticketId)}`, {
        silentErrorToast: true,
      });
      renderTicket(data.ticket);
      showOnlyState('data');
    } catch (err) {
      if (errorMessageEl) {
        errorMessageEl.textContent = err.message || 'Unable to load ticket details.';
      }
      showOnlyState('error');
    }
  }

  if (openTransferBtn) {
    openTransferBtn.addEventListener('click', openTransferModal);
  }
  if (closeTransferBtn) {
    closeTransferBtn.addEventListener('click', closeTransferModal);
  }
  if (cancelTransferBtn) {
    cancelTransferBtn.addEventListener('click', closeTransferModal);
  }

  if (transferModal) {
    transferModal.addEventListener('click', (event) => {
      if (event.target === transferModal) {
        closeTransferModal();
      }
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && transferModal && !transferModal.classList.contains('is-hidden')) {
      closeTransferModal();
    }
  });

  if (transferNoteInput) {
    transferNoteInput.addEventListener('input', () => {
      updateNoteCounter();
      if (transferNoteErrorEl) transferNoteErrorEl.textContent = '';
      transferNoteInput.classList.remove('is-invalid');
    });
  }

  if (transferToSelect) {
    transferToSelect.addEventListener('change', () => {
      if (transferToErrorEl) transferToErrorEl.textContent = '';
      transferToSelect.classList.remove('is-invalid');
    });
  }

  if (transferForm) {
    transferForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearModalErrors();

      const toTechnician = transferToSelect ? transferToSelect.value.trim() : '';
      const note = transferNoteInput ? transferNoteInput.value.trim() : '';

      let hasClientError = false;
      if (!toTechnician) {
        transferToErrorEl.textContent = 'Please select another technician';
        transferToSelect.classList.add('is-invalid');
        hasClientError = true;
      }
      if (note.length < NOTE_MIN) {
        transferNoteErrorEl.textContent = `Transfer note must be at least ${NOTE_MIN} characters`;
        transferNoteInput.classList.add('is-invalid');
        hasClientError = true;
      } else if (note.length > NOTE_MAX) {
        transferNoteErrorEl.textContent = `Transfer note cannot exceed ${NOTE_MAX} characters`;
        transferNoteInput.classList.add('is-invalid');
        hasClientError = true;
      }
      if (hasClientError) return;

      setSubmittingTransfer(true);
      try {
        const data = await window.api.patch(
          `/api/tickets/${encodeURIComponent(ticketId)}/transfer`,
          { toTechnician, note }
        );
        renderTicket(data.ticket);
        closeTransferModal();
        if (typeof window.showToast === 'function') {
          window.showToast(
            `${data.ticket.ticketNumber} transferred to ${data.ticket.assignee}`,
            'success'
          );
        }
      } catch (err) {
        if (Array.isArray(err.details) && err.details.length > 0) {
          err.details.forEach((detail) => {
            if (detail.field === 'toTechnician') {
              transferToErrorEl.textContent = detail.message;
              transferToSelect.classList.add('is-invalid');
            } else if (detail.field === 'note') {
              transferNoteErrorEl.textContent = detail.message;
              transferNoteInput.classList.add('is-invalid');
            }
          });
        } else if (transferModalErrorEl) {
          transferModalErrorEl.textContent = err.message || 'Unable to transfer ticket.';
          transferModalErrorEl.classList.remove('is-hidden');
        }

        // On 409 concurrent-edit conflict with latest ticket snapshot, refresh page state
        if (err.status === 409 && err.details && err.details.ticket) {
          renderTicket(err.details.ticket);
        }
      } finally {
        setSubmittingTransfer(false);
      }
    });
  }

  if (retryBtn) {
    retryBtn.addEventListener('click', fetchTicket);
  }

  window.addEventListener('identity:change', () => {
    updateTransferButtonVisibility();
    if (transferModal && !transferModal.classList.contains('is-hidden') && !canTransfer(currentTicket, getActiveIdentity())) {
      closeTransferModal();
    }
  });

  fetchTicket();
})();

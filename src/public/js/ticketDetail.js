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
  const NOTES_MIN = Number(root.dataset.notesMin || 10);
  const NOTES_MAX = Number(root.dataset.notesMax || 1000);
  const COMMENT_MAX = Number(root.dataset.commentMax || 1000);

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
  const statusActionBar = document.getElementById('statusActionBar');
  const descriptionEl = document.getElementById('detailDescription');
  const resolutionBoxEl = document.getElementById('detailResolutionBox');
  const resolutionNoteEl = document.getElementById('detailResolutionNote');

  const bannerClaimedUrgency = document.getElementById('bannerClaimedUrgency');
  const bannerTechPriority = document.getElementById('bannerTechPriority');
  const mismatchHintEl = document.getElementById('urgencyPriorityMismatchHint');

  const commentCountEl = document.getElementById('detailCommentCount');
  const commentsListEl = document.getElementById('detailCommentsList');
  const addCommentForm = document.getElementById('addCommentForm');
  const commentTextInput = document.getElementById('commentTextInput');
  const commentCounterEl = document.getElementById('commentCounter');
  const commentErrorEl = document.getElementById('commentError');
  const submitCommentBtn = document.getElementById('submitCommentBtn');
  const commentSpinner = document.getElementById('commentSpinner');
  const commentSubmitLabel = document.getElementById('commentSubmitLabel');

  const auditTimelineEl = document.getElementById('auditTimelineList');

  const assigneeEl = document.getElementById('detailAssignee');
  const categoryEl = document.getElementById('detailCategory');
  const priorityEl = document.getElementById('detailPriority');
  const urgencyEl = document.getElementById('detailUrgency');
  const requesterEl = document.getElementById('detailRequester');
  const reopenCountEl = document.getElementById('detailReopenCount');
  const createdAtEl = document.getElementById('detailCreatedAt');

  const priorityControlWrapper = document.getElementById('priorityControlWrapper');
  const priorityForm = document.getElementById('priorityForm');
  const prioritySelect = document.getElementById('prioritySelect');
  const savePriorityBtn = document.getElementById('savePriorityBtn');
  const prioritySpinner = document.getElementById('prioritySpinner');
  const priorityErrorEl = document.getElementById('priorityError');

  // Transfer modal elements
  const openTransferBtn = document.getElementById('openTransferModalBtn');
  const transferModal = document.getElementById('transferModal');
  const closeTransferBtn = document.getElementById('closeTransferModalBtn');
  const cancelTransferBtn = document.getElementById('cancelTransferBtn');
  const transferForm = document.getElementById('transferTicketForm');
  const transferCurrentAssigneeEl = document.getElementById('transferCurrentAssignee');
  const transferAvailabilityListEl = document.getElementById('transferAvailabilityList');
  const transferWorkloadLimitLabelEl = document.getElementById('transferWorkloadLimitLabel');
  const transferNoCapacityNoticeEl = document.getElementById('transferNoCapacityNotice');
  const transferToSelect = document.getElementById('transferToSelect');
  const transferToErrorEl = document.getElementById('transferToError');
  const transferNoteInput = document.getElementById('transferNoteInput');
  const transferNoteCounterEl = document.getElementById('transferNoteCounter');
  const transferNoteErrorEl = document.getElementById('transferNoteError');
  const transferModalErrorEl = document.getElementById('transferModalError');
  const submitTransferBtn = document.getElementById('submitTransferBtn');
  const transferSpinner = document.getElementById('transferSpinner');
  const transferSubmitLabel = document.getElementById('transferSubmitLabel');

  // Resolve modal elements
  const resolveModal = document.getElementById('resolveModal');
  const closeResolveBtn = document.getElementById('closeResolveModalBtn');
  const cancelResolveBtn = document.getElementById('cancelResolveBtn');
  const resolveForm = document.getElementById('resolveTicketForm');
  const resolveNoteInput = document.getElementById('resolveNoteInput');
  const resolveNoteCounterEl = document.getElementById('resolveNoteCounter');
  const resolveNoteErrorEl = document.getElementById('resolveNoteError');
  const resolveModalErrorEl = document.getElementById('resolveModalError');
  const submitResolveBtn = document.getElementById('submitResolveBtn');
  const resolveSpinner = document.getElementById('resolveSpinner');
  const resolveSubmitLabel = document.getElementById('resolveSubmitLabel');

  // Reopen modal elements
  const reopenModal = document.getElementById('reopenModal');
  const closeReopenBtn = document.getElementById('closeReopenModalBtn');
  const cancelReopenBtn = document.getElementById('cancelReopenBtn');
  const reopenForm = document.getElementById('reopenTicketForm');
  const reopenReasonInput = document.getElementById('reopenReasonInput');
  const reopenReasonCounterEl = document.getElementById('reopenReasonCounter');
  const reopenReasonErrorEl = document.getElementById('reopenReasonError');
  const reopenModalErrorEl = document.getElementById('reopenModalError');
  const submitReopenBtn = document.getElementById('submitReopenBtn');
  const reopenSpinner = document.getElementById('reopenSpinner');
  const reopenSubmitLabel = document.getElementById('reopenSubmitLabel');

  let currentTicket = null;
  let currentWorkload = [];
  let statusRequestInFlight = false;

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

  function levelClass(level) {
    return `level-${String(level || 'unset').toLowerCase()}`;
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

  function isAssigneeOrManager(ticket, identity) {
    if (!ticket || !identity || identity.role !== 'technician') return false;
    return ticket.assignee === identity.name || Boolean(identity.isManager);
  }

  function canTransfer(ticket, identity) {
    if (!ticket || ticket.status === 'Resolved') return false;
    return isAssigneeOrManager(ticket, identity);
  }

  function canEditPriority(ticket, identity) {
    if (!ticket || ticket.status === 'Resolved') return false;
    return isAssigneeOrManager(ticket, identity);
  }

  function updateRoleControlledControls() {
    const identity = getActiveIdentity();
    if (openTransferBtn && currentTicket) {
      openTransferBtn.classList.toggle('is-hidden', !canTransfer(currentTicket, identity));
    }
    if (priorityControlWrapper && currentTicket) {
      const allowed = canEditPriority(currentTicket, identity);
      priorityControlWrapper.classList.toggle('is-hidden', !allowed);
      if (prioritySelect) {
        prioritySelect.value = currentTicket.priority || '';
      }
      if (priorityErrorEl) {
        priorityErrorEl.textContent = '';
      }
    }
  }

  function renderStatusActionButtons() {
    if (!statusActionBar || !currentTicket) return;
    statusActionBar.textContent = '';

    const identity = getActiveIdentity();
    const canTechManage = isAssigneeOrManager(currentTicket, identity);
    const hasAssignee = Boolean(currentTicket.assignee);

    if (currentTicket.status === 'New' && canTechManage && hasAssignee) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-primary btn-sm';
      btn.textContent = 'Start Progress';
      btn.disabled = statusRequestInFlight;
      btn.addEventListener('click', async () => {
        const confirmed =
          typeof window.showConfirmDialog === 'function'
            ? await window.showConfirmDialog({
                title: 'Start Ticket Progress',
                message: `Move ${currentTicket.ticketNumber} from New to In Progress?`,
                confirmLabel: 'Start Progress',
              })
            : true;
        if (confirmed) submitStatusChange('In Progress');
      });
      statusActionBar.appendChild(btn);
      return;
    }

    if (currentTicket.status === 'In Progress' && canTechManage) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-success btn-sm';
      btn.textContent = 'Mark Resolved';
      btn.addEventListener('click', openResolveModal);
      statusActionBar.appendChild(btn);
      return;
    }

    if (currentTicket.status === 'Resolved' && identity && identity.name) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-warning btn-sm';
      btn.textContent = 'Reopen Ticket';
      btn.addEventListener('click', openReopenModal);
      statusActionBar.appendChild(btn);
      return;
    }

    if (currentTicket.status === 'Reopened' && canTechManage && hasAssignee) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-primary btn-sm';
      btn.textContent = 'Resume Progress';
      btn.disabled = statusRequestInFlight;
      btn.addEventListener('click', async () => {
        const confirmed =
          typeof window.showConfirmDialog === 'function'
            ? await window.showConfirmDialog({
                title: 'Resume Ticket Progress',
                message: `Move ${currentTicket.ticketNumber} from Reopened back to In Progress?`,
                confirmLabel: 'Resume Progress',
              })
            : true;
        if (confirmed) submitStatusChange('In Progress');
      });
      statusActionBar.appendChild(btn);
    }
  }

  function renderComments(comments = []) {
    commentsListEl.textContent = '';
    commentCountEl.textContent = String(comments.length);

    if (comments.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'muted-empty-text';
      empty.textContent = 'No comments yet';
      commentsListEl.appendChild(empty);
      return;
    }

    comments.forEach((comment) => {
      const card = document.createElement('article');
      card.className = comment._optimistic ? 'comment-item is-optimistic' : 'comment-item';

      const meta = document.createElement('div');
      meta.className = 'comment-meta';

      const author = document.createElement('strong');
      author.textContent = comment.author;

      const roleTag = document.createElement('span');
      roleTag.className = 'category-pill';
      roleTag.textContent = comment.role === 'technician' ? 'Technician' : 'Employee';

      const time = document.createElement('span');
      time.className = 'timeline-time';
      time.textContent = comment._optimistic
        ? 'Posting...'
        : formatRelativeTime(comment.createdAt);
      if (!comment._optimistic) {
        time.title = formatAbsoluteDate(comment.createdAt);
      }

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
        return `Priority changed from ${entry.from || 'Not set'} to ${entry.to} by ${entry.by}`;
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

  function renderUrgencyPriorityBanner(ticket) {
    if (bannerClaimedUrgency) {
      bannerClaimedUrgency.textContent = ticket.claimedUrgency;
      bannerClaimedUrgency.className = `urgency-tag ${levelClass(ticket.claimedUrgency)}`;
    }

    if (bannerTechPriority) {
      bannerTechPriority.textContent = ticket.priority || 'Not set';
      bannerTechPriority.className = ticket.priority
        ? `priority-pill ${levelClass(ticket.priority)}`
        : 'priority-pill priority-unset';
    }

    if (mismatchHintEl) {
      const hasMismatch = Boolean(ticket.priority && ticket.priority !== ticket.claimedUrgency);
      mismatchHintEl.classList.toggle('is-hidden', !hasMismatch);
      if (hasMismatch) {
        mismatchHintEl.textContent = `Priority (${ticket.priority}) differs from requester-claimed urgency (${ticket.claimedUrgency}).`;
      }
    }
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
    descriptionEl.textContent =
      ticket.description && ticket.description.trim()
        ? ticket.description
        : 'No additional description provided.';

    if (ticket.resolutionNote && ticket.resolutionNote.trim()) {
      resolutionNoteEl.textContent = ticket.resolutionNote;
      resolutionBoxEl.classList.remove('is-hidden');
    } else {
      resolutionNoteEl.textContent = '';
      resolutionBoxEl.classList.add('is-hidden');
    }

    renderUrgencyPriorityBanner(ticket);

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
    updateRoleControlledControls();
    renderStatusActionButtons();
  }

  async function submitStatusChange(targetStatus, extraPayload = {}) {
    statusRequestInFlight = true;
    renderStatusActionButtons();

    try {
      const data = await window.api.patch(
        `/api/tickets/${encodeURIComponent(ticketId)}/status`,
        { status: targetStatus, ...extraPayload }
      );
      renderTicket(data.ticket);
      if (typeof window.showToast === 'function') {
        window.showToast(
          `${data.ticket.ticketNumber} moved to ${data.ticket.status}`,
          'success'
        );
      }
      return { ok: true, ticket: data.ticket };
    } catch (err) {
      if (err.status === 409 && err.details && err.details.ticket) {
        renderTicket(err.details.ticket);
      }
      return { ok: false, error: err };
    } finally {
      statusRequestInFlight = false;
      renderStatusActionButtons();
    }
  }

  // --- Priority form ---
  function setSubmittingPriority(isSubmitting) {
    if (savePriorityBtn) savePriorityBtn.disabled = isSubmitting;
    if (prioritySpinner) prioritySpinner.classList.toggle('is-hidden', !isSubmitting);
  }

  if (prioritySelect) {
    prioritySelect.addEventListener('change', () => {
      if (priorityErrorEl) priorityErrorEl.textContent = '';
      prioritySelect.classList.remove('is-invalid');
    });
  }

  if (priorityForm) {
    priorityForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (priorityErrorEl) priorityErrorEl.textContent = '';
      if (prioritySelect) prioritySelect.classList.remove('is-invalid');

      const priority = prioritySelect ? prioritySelect.value.trim() : '';
      if (!priority) {
        if (priorityErrorEl) priorityErrorEl.textContent = 'Select a priority level';
        if (prioritySelect) prioritySelect.classList.add('is-invalid');
        return;
      }

      setSubmittingPriority(true);
      try {
        const data = await window.api.patch(
          `/api/tickets/${encodeURIComponent(ticketId)}/priority`,
          { priority }
        );
        renderTicket(data.ticket);
        if (typeof window.showToast === 'function') {
          window.showToast(`Priority updated to ${data.ticket.priority}`, 'success');
        }
      } catch (err) {
        if (priorityErrorEl) {
          priorityErrorEl.textContent = err.message || 'Unable to update priority.';
        }
        if (err.status === 409 && err.details && err.details.ticket) {
          renderTicket(err.details.ticket);
        }
      } finally {
        setSubmittingPriority(false);
      }
    });
  }

  // --- Comments form (optimistic append with rollback) ---
  function updateCommentCounter() {
    if (!commentTextInput || !commentCounterEl) return;
    const len = commentTextInput.value.length;
    commentCounterEl.textContent = `${len} / ${COMMENT_MAX}`;
    commentCounterEl.classList.toggle('is-near-limit', len >= Math.floor(COMMENT_MAX * 0.85));
  }

  function setSubmittingComment(isSubmitting) {
    if (submitCommentBtn) submitCommentBtn.disabled = isSubmitting;
    if (commentSpinner) commentSpinner.classList.toggle('is-hidden', !isSubmitting);
    if (commentSubmitLabel) {
      commentSubmitLabel.textContent = isSubmitting ? 'Posting...' : 'Post Comment';
    }
  }

  if (commentTextInput) {
    commentTextInput.addEventListener('input', () => {
      updateCommentCounter();
      if (commentErrorEl) commentErrorEl.textContent = '';
      commentTextInput.classList.remove('is-invalid');
    });
  }

  if (addCommentForm) {
    addCommentForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (commentErrorEl) commentErrorEl.textContent = '';
      if (commentTextInput) commentTextInput.classList.remove('is-invalid');

      const rawText = commentTextInput ? commentTextInput.value : '';
      const trimmedText = rawText.trim();
      if (!trimmedText) {
        if (commentErrorEl) commentErrorEl.textContent = 'Comment text cannot be empty';
        if (commentTextInput) commentTextInput.classList.add('is-invalid');
        return;
      }
      if (trimmedText.length > COMMENT_MAX) {
        if (commentErrorEl) commentErrorEl.textContent = `Comment cannot exceed ${COMMENT_MAX} characters`;
        if (commentTextInput) commentTextInput.classList.add('is-invalid');
        return;
      }

      const identity = getActiveIdentity();
      const previousComments = currentTicket && Array.isArray(currentTicket.comments)
        ? [...currentTicket.comments]
        : [];

      const optimisticEntry = {
        author: identity.name,
        role: identity.role,
        text: trimmedText,
        createdAt: new Date().toISOString(),
        _optimistic: true,
      };

      // Optimistic append
      renderComments([...previousComments, optimisticEntry]);
      if (commentTextInput) commentTextInput.value = '';
      updateCommentCounter();
      setSubmittingComment(true);

      try {
        const data = await window.api.post(
          `/api/tickets/${encodeURIComponent(ticketId)}/comments`,
          { text: trimmedText }
        );
        if (data.ticket) {
          renderTicket(data.ticket);
        } else if (data.comment) {
          currentTicket.comments = [...previousComments, data.comment];
          renderComments(currentTicket.comments);
        }
        if (typeof window.showToast === 'function') {
          window.showToast('Comment posted', 'success');
        }
      } catch (err) {
        // Rollback optimistic comment and restore user draft
        renderComments(previousComments);
        if (commentTextInput) {
          commentTextInput.value = rawText;
          commentTextInput.classList.add('is-invalid');
          updateCommentCounter();
        }
        if (commentErrorEl) {
          commentErrorEl.textContent = err.message || 'Failed to post comment.';
        }
      } finally {
        setSubmittingComment(false);
      }
    });
  }

  // --- Transfer modal helpers ---
  function updateTransferCounter() {
    if (!transferNoteInput || !transferNoteCounterEl) return;
    const trimmedLen = transferNoteInput.value.trim().length;
    transferNoteCounterEl.textContent = `${transferNoteInput.value.length} / ${NOTE_MAX} (min ${NOTE_MIN})`;
    transferNoteCounterEl.classList.toggle('is-near-limit', trimmedLen > 0 && trimmedLen < NOTE_MIN);
  }

  function clearTransferErrors() {
    if (transferToErrorEl) transferToErrorEl.textContent = '';
    if (transferNoteErrorEl) transferNoteErrorEl.textContent = '';
    if (transferToSelect) transferToSelect.classList.remove('is-invalid');
    if (transferNoteInput) transferNoteInput.classList.remove('is-invalid');
    if (transferModalErrorEl) {
      transferModalErrorEl.textContent = '';
      transferModalErrorEl.classList.add('is-hidden');
    }
  }

  function getNormalizedWorkload() {
    if (Array.isArray(currentWorkload) && currentWorkload.length > 0) {
      return currentWorkload;
    }
    return allTechnicians.map((name) => ({
      name,
      roleTitle: 'Technician',
      isManager: false,
      openCount: 0,
      maxOpenTickets: 3,
      available: true,
    }));
  }

  function renderTransferAvailability(selectedTech = '') {
    if (!currentTicket || !transferToSelect) return;

    const workload = getNormalizedWorkload();
    const limit = workload[0] && workload[0].maxOpenTickets ? workload[0].maxOpenTickets : 3;
    if (transferWorkloadLimitLabelEl) {
      transferWorkloadLimitLabelEl.textContent = `Max ${limit} open tickets`;
    }

    const activeSelection = selectedTech || transferToSelect.value || '';
    transferToSelect.textContent = '';

    const defaultOpt = document.createElement('option');
    defaultOpt.value = '';
    defaultOpt.textContent = 'Select available technician...';
    transferToSelect.appendChild(defaultOpt);

    if (transferAvailabilityListEl) {
      transferAvailabilityListEl.textContent = '';
    }

    let availableOthersCount = 0;

    workload.forEach((tech) => {
      const isCurrent = tech.name === currentTicket.assignee;
      const canSelect = !isCurrent && Boolean(tech.available);
      if (canSelect) {
        availableOthersCount += 1;
      }

      if (!isCurrent) {
        const opt = document.createElement('option');
        opt.value = tech.name;
        opt.disabled = !tech.available;
        opt.textContent = tech.available
          ? `${tech.name} (${tech.openCount}/${limit} open — Available)`
          : `${tech.name} (${tech.openCount}/${limit} open — Unavailable)`;
        transferToSelect.appendChild(opt);
      }

      if (transferAvailabilityListEl) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'availability-item';
        if (isCurrent) {
          item.classList.add('is-current');
          item.disabled = true;
        } else if (!tech.available) {
          item.classList.add('is-unavailable');
          item.disabled = true;
        } else {
          item.classList.add('is-available');
          if (activeSelection === tech.name) {
            item.classList.add('is-selected');
          }
          item.addEventListener('click', () => {
            transferToSelect.value = tech.name;
            if (transferToErrorEl) transferToErrorEl.textContent = '';
            transferToSelect.classList.remove('is-invalid');
            renderTransferAvailability(tech.name);
          });
        }

        const left = document.createElement('span');
        left.className = 'availability-tech-info';
        const nameEl = document.createElement('span');
        nameEl.className = 'availability-tech-name';
        nameEl.textContent = tech.name;
        left.appendChild(nameEl);

        if (tech.isManager) {
          const mgrTag = document.createElement('span');
          mgrTag.className = 'availability-role-tag';
          mgrTag.textContent = 'Manager';
          left.appendChild(mgrTag);
        }

        const right = document.createElement('span');
        right.className = 'availability-meta';

        const countBadge = document.createElement('span');
        countBadge.className = 'availability-count';
        countBadge.textContent = `${tech.openCount} / ${limit} open`;

        const statusPill = document.createElement('span');
        statusPill.className = `availability-badge ${
          isCurrent ? 'badge-current' : tech.available ? 'badge-free' : 'badge-full'
        }`;
        statusPill.textContent = isCurrent
          ? 'Current'
          : tech.available
            ? 'Available'
            : 'Unavailable';

        right.appendChild(countBadge);
        right.appendChild(statusPill);
        item.appendChild(left);
        item.appendChild(right);
        transferAvailabilityListEl.appendChild(item);
      }
    });

    if (activeSelection) {
      const stillValid = Array.from(transferToSelect.options).some(
        (opt) => opt.value === activeSelection && !opt.disabled
      );
      transferToSelect.value = stillValid ? activeSelection : '';
    }

    if (transferNoCapacityNoticeEl) {
      transferNoCapacityNoticeEl.classList.toggle('is-hidden', availableOthersCount > 0);
    }
    if (submitTransferBtn) {
      submitTransferBtn.disabled = availableOthersCount === 0;
    }
  }

  async function openTransferModal() {
    if (!currentTicket || !transferModal) return;
    clearTransferErrors();
    transferCurrentAssigneeEl.textContent = currentTicket.assignee || 'Unassigned';

    transferNoteInput.value = '';
    updateTransferCounter();
    renderTransferAvailability();
    transferModal.classList.remove('is-hidden');
    transferToSelect.focus();

    // Refresh latest workload counts from server cleanly while modal is open
    try {
      const fresh = await window.api.get(`/api/tickets/${encodeURIComponent(ticketId)}`, {
        silentErrorToast: true,
      });
      if (fresh && fresh.ticket) {
        currentTicket = fresh.ticket;
      }
      if (fresh && Array.isArray(fresh.technicianWorkload)) {
        currentWorkload = fresh.technicianWorkload;
      }
      if (!transferModal.classList.contains('is-hidden')) {
        transferCurrentAssigneeEl.textContent = currentTicket.assignee || 'Unassigned';
        renderTransferAvailability(transferToSelect.value);
      }
    } catch {
      // Keep cached workload rendered silently
    }
  }

  function closeTransferModal() {
    if (!transferModal) return;
    transferModal.classList.add('is-hidden');
  }

  function setSubmittingTransfer(isSubmitting) {
    if (submitTransferBtn) submitTransferBtn.disabled = isSubmitting;
    if (transferSpinner) transferSpinner.classList.toggle('is-hidden', !isSubmitting);
    if (transferSubmitLabel) {
      transferSubmitLabel.textContent = isSubmitting ? 'Transferring...' : 'Confirm Transfer';
    }
  }

  // --- Resolve modal helpers ---
  function updateResolveCounter() {
    if (!resolveNoteInput || !resolveNoteCounterEl) return;
    const trimmedLen = resolveNoteInput.value.trim().length;
    resolveNoteCounterEl.textContent = `${resolveNoteInput.value.length} / ${NOTES_MAX} (min ${NOTES_MIN})`;
    resolveNoteCounterEl.classList.toggle('is-near-limit', trimmedLen > 0 && trimmedLen < NOTES_MIN);
  }

  function clearResolveErrors() {
    if (resolveNoteErrorEl) resolveNoteErrorEl.textContent = '';
    if (resolveNoteInput) resolveNoteInput.classList.remove('is-invalid');
    if (resolveModalErrorEl) {
      resolveModalErrorEl.textContent = '';
      resolveModalErrorEl.classList.add('is-hidden');
    }
  }

  function openResolveModal() {
    if (!resolveModal) return;
    clearResolveErrors();
    resolveNoteInput.value = '';
    updateResolveCounter();
    resolveModal.classList.remove('is-hidden');
    resolveNoteInput.focus();
  }

  function closeResolveModal() {
    if (!resolveModal) return;
    resolveModal.classList.add('is-hidden');
  }

  function setSubmittingResolve(isSubmitting) {
    if (submitResolveBtn) submitResolveBtn.disabled = isSubmitting;
    if (resolveSpinner) resolveSpinner.classList.toggle('is-hidden', !isSubmitting);
    if (resolveSubmitLabel) {
      resolveSubmitLabel.textContent = isSubmitting ? 'Resolving...' : 'Resolve Ticket';
    }
  }

  // --- Reopen modal helpers ---
  function updateReopenCounter() {
    if (!reopenReasonInput || !reopenReasonCounterEl) return;
    reopenReasonCounterEl.textContent = `${reopenReasonInput.value.length} / ${NOTES_MAX}`;
  }

  function clearReopenErrors() {
    if (reopenReasonErrorEl) reopenReasonErrorEl.textContent = '';
    if (reopenReasonInput) reopenReasonInput.classList.remove('is-invalid');
    if (reopenModalErrorEl) {
      reopenModalErrorEl.textContent = '';
      reopenModalErrorEl.classList.add('is-hidden');
    }
  }

  function openReopenModal() {
    if (!reopenModal) return;
    clearReopenErrors();
    reopenReasonInput.value = '';
    updateReopenCounter();
    reopenModal.classList.remove('is-hidden');
    reopenReasonInput.focus();
  }

  function closeReopenModal() {
    if (!reopenModal) return;
    reopenModal.classList.add('is-hidden');
  }

  function setSubmittingReopen(isSubmitting) {
    if (submitReopenBtn) submitReopenBtn.disabled = isSubmitting;
    if (reopenSpinner) reopenSpinner.classList.toggle('is-hidden', !isSubmitting);
    if (reopenSubmitLabel) {
      reopenSubmitLabel.textContent = isSubmitting ? 'Reopening...' : 'Reopen Ticket';
    }
  }

  async function fetchTicket() {
    showOnlyState('loading');
    try {
      const data = await window.api.get(`/api/tickets/${encodeURIComponent(ticketId)}`, {
        silentErrorToast: true,
      });
      if (Array.isArray(data.technicianWorkload)) {
        currentWorkload = data.technicianWorkload;
      }
      renderTicket(data.ticket);
      showOnlyState('data');
    } catch (err) {
      if (errorMessageEl) {
        errorMessageEl.textContent = err.message || 'Unable to load ticket details.';
      }
      showOnlyState('error');
    }
  }

  // Event listeners: Transfer modal
  if (openTransferBtn) openTransferBtn.addEventListener('click', openTransferModal);
  if (closeTransferBtn) closeTransferBtn.addEventListener('click', closeTransferModal);
  if (cancelTransferBtn) cancelTransferBtn.addEventListener('click', closeTransferModal);
  if (transferModal) {
    transferModal.addEventListener('click', (e) => {
      if (e.target === transferModal) closeTransferModal();
    });
  }
  if (transferNoteInput) {
    transferNoteInput.addEventListener('input', () => {
      updateTransferCounter();
      if (transferNoteErrorEl) transferNoteErrorEl.textContent = '';
      transferNoteInput.classList.remove('is-invalid');
    });
  }
  if (transferToSelect) {
    transferToSelect.addEventListener('change', () => {
      if (transferToErrorEl) transferToErrorEl.textContent = '';
      transferToSelect.classList.remove('is-invalid');
      renderTransferAvailability(transferToSelect.value);
    });
  }
  if (transferForm) {
    transferForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearTransferErrors();

      const toTechnician = transferToSelect ? transferToSelect.value.trim() : '';
      const note = transferNoteInput ? transferNoteInput.value.trim() : '';

      let invalid = false;
      if (!toTechnician) {
        transferToErrorEl.textContent = 'Please select an available technician';
        transferToSelect.classList.add('is-invalid');
        invalid = true;
      } else {
        const selectedMeta = getNormalizedWorkload().find((t) => t.name === toTechnician);
        if (selectedMeta && !selectedMeta.available) {
          transferToErrorEl.textContent = `${toTechnician} has reached the maximum workload limit (${selectedMeta.openCount}/${selectedMeta.maxOpenTickets})`;
          transferToSelect.classList.add('is-invalid');
          invalid = true;
        }
      }
      if (note.length < NOTE_MIN) {
        transferNoteErrorEl.textContent = `Transfer reason must be at least ${NOTE_MIN} characters`;
        transferNoteInput.classList.add('is-invalid');
        invalid = true;
      } else if (note.length > NOTE_MAX) {
        transferNoteErrorEl.textContent = `Transfer reason cannot exceed ${NOTE_MAX} characters`;
        transferNoteInput.classList.add('is-invalid');
        invalid = true;
      }
      if (invalid) return;

      const confirmed =
        typeof window.showConfirmDialog === 'function'
          ? await window.showConfirmDialog({
              title: 'Confirm Work Transfer',
              message: `Transfer ${currentTicket.ticketNumber} from ${currentTicket.assignee} to ${toTechnician}?`,
              confirmLabel: 'Confirm Transfer',
            })
          : true;
      if (!confirmed) return;

      setSubmittingTransfer(true);
      try {
        const data = await window.api.patch(
          `/api/tickets/${encodeURIComponent(ticketId)}/transfer`,
          { toTechnician, note }
        );
        if (Array.isArray(data.technicianWorkload)) {
          currentWorkload = data.technicianWorkload;
        }
        renderTicket(data.ticket);
        closeTransferModal();
        if (typeof window.showToast === 'function') {
          window.showToast(
            `${data.ticket.ticketNumber} transferred to ${data.ticket.assignee}`,
            'success'
          );
        }
      } catch (err) {
        if (err.details && Array.isArray(err.details.technicianWorkload)) {
          currentWorkload = err.details.technicianWorkload;
          renderTransferAvailability(transferToSelect ? transferToSelect.value : '');
        }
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

        if (err.status === 409 && err.details && err.details.ticket) {
          renderTicket(err.details.ticket);
        }
      } finally {
        setSubmittingTransfer(false);
      }
    });
  }

  // Event listeners: Resolve modal
  if (closeResolveBtn) closeResolveBtn.addEventListener('click', closeResolveModal);
  if (cancelResolveBtn) cancelResolveBtn.addEventListener('click', closeResolveModal);
  if (resolveModal) {
    resolveModal.addEventListener('click', (e) => {
      if (e.target === resolveModal) closeResolveModal();
    });
  }
  if (resolveNoteInput) {
    resolveNoteInput.addEventListener('input', () => {
      updateResolveCounter();
      clearResolveErrors();
    });
  }
  if (resolveForm) {
    resolveForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearResolveErrors();

      const resolutionNote = resolveNoteInput ? resolveNoteInput.value.trim() : '';
      if (resolutionNote.length < NOTES_MIN) {
        resolveNoteErrorEl.textContent = `Resolution note must be at least ${NOTES_MIN} characters`;
        resolveNoteInput.classList.add('is-invalid');
        return;
      }

      setSubmittingResolve(true);
      const result = await submitStatusChange('Resolved', { resolutionNote });
      setSubmittingResolve(false);

      if (result.ok) {
        closeResolveModal();
      } else if (result.error) {
        const err = result.error;
        if (Array.isArray(err.details) && err.details.length > 0 && err.details[0].field === 'resolutionNote') {
          resolveNoteErrorEl.textContent = err.details[0].message;
          resolveNoteInput.classList.add('is-invalid');
        } else if (resolveModalErrorEl) {
          resolveModalErrorEl.textContent = err.message || 'Unable to resolve ticket.';
          resolveModalErrorEl.classList.remove('is-hidden');
        }
      }
    });
  }

  // Event listeners: Reopen modal
  if (closeReopenBtn) closeReopenBtn.addEventListener('click', closeReopenModal);
  if (cancelReopenBtn) cancelReopenBtn.addEventListener('click', closeReopenModal);
  if (reopenModal) {
    reopenModal.addEventListener('click', (e) => {
      if (e.target === reopenModal) closeReopenModal();
    });
  }
  if (reopenReasonInput) {
    reopenReasonInput.addEventListener('input', () => {
      updateReopenCounter();
      clearReopenErrors();
    });
  }
  if (reopenForm) {
    reopenForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearReopenErrors();

      const reason = reopenReasonInput ? reopenReasonInput.value.trim() : '';
      if (!reason) {
        reopenReasonErrorEl.textContent = 'Please provide a reason for reopening this ticket';
        reopenReasonInput.classList.add('is-invalid');
        return;
      }

      setSubmittingReopen(true);
      const result = await submitStatusChange('Reopened', { reason });
      setSubmittingReopen(false);

      if (result.ok) {
        closeReopenModal();
      } else if (result.error) {
        const err = result.error;
        if (Array.isArray(err.details) && err.details.length > 0 && err.details[0].field === 'reason') {
          reopenReasonErrorEl.textContent = err.details[0].message;
          reopenReasonInput.classList.add('is-invalid');
        } else if (reopenModalErrorEl) {
          reopenModalErrorEl.textContent = err.message || 'Unable to reopen ticket.';
          reopenModalErrorEl.classList.remove('is-hidden');
        }
      }
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (transferModal && !transferModal.classList.contains('is-hidden')) closeTransferModal();
    if (resolveModal && !resolveModal.classList.contains('is-hidden')) closeResolveModal();
    if (reopenModal && !reopenModal.classList.contains('is-hidden')) closeReopenModal();
  });

  if (retryBtn) retryBtn.addEventListener('click', fetchTicket);

  window.addEventListener('identity:change', () => {
    updateRoleControlledControls();
    renderStatusActionButtons();
    if (transferModal && !transferModal.classList.contains('is-hidden') && !canTransfer(currentTicket, getActiveIdentity())) {
      closeTransferModal();
    }
    if (resolveModal && !resolveModal.classList.contains('is-hidden') && !isAssigneeOrManager(currentTicket, getActiveIdentity())) {
      closeResolveModal();
    }
  });

  updateCommentCounter();
  fetchTicket();
})();

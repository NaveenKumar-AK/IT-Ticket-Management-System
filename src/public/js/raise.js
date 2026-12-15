(function initRaiseTicketPage() {
  const form = document.getElementById('raiseTicketForm');
  if (!form) return;

  const formContainer = document.getElementById('raiseFormContainer');
  const successCard = document.getElementById('raiseSuccessCard');
  const serverBanner = document.getElementById('formServerBanner');

  const requesterNameInput = document.getElementById('requesterName');
  const categorySelect = document.getElementById('category');
  const titleInput = document.getElementById('title');
  const descriptionInput = document.getElementById('description');

  const titleCounter = document.getElementById('titleCounter');
  const descriptionCounter = document.getElementById('descriptionCounter');

  const submitBtn = document.getElementById('submitTicketBtn');
  const submitSpinner = document.getElementById('submitSpinner');
  const submitBtnLabel = document.getElementById('submitBtnLabel');

  const createdTicketNumber = document.getElementById('createdTicketNumber');
  const createdTicketAssignee = document.getElementById('createdTicketAssignee');
  const createdTicketTitle = document.getElementById('createdTicketTitle');
  const createdTicketCategory = document.getElementById('createdTicketCategory');
  const createdTicketUrgency = document.getElementById('createdTicketUrgency');
  const createdTicketRequester = document.getElementById('createdTicketRequester');
  const raiseAnotherBtn = document.getElementById('raiseAnotherBtn');
  const viewTicketLink = document.getElementById('viewTicketLink');

  const TITLE_MAX = Number(form.dataset.titleMax || 100);
  const DESC_MAX = Number(form.dataset.descMax || 2000);
  const NAME_MAX = Number(form.dataset.nameMax || 80);

  let requesterEditedManually = false;

  function prefillRequesterFromIdentity() {
    if (!requesterNameInput || requesterEditedManually) return;
    if (typeof window.getIdentity === 'function') {
      const identity = window.getIdentity();
      if (identity && identity.name) {
        requesterNameInput.value = identity.name;
      }
    }
  }

  function updateCounter(inputEl, counterEl, maxLen) {
    if (!inputEl || !counterEl) return;
    const len = inputEl.value.length;
    counterEl.textContent = `${len} / ${maxLen}`;
    counterEl.classList.toggle('is-near-limit', len >= Math.floor(maxLen * 0.85));
  }

  function setFieldError(fieldName, message) {
    const errorEl = document.getElementById(`${fieldName}Error`);
    const fieldEl = form.elements[fieldName];
    if (errorEl) {
      errorEl.textContent = message || '';
    }
    if (fieldEl && typeof fieldEl.setAttribute === 'function') {
      if (message) {
        fieldEl.setAttribute('aria-invalid', 'true');
        fieldEl.classList.add('is-invalid');
      } else {
        fieldEl.removeAttribute('aria-invalid');
        fieldEl.classList.remove('is-invalid');
      }
    }
  }

  function clearAllErrors() {
    ['requesterName', 'category', 'title', 'description', 'claimedUrgency'].forEach((field) =>
      setFieldError(field, '')
    );
    if (serverBanner) {
      serverBanner.textContent = '';
      serverBanner.classList.add('is-hidden');
    }
  }

  function validateForm() {
    clearAllErrors();
    const errors = [];

    const requesterName = requesterNameInput ? requesterNameInput.value.trim() : '';
    const category = categorySelect ? categorySelect.value.trim() : '';
    const title = titleInput ? titleInput.value.trim() : '';
    const description = descriptionInput ? descriptionInput.value.trim() : '';
    const urgencyRadio = form.querySelector('input[name="claimedUrgency"]:checked');
    const claimedUrgency = urgencyRadio ? urgencyRadio.value : '';

    if (requesterName.length > NAME_MAX) {
      errors.push({ field: 'requesterName', message: `Requester name cannot exceed ${NAME_MAX} characters` });
    }
    if (!category) {
      errors.push({ field: 'category', message: 'Please select a ticket category' });
    }
    if (!title) {
      errors.push({ field: 'title', message: 'Title is required' });
    } else if (title.length > TITLE_MAX) {
      errors.push({ field: 'title', message: `Title cannot exceed ${TITLE_MAX} characters` });
    }
    if (description.length > DESC_MAX) {
      errors.push({ field: 'description', message: `Description cannot exceed ${DESC_MAX} characters` });
    }
    if (!claimedUrgency) {
      errors.push({ field: 'claimedUrgency', message: 'Please select claimed urgency' });
    }

    errors.forEach((err) => setFieldError(err.field, err.message));
    if (errors.length > 0) {
      const firstField = form.elements[errors[0].field];
      if (firstField && typeof firstField.focus === 'function') {
        firstField.focus();
      }
      return null;
    }

    return {
      requesterName,
      category,
      title,
      description,
      claimedUrgency,
    };
  }

  function setSubmitting(isSubmitting) {
    if (submitBtn) submitBtn.disabled = isSubmitting;
    if (submitSpinner) submitSpinner.classList.toggle('is-hidden', !isSubmitting);
    if (submitBtnLabel) {
      submitBtnLabel.textContent = isSubmitting ? 'Submitting...' : 'Submit Ticket';
    }
  }

  function showSuccessScreen(ticket) {
    if (createdTicketNumber) createdTicketNumber.textContent = ticket.ticketNumber;
    if (createdTicketAssignee) createdTicketAssignee.textContent = ticket.assignee || 'IT Technician';
    if (createdTicketTitle) createdTicketTitle.textContent = ticket.title;
    if (createdTicketCategory) createdTicketCategory.textContent = ticket.category;
    if (createdTicketUrgency) createdTicketUrgency.textContent = ticket.claimedUrgency;
    if (createdTicketRequester) createdTicketRequester.textContent = ticket.requesterName;
    if (viewTicketLink) viewTicketLink.href = `/tickets/${ticket._id}`;

    if (formContainer) formContainer.classList.add('is-hidden');
    if (successCard) successCard.classList.remove('is-hidden');
  }

  if (requesterNameInput) {
    requesterNameInput.addEventListener('input', () => {
      requesterEditedManually = true;
      setFieldError('requesterName', '');
    });
  }

  if (categorySelect) {
    categorySelect.addEventListener('change', () => setFieldError('category', ''));
  }

  if (titleInput) {
    titleInput.addEventListener('input', () => {
      updateCounter(titleInput, titleCounter, TITLE_MAX);
      setFieldError('title', '');
    });
  }

  if (descriptionInput) {
    descriptionInput.addEventListener('input', () => {
      updateCounter(descriptionInput, descriptionCounter, DESC_MAX);
      setFieldError('description', '');
    });
  }

  window.addEventListener('identity:change', prefillRequesterFromIdentity);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const payload = validateForm();
    if (!payload) return;

    setSubmitting(true);
    try {
      const data = await window.api.post('/api/tickets', payload);
      if (typeof window.showToast === 'function') {
        window.showToast(`Ticket ${data.ticket.ticketNumber} created`, 'success');
      }
      showSuccessScreen(data.ticket);
    } catch (err) {
      if (Array.isArray(err.details) && err.details.length > 0) {
        err.details.forEach((detail) => {
          if (detail.field) {
            setFieldError(detail.field, detail.message);
          }
        });
      } else if (serverBanner) {
        serverBanner.textContent = err.message || 'Unable to submit ticket. Please try again.';
        serverBanner.classList.remove('is-hidden');
      }
    } finally {
      setSubmitting(false);
    }
  });

  if (raiseAnotherBtn) {
    raiseAnotherBtn.addEventListener('click', () => {
      form.reset();
      requesterEditedManually = false;
      clearAllErrors();
      prefillRequesterFromIdentity();
      updateCounter(titleInput, titleCounter, TITLE_MAX);
      updateCounter(descriptionInput, descriptionCounter, DESC_MAX);
      if (successCard) successCard.classList.add('is-hidden');
      if (formContainer) formContainer.classList.remove('is-hidden');
      if (categorySelect) categorySelect.focus();
    });
  }

  prefillRequesterFromIdentity();
  updateCounter(titleInput, titleCounter, TITLE_MAX);
  updateCounter(descriptionInput, descriptionCounter, DESC_MAX);
})();

(function initHelpdeskShell() {
  const STORAGE_KEY = 'it_helpdesk_identity_v1';
  const DEFAULT_EMPLOYEE_NAME = 'Jordan Lee';

  const signInAsSelect = document.getElementById('signInAsSelect');
  const employeeWrapper = document.getElementById('employeeNameWrapper');
  const nameInput = document.getElementById('identityNameInput');
  const badge = document.getElementById('identityBadge');
  const summaryEl = document.getElementById('identitySummary');
  const dashboardNav = document.getElementById('nav-dashboard');
  const mobileMenuBtn = document.getElementById('mobileMenuBtn');
  const sidebar = document.getElementById('sidebar');
  const sidebarBackdrop = document.getElementById('sidebarBackdrop');
  const toastContainer = document.getElementById('toastContainer');

  function loadIdentity() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.role && parsed.name) {
          return {
            role: parsed.role === 'technician' ? 'technician' : 'employee',
            name: String(parsed.name),
            employeeName: parsed.employeeName ? String(parsed.employeeName) : DEFAULT_EMPLOYEE_NAME,
            isManager: Boolean(parsed.isManager),
          };
        }
      }
    } catch {
      // Ignore storage read issues
    }
    return {
      role: 'employee',
      name: DEFAULT_EMPLOYEE_NAME,
      employeeName: DEFAULT_EMPLOYEE_NAME,
      isManager: false,
    };
  }

  function saveIdentity(identity) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(identity));
    } catch {
      // Ignore storage write issues
    }
  }

  function syncUI(emitChange) {
    if (!signInAsSelect) return;

    const selectedOption = signInAsSelect.options[signInAsSelect.selectedIndex];
    const isTech = Boolean(selectedOption && selectedOption.getAttribute('data-role') === 'technician');

    if (employeeWrapper) {
      employeeWrapper.classList.toggle('is-hidden', isTech);
    }

    const stored = loadIdentity();
    const employeeName = nameInput
      ? nameInput.value.trim() || DEFAULT_EMPLOYEE_NAME
      : stored.employeeName || DEFAULT_EMPLOYEE_NAME;

    const activeName = isTech
      ? selectedOption.getAttribute('data-name') || ''
      : employeeName;

    const isManager = isTech && selectedOption.getAttribute('data-manager') === 'true';
    const role = isTech ? 'technician' : 'employee';

    if (badge) {
      if (!isTech) {
        badge.textContent = 'Employee';
      } else {
        badge.textContent = isManager ? 'Manager' : 'Technician';
      }
    }

    if (dashboardNav) {
      dashboardNav.classList.toggle('is-hidden', !isManager);
    }

    if (summaryEl) {
      const roleLabel = !isTech ? 'Employee' : isManager ? 'Technician · Manager' : 'Technician';
      summaryEl.textContent = `${activeName} (${roleLabel})`;
    }

    const identity = {
      role,
      name: activeName,
      employeeName,
      isManager,
    };

    saveIdentity(identity);
    window.helpdeskIdentity = identity;

    if (emitChange) {
      window.dispatchEvent(new CustomEvent('identity:change', { detail: identity }));
    }
  }

  if (signInAsSelect) {
    const initial = loadIdentity();
    if (nameInput) {
      nameInput.value =
        initial.employeeName || (initial.role === 'employee' ? initial.name : DEFAULT_EMPLOYEE_NAME);
    }

    if (initial.role === 'technician') {
      const techValue = `tech:${initial.name}`;
      const hasMatch = Array.from(signInAsSelect.options).some((opt) => opt.value === techValue);
      signInAsSelect.value = hasMatch ? techValue : 'employee';
    } else {
      signInAsSelect.value = 'employee';
    }

    signInAsSelect.addEventListener('change', () => syncUI(true));
    if (nameInput) {
      nameInput.addEventListener('input', () => syncUI(true));
    }

    syncUI(false);
  }

  function setSidebarOpen(isOpen) {
    if (!sidebar || !mobileMenuBtn) return;
    sidebar.classList.toggle('is-open', isOpen);
    mobileMenuBtn.setAttribute('aria-expanded', String(isOpen));
    if (sidebarBackdrop) {
      sidebarBackdrop.classList.toggle('is-hidden', !isOpen);
    }
  }

  if (mobileMenuBtn && sidebar) {
    mobileMenuBtn.addEventListener('click', () => {
      setSidebarOpen(!sidebar.classList.contains('is-open'));
    });
  }
  if (sidebarBackdrop) {
    sidebarBackdrop.addEventListener('click', () => setSidebarOpen(false));
  }

  window.showConfirmDialog = function showConfirmDialog({
    title = 'Confirm Action',
    message = 'Are you sure you want to continue?',
    confirmLabel = 'Confirm',
  } = {}) {
    const modal = document.getElementById('confirmDialogModal');
    const titleEl = document.getElementById('confirmDialogTitle');
    const msgEl = document.getElementById('confirmDialogMessage');
    const acceptBtn = document.getElementById('confirmDialogAcceptBtn');
    const cancelBtn = document.getElementById('confirmDialogCancelBtn');
    const closeBtn = document.getElementById('confirmDialogCloseBtn');

    if (!modal || !acceptBtn || !cancelBtn) {
      return Promise.resolve(true);
    }

    titleEl.textContent = title;
    msgEl.textContent = message;
    acceptBtn.textContent = confirmLabel;
    modal.classList.remove('is-hidden');
    acceptBtn.focus();

    return new Promise((resolve) => {
      function cleanup(result) {
        modal.classList.add('is-hidden');
        acceptBtn.removeEventListener('click', onAccept);
        cancelBtn.removeEventListener('click', onCancel);
        if (closeBtn) closeBtn.removeEventListener('click', onCancel);
        modal.removeEventListener('click', onBackdrop);
        document.removeEventListener('keydown', onEscape);
        resolve(result);
      }

      function onAccept() {
        cleanup(true);
      }
      function onCancel() {
        cleanup(false);
      }
      function onBackdrop(event) {
        if (event.target === modal) cleanup(false);
      }
      function onEscape(event) {
        if (event.key === 'Escape') cleanup(false);
      }

      acceptBtn.addEventListener('click', onAccept);
      cancelBtn.addEventListener('click', onCancel);
      if (closeBtn) closeBtn.addEventListener('click', onCancel);
      modal.addEventListener('click', onBackdrop);
      document.addEventListener('keydown', onEscape);
    });
  };

  window.getIdentity = function getIdentity() {
    return window.helpdeskIdentity || loadIdentity();
  };

  window.getIdentityHeaders = function getIdentityHeaders() {
    const current = window.getIdentity();
    return {
      'x-user-name': current.name,
      'x-user-role': current.role,
    };
  };

  window.showToast = function showToast(message, type = 'info', durationMs = 4500) {
    if (!toastContainer || !message) return;

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.setAttribute('role', 'status');

    const textSpan = document.createElement('span');
    textSpan.className = 'toast-message';
    textSpan.textContent = message;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'toast-close';
    closeBtn.setAttribute('aria-label', 'Dismiss notification');
    closeBtn.textContent = '\u00d7';

    const removeToast = () => {
      if (toast.parentNode) {
        toast.parentNode.removeChild(toast);
      }
    };

    closeBtn.addEventListener('click', removeToast);
    toast.appendChild(textSpan);
    toast.appendChild(closeBtn);
    toastContainer.appendChild(toast);

    if (durationMs > 0) {
      setTimeout(removeToast, durationMs);
    }
  };
})();

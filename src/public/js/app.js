(function initHelpdeskShell() {
  const STORAGE_KEY = 'it_helpdesk_identity_v1';
  const DEFAULT_STAFF_NAME = 'Jordan Lee';

  const signInAsSelect = document.getElementById('signInAsSelect');
  const staffWrapper = document.getElementById('staffNameWrapper');
  const nameInput = document.getElementById('identityNameInput');
  const badge = document.getElementById('identityBadge');
  const summaryEl = document.getElementById('identitySummary');
  const dashboardNav = document.getElementById('nav-dashboard');
  const mobileMenuBtn = document.getElementById('mobileMenuBtn');
  const sidebar = document.getElementById('sidebar');
  const toastContainer = document.getElementById('toastContainer');

  function loadIdentity() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.role && parsed.name) {
          return {
            role: parsed.role === 'technician' ? 'technician' : 'staff',
            name: String(parsed.name),
            staffName: parsed.staffName ? String(parsed.staffName) : DEFAULT_STAFF_NAME,
            isManager: Boolean(parsed.isManager),
          };
        }
      }
    } catch {
      // Ignore storage read issues
    }
    return {
      role: 'staff',
      name: DEFAULT_STAFF_NAME,
      staffName: DEFAULT_STAFF_NAME,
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

    if (staffWrapper) {
      staffWrapper.classList.toggle('is-hidden', isTech);
    }

    const stored = loadIdentity();
    const staffName = nameInput
      ? nameInput.value.trim() || DEFAULT_STAFF_NAME
      : stored.staffName || DEFAULT_STAFF_NAME;

    const activeName = isTech
      ? selectedOption.getAttribute('data-name') || ''
      : staffName;

    const isManager = isTech && selectedOption.getAttribute('data-manager') === 'true';
    const role = isTech ? 'technician' : 'staff';

    if (badge) {
      if (!isTech) {
        badge.textContent = 'Staff';
      } else {
        badge.textContent = isManager ? 'Manager' : 'Technician';
      }
    }

    if (dashboardNav) {
      dashboardNav.classList.toggle('is-hidden', !isManager);
    }

    if (summaryEl) {
      const roleLabel = !isTech ? 'Staff' : isManager ? 'Technician · Manager' : 'Technician';
      summaryEl.textContent = `${activeName} (${roleLabel})`;
    }

    const identity = {
      role,
      name: activeName,
      staffName,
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
      nameInput.value = initial.staffName || (initial.role === 'staff' ? initial.name : DEFAULT_STAFF_NAME);
    }

    if (initial.role === 'technician') {
      const techValue = `tech:${initial.name}`;
      const hasMatch = Array.from(signInAsSelect.options).some((opt) => opt.value === techValue);
      signInAsSelect.value = hasMatch ? techValue : 'staff';
    } else {
      signInAsSelect.value = 'staff';
    }

    signInAsSelect.addEventListener('change', () => syncUI(true));
    if (nameInput) {
      nameInput.addEventListener('input', () => syncUI(true));
    }

    syncUI(false);
  }

  if (mobileMenuBtn && sidebar) {
    mobileMenuBtn.addEventListener('click', () => {
      const isOpen = sidebar.classList.toggle('is-open');
      mobileMenuBtn.setAttribute('aria-expanded', String(isOpen));
    });
  }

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

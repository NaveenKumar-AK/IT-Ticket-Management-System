(function initHelpdeskShell() {
  const mobileMenuBtn = document.getElementById('mobileMenuBtn');
  const sidebar = document.getElementById('sidebar');
  const sidebarBackdrop = document.getElementById('sidebarBackdrop');
  const toastContainer = document.getElementById('toastContainer');
  const profileMenuBtn = document.getElementById('profileMenuBtn');
  const profileMenuDropdown = document.getElementById('profileMenuDropdown');
  const logoutBtn = document.getElementById('logoutBtn');

  function readAuthenticatedUser() {
    const ds = document.body ? document.body.dataset : {};
    if (!ds || !ds.authName) {
      return null;
    }
    return {
      id: ds.authId || '',
      name: ds.authName,
      email: ds.authEmail || '',
      role: ds.authRole === 'technician' ? 'technician' : 'employee',
      isManager: ds.authManager === 'true',
    };
  }

  window.helpdeskIdentity = readAuthenticatedUser();

  window.getIdentity = function getIdentity() {
    return window.helpdeskIdentity || readAuthenticatedUser();
  };

  window.getCsrfToken = function getCsrfToken() {
    const meta = document.querySelector('meta[name="csrf-token"]');
    return meta ? meta.getAttribute('content') || '' : '';
  };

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

  function setProfileMenuOpen(isOpen) {
    if (!profileMenuBtn || !profileMenuDropdown) return;
    profileMenuDropdown.classList.toggle('is-hidden', !isOpen);
    profileMenuBtn.setAttribute('aria-expanded', String(isOpen));
  }

  if (profileMenuBtn && profileMenuDropdown) {
    profileMenuBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      const willOpen = profileMenuDropdown.classList.contains('is-hidden');
      setProfileMenuOpen(willOpen);
    });

    document.addEventListener('click', (event) => {
      if (
        !profileMenuDropdown.classList.contains('is-hidden') &&
        !profileMenuDropdown.contains(event.target) &&
        !profileMenuBtn.contains(event.target)
      ) {
        setProfileMenuOpen(false);
      }
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !profileMenuDropdown.classList.contains('is-hidden')) {
        setProfileMenuOpen(false);
        profileMenuBtn.focus();
      }
    });
  }

  if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
      logoutBtn.disabled = true;
      logoutBtn.textContent = 'Signing out...';
      try {
        const data = await window.api.post('/api/auth/logout', {});
        window.location.assign((data && data.redirectTo) || '/login');
      } catch {
        window.location.assign('/login');
      }
    });
  }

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
})();

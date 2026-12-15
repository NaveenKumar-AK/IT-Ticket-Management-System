(function initHelpdeskShell() {
  const STORAGE_KEY = 'it_helpdesk_identity_v1';

  const roleSelect = document.getElementById('identityRoleSelect');
  const staffWrapper = document.getElementById('staffNameWrapper');
  const techWrapper = document.getElementById('techNameWrapper');
  const nameInput = document.getElementById('identityNameInput');
  const techSelect = document.getElementById('identityTechSelect');
  const badge = document.getElementById('identityBadge');
  const summaryEl = document.getElementById('identitySummary');
  const dashboardNav = document.getElementById('nav-dashboard');
  const mobileMenuBtn = document.getElementById('mobileMenuBtn');
  const sidebar = document.getElementById('sidebar');

  function loadIdentity() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.role && parsed.name) {
          return parsed;
        }
      }
    } catch {
      // Ignore storage errors
    }
    return { role: 'staff', name: 'Jordan Lee' };
  }

  function saveIdentity(identity) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(identity));
    } catch {
      // Ignore storage errors
    }
  }

  function isSelectedManager() {
    if (!techSelect || roleSelect.value !== 'technician') {
      return false;
    }
    const selectedOption = techSelect.options[techSelect.selectedIndex];
    return selectedOption ? selectedOption.getAttribute('data-manager') === 'true' : false;
  }

  function syncUI() {
    if (!roleSelect) return;

    const role = roleSelect.value;
    const isTech = role === 'technician';

    if (staffWrapper) staffWrapper.classList.toggle('is-hidden', isTech);
    if (techWrapper) techWrapper.classList.toggle('is-hidden', !isTech);

    const activeName = isTech
      ? (techSelect ? techSelect.value : '')
      : (nameInput ? nameInput.value.trim() || 'Jordan Lee' : 'Jordan Lee');

    const managerFlag = isSelectedManager();

    if (badge) {
      if (!isTech) {
        badge.textContent = 'Staff';
      } else {
        badge.textContent = managerFlag ? 'Manager' : 'Technician';
      }
    }

    if (dashboardNav) {
      dashboardNav.classList.toggle('is-hidden', !managerFlag);
    }

    if (summaryEl) {
      summaryEl.textContent = `${activeName} (${isTech ? (managerFlag ? 'Technician · Manager' : 'Technician') : 'Staff'})`;
    }

    const identity = { role, name: activeName };
    saveIdentity(identity);
    window.helpdeskIdentity = identity;
  }

  if (roleSelect) {
    const initial = loadIdentity();
    roleSelect.value = initial.role === 'technician' ? 'technician' : 'staff';

    if (initial.role === 'technician' && techSelect) {
      const hasMatch = Array.from(techSelect.options).some((opt) => opt.value === initial.name);
      if (hasMatch) {
        techSelect.value = initial.name;
      }
    } else if (nameInput) {
      nameInput.value = initial.name || 'Jordan Lee';
    }

    roleSelect.addEventListener('change', syncUI);
    if (nameInput) nameInput.addEventListener('input', syncUI);
    if (techSelect) techSelect.addEventListener('change', syncUI);

    syncUI();
  }

  if (mobileMenuBtn && sidebar) {
    mobileMenuBtn.addEventListener('click', () => {
      const isOpen = sidebar.classList.toggle('is-open');
      mobileMenuBtn.setAttribute('aria-expanded', String(isOpen));
    });
  }

  /**
   * Helper for subsequent modules to attach identity headers automatically.
   * @returns {Record<string, string>}
   */
  window.getIdentityHeaders = function getIdentityHeaders() {
    const current = window.helpdeskIdentity || loadIdentity();
    return {
      'x-user-name': current.name,
      'x-user-role': current.role,
    };
  };
})();

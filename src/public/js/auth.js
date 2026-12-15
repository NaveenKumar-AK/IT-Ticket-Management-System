(function initAuthPages() {
  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/;

  const bannerEl = document.getElementById('authBannerError');
  const submitBtn = document.getElementById('authSubmitBtn');
  const spinnerEl = document.getElementById('authSpinner');
  const submitLabelEl = document.getElementById('authSubmitLabel');

  function getCsrfToken() {
    const meta = document.querySelector('meta[name="csrf-token"]');
    return meta ? meta.getAttribute('content') || '' : '';
  }

  function setSubmitting(isSubmitting, activeLabel, idleLabel) {
    if (submitBtn) submitBtn.disabled = isSubmitting;
    if (spinnerEl) spinnerEl.classList.toggle('is-hidden', !isSubmitting);
    if (submitLabelEl) {
      submitLabelEl.textContent = isSubmitting ? activeLabel : idleLabel;
    }
  }

  function showBannerError(message) {
    if (!bannerEl) return;
    bannerEl.textContent = message || '';
    bannerEl.classList.toggle('is-hidden', !message);
  }

  function setFieldError(inputId, errorId, message) {
    const input = document.getElementById(inputId);
    const err = document.getElementById(errorId);
    if (err) err.textContent = message || '';
    if (input) {
      if (message) {
        input.setAttribute('aria-invalid', 'true');
        input.classList.add('is-invalid');
      } else {
        input.removeAttribute('aria-invalid');
        input.classList.remove('is-invalid');
      }
    }
  }

  async function postAuthJson(url, body) {
    const response = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-CSRF-Token': getCsrfToken(),
      },
      body: JSON.stringify(body),
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const errObj = (payload && payload.error) || {};
      const err = new Error(errObj.message || 'Authentication request failed');
      err.status = response.status;
      err.details = errObj.details || null;
      throw err;
    }
    return payload;
  }

  // Password visibility toggles
  document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-toggle-password');
      const input = document.getElementById(targetId);
      if (!input) return;

      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      btn.textContent = showing ? 'Show' : 'Hide';
      btn.setAttribute('aria-pressed', String(!showing));
      btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
    });
  });

  // Login Form
  const loginForm = document.getElementById('loginForm');
  if (loginForm) {
    const emailInput = document.getElementById('loginEmail');
    const passwordInput = document.getElementById('loginPassword');
    const rememberInput = document.getElementById('rememberMe');

    emailInput.addEventListener('input', () => {
      setFieldError('loginEmail', 'loginEmailError', '');
      showBannerError('');
    });
    passwordInput.addEventListener('input', () => {
      setFieldError('loginPassword', 'loginPasswordError', '');
      showBannerError('');
    });

    loginForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      showBannerError('');
      setFieldError('loginEmail', 'loginEmailError', '');
      setFieldError('loginPassword', 'loginPasswordError', '');

      const email = emailInput.value.trim();
      const password = passwordInput.value;
      const rememberMe = Boolean(rememberInput && rememberInput.checked);

      let valid = true;
      if (!email) {
        setFieldError('loginEmail', 'loginEmailError', 'Email address is required');
        valid = false;
      } else if (!EMAIL_REGEX.test(email)) {
        setFieldError('loginEmail', 'loginEmailError', 'Please provide a valid email address');
        valid = false;
      }

      if (!password) {
        setFieldError('loginPassword', 'loginPasswordError', 'Password is required');
        valid = false;
      }
      if (!valid) return;

      setSubmitting(true, 'Signing in...', 'Sign in');
      try {
        const nextUrl = loginForm.dataset.nextUrl;
        const endpoint = nextUrl
          ? `/api/auth/login?next=${encodeURIComponent(nextUrl)}`
          : '/api/auth/login';
        const data = await postAuthJson(endpoint, { email, password, rememberMe });
        window.location.assign(data.redirectTo || '/tickets');
      } catch (err) {
        if (Array.isArray(err.details) && err.details.length > 0) {
          err.details.forEach((d) => {
            if (d.field === 'email') setFieldError('loginEmail', 'loginEmailError', d.message);
            if (d.field === 'password') setFieldError('loginPassword', 'loginPasswordError', d.message);
          });
        } else {
          showBannerError(err.message || 'Invalid email or password');
        }
        setSubmitting(false, 'Signing in...', 'Sign in');
      }
    });
  }

  // Registration Form
  const registerForm = document.getElementById('registerForm');
  if (registerForm) {
    const nameInput = document.getElementById('registerName');
    const emailInput = document.getElementById('registerEmail');
    const passwordInput = document.getElementById('registerPassword');
    const confirmInput = document.getElementById('registerConfirmPassword');
    const pwMin = Number(registerForm.dataset.passwordMin || 8);
    const pwMax = Number(registerForm.dataset.passwordMax || 128);

    nameInput.addEventListener('input', () => setFieldError('registerName', 'registerNameError', ''));
    emailInput.addEventListener('input', () => setFieldError('registerEmail', 'registerEmailError', ''));
    passwordInput.addEventListener('input', () => setFieldError('registerPassword', 'registerPasswordError', ''));
    confirmInput.addEventListener('input', () => setFieldError('registerConfirmPassword', 'registerConfirmPasswordError', ''));

    registerForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      showBannerError('');
      setFieldError('registerName', 'registerNameError', '');
      setFieldError('registerEmail', 'registerEmailError', '');
      setFieldError('registerPassword', 'registerPasswordError', '');
      setFieldError('registerConfirmPassword', 'registerConfirmPasswordError', '');

      const name = nameInput.value.trim();
      const email = emailInput.value.trim();
      const password = passwordInput.value;
      const confirmPassword = confirmInput.value;

      let valid = true;
      if (name.length < 2) {
        setFieldError('registerName', 'registerNameError', 'Full name must be at least 2 characters');
        valid = false;
      }
      if (!email || !EMAIL_REGEX.test(email)) {
        setFieldError('registerEmail', 'registerEmailError', 'Please provide a valid work email address');
        valid = false;
      }
      if (password.length < pwMin || password.length > pwMax || !PASSWORD_REGEX.test(password)) {
        setFieldError(
          'registerPassword',
          'registerPasswordError',
          `Password must be ${pwMin}–${pwMax} characters and include uppercase, lowercase, and a number`
        );
        valid = false;
      }
      if (confirmPassword !== password) {
        setFieldError('registerConfirmPassword', 'registerConfirmPasswordError', 'Passwords do not match');
        valid = false;
      }
      if (!valid) return;

      setSubmitting(true, 'Creating account...', 'Create account');
      try {
        const data = await postAuthJson('/api/auth/register', {
          name,
          email,
          password,
          confirmPassword,
        });
        window.location.assign(data.redirectTo || '/tickets');
      } catch (err) {
        if (Array.isArray(err.details) && err.details.length > 0) {
          err.details.forEach((d) => {
            if (d.field === 'name') setFieldError('registerName', 'registerNameError', d.message);
            if (d.field === 'email') setFieldError('registerEmail', 'registerEmailError', d.message);
            if (d.field === 'password') setFieldError('registerPassword', 'registerPasswordError', d.message);
            if (d.field === 'confirmPassword') {
              setFieldError('registerConfirmPassword', 'registerConfirmPasswordError', d.message);
            }
          });
        } else {
          showBannerError(err.message || 'Unable to create account');
        }
        setSubmitting(false, 'Creating account...', 'Create account');
      }
    });
  }

  // Activation Form (Technician / Manager one-time onboarding)
  const activateForm = document.getElementById('activateForm');
  if (activateForm) {
    const passwordInput = document.getElementById('activatePassword');
    const confirmInput = document.getElementById('activateConfirmPassword');
    const pwMin = Number(activateForm.dataset.passwordMin || 8);
    const pwMax = Number(activateForm.dataset.passwordMax || 128);

    passwordInput.addEventListener('input', () => setFieldError('activatePassword', 'activatePasswordError', ''));
    confirmInput.addEventListener('input', () => setFieldError('activateConfirmPassword', 'activateConfirmPasswordError', ''));

    activateForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      showBannerError('');
      setFieldError('activatePassword', 'activatePasswordError', '');
      setFieldError('activateConfirmPassword', 'activateConfirmPasswordError', '');

      const token = activateForm.dataset.token;
      const password = passwordInput.value;
      const confirmPassword = confirmInput.value;

      let valid = true;
      if (password.length < pwMin || password.length > pwMax || !PASSWORD_REGEX.test(password)) {
        setFieldError(
          'activatePassword',
          'activatePasswordError',
          `Password must be ${pwMin}–${pwMax} characters and include uppercase, lowercase, and a number`
        );
        valid = false;
      }
      if (confirmPassword !== password) {
        setFieldError('activateConfirmPassword', 'activateConfirmPasswordError', 'Passwords do not match');
        valid = false;
      }
      if (!valid) return;

      setSubmitting(true, 'Activating...', 'Activate & Sign in');
      try {
        const data = await postAuthJson('/api/auth/activate', {
          token,
          password,
          confirmPassword,
        });
        window.location.assign(data.redirectTo || '/tickets');
      } catch (err) {
        if (Array.isArray(err.details) && err.details.length > 0) {
          err.details.forEach((d) => {
            if (d.field === 'password') setFieldError('activatePassword', 'activatePasswordError', d.message);
            if (d.field === 'confirmPassword') {
              setFieldError('activateConfirmPassword', 'activateConfirmPasswordError', d.message);
            }
          });
        } else {
          showBannerError(err.message || 'Unable to activate account');
        }
        setSubmitting(false, 'Activating...', 'Activate & Sign in');
      }
    });
  }
})();

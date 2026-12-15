(function initApiClient() {
  class ApiError extends Error {
    constructor(status, code, message, details) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.code = code;
      this.details = details || null;
    }
  }

  function toastForStatus(status, message) {
    if (typeof window.showToast !== 'function') {
      return;
    }

    if (status === 401) {
      window.showToast(`Session required (401): ${message}`, 'warning');
      return;
    }
    if (status === 403) {
      window.showToast(`Permission denied (403): ${message}`, 'error');
      return;
    }
    if (status === 409) {
      window.showToast(`Action conflict (409): ${message}`, 'warning');
      return;
    }
    if (status >= 500) {
      window.showToast(`Server error (${status}): ${message}`, 'error');
      return;
    }
    window.showToast(message, 'error');
  }

  /**
   * Shared fetch wrapper relying on server-side HTTP-only session cookies,
   * attaching X-CSRF-Token on state-changing requests, and surfacing API errors.
   * @param {string} url - Request path.
   * @param {RequestInit & { silentErrorToast?: boolean, skipAuthRedirect?: boolean }} [options={}]
   * @returns {Promise<any>}
   */
  async function request(url, options = {}) {
    const {
      headers: customHeaders = {},
      body,
      silentErrorToast = false,
      skipAuthRedirect = false,
      ...restOptions
    } = options;

    const method = String(restOptions.method || 'GET').toUpperCase();
    const csrfHeaders = {};
    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
      const csrfToken = typeof window.getCsrfToken === 'function' ? window.getCsrfToken() : '';
      if (csrfToken) {
        csrfHeaders['X-CSRF-Token'] = csrfToken;
      }
    }

    const headers = {
      Accept: 'application/json',
      ...csrfHeaders,
      ...customHeaders,
    };

    let serializedBody = body;
    if (body !== undefined && body !== null && typeof body === 'object' && !(body instanceof FormData)) {
      headers['Content-Type'] = headers['Content-Type'] || 'application/json';
      serializedBody = JSON.stringify(body);
    }

    let response;
    try {
      response = await fetch(url, {
        ...restOptions,
        credentials: 'same-origin',
        headers,
        body: serializedBody,
      });
    } catch {
      const networkErr = new ApiError(0, 'NETWORK_ERROR', 'Network error while reaching the server.');
      if (!silentErrorToast) {
        toastForStatus(500, networkErr.message);
      }
      throw networkErr;
    }

    let payload = null;
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      payload = await response.json().catch(() => null);
    }

    if (!response.ok) {
      const errObj = (payload && payload.error) || {};
      const code = errObj.code || `HTTP_${response.status}`;
      const message = errObj.message || response.statusText || 'Request failed';
      const details = errObj.details || null;

      if (response.status === 401 && !skipAuthRedirect) {
        const nextUrl = encodeURIComponent(window.location.pathname + window.location.search);
        window.location.assign(`/login?next=${nextUrl}`);
        throw new ApiError(response.status, code, message, details);
      }

      if (!silentErrorToast) {
        toastForStatus(response.status, message);
      }

      throw new ApiError(response.status, code, message, details);
    }

    return payload;
  }

  window.api = {
    ApiError,
    request,
    get(url, options = {}) {
      return request(url, { ...options, method: 'GET' });
    },
    post(url, body, options = {}) {
      return request(url, { ...options, method: 'POST', body });
    },
    patch(url, body, options = {}) {
      return request(url, { ...options, method: 'PATCH', body });
    },
  };
})();

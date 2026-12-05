/*
 * PaperThink client RPC layer.
 *
 * POST /paperread/rpc  { method, params }  with x-paperread-token header.
 * Every call resolves with the handler `data` or rejects with an Error carrying
 * `.code` (host error code / NETWORK / TIMEOUT / HTTP_<status>) and `.detail`.
 *
 * Conventions:
 *   PR.api.call(method, params, options)   options: { timeout, signal }
 *   PR.api.report(kind, message, detail)   clientReport helper (never rejects)
 *   PR.api.errText(error)                  user-facing localized message
 *   PR.api.hasToken()                      page token injected by the host
 */
(function () {
  'use strict';

  const ENDPOINT = '/paperread/rpc';
  const DEFAULT_TIMEOUT = 120000;
  const FAST_TIMEOUT = 15000;

  function readToken() {
    try {
      return (typeof window !== 'undefined' && window.__PAPERREAD_TOKEN__) || '';
    } catch (error) {
      return '';
    }
  }

  function makeError(message, code, detail) {
    const error = new Error(message || 'RPC failed');
    error.code = code || 'RPC_FAILED';
    if (detail !== undefined) error.detail = detail;
    return error;
  }

  /**
   * User-facing error text. Keeps host messages for business errors (they are
   * already localized by the host) and maps transport problems to our strings.
   */
  function errText(error) {
    if (!error) return PR.t('error.unknown');
    const code = String(error.code || '');
    if (code === 'FORBIDDEN_ORIGIN' || code === 'TOKEN_MISSING') return PR.t('error.token');
    if (code === 'NETWORK') return PR.t('error.network');
    if (code === 'TIMEOUT') return PR.t('error.timeout');
    if (code === 'NO_METHOD' || code === 'METHOD_NOT_IMPLEMENTED') {
      return PR.t('error.unknown') + ' (' + (error.message || code) + ')';
    }
    if (error.message) return String(error.message);
    return PR.t('error.unknown');
  }

  function call(method, params, options) {
    const opts = options || {};
    const timeout = opts.timeout === undefined ? DEFAULT_TIMEOUT : opts.timeout;
    let timer = 0;
    let timedOut = false;
    let controller = null;
    let signal = opts.signal || null;

    if (typeof AbortController === 'function' && !signal) {
      controller = new AbortController();
      signal = controller.signal;
    }

    const token = readToken();
    const headers = { 'content-type': 'application/json' };
    if (token) headers['x-paperread-token'] = token;

    const fetchPromise = fetch(ENDPOINT, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify({ method: String(method || ''), params: params || {} }),
      signal: signal || undefined,
    });

    const timeoutPromise = new Promise(function (resolve, reject) {
      if (!timeout || timeout < 0) return;
      timer = setTimeout(function () {
        timedOut = true;
        if (controller) {
          try {
            controller.abort();
          } catch (error) {
            /* ignore */
          }
        }
        reject(makeError(PR.t('error.timeout'), 'TIMEOUT'));
      }, timeout);
    });

    return Promise.race([fetchPromise, timeoutPromise])
      .then(function (response) {
        return response.text().then(function (text) {
          let payload = null;
          try {
            payload = text ? JSON.parse(text) : null;
          } catch (error) {
            throw makeError('响应不是合法 JSON (HTTP ' + response.status + ')', 'BAD_RESPONSE', { status: response.status });
          }
          if (!payload || payload.ok !== true) {
            const hostError = (payload && payload.error) || {};
            throw makeError(
              hostError.message || 'HTTP ' + response.status,
              hostError.code || 'HTTP_' + response.status,
              hostError.detail,
            );
          }
          return payload.data;
        });
      })
      .catch(function (error) {
        if (timedOut) throw makeError(PR.t('error.timeout'), 'TIMEOUT');
        if (error && error.code) throw error;
        if (error && (error.name === 'AbortError' || error.name === 'TypeError')) {
          throw makeError(error && error.message ? error.message : PR.t('error.network'), 'NETWORK');
        }
        throw makeError(String((error && error.message) || error), 'NETWORK');
      })
      .then(
        function (data) {
          if (timer) clearTimeout(timer);
          return data;
        },
        function (error) {
          if (timer) clearTimeout(timer);
          throw error;
        },
      );
  }

  PR.api = {
    endpoint: ENDPOINT,
    DEFAULT_TIMEOUT: DEFAULT_TIMEOUT,
    FAST_TIMEOUT: FAST_TIMEOUT,
    token: readToken,
    hasToken: function () {
      return !!readToken();
    },
    call: call,
    /** Short-timeout variant for interactive probes (settings, ping). */
    fast: function (method, params) {
      return call(method, params, { timeout: FAST_TIMEOUT });
    },
    errText: errText,
    /** clientReport convenience; swallows transport errors. */
    report: function (kind, message, detail) {
      return call('clientReport', { kind: kind, message: message, detail: detail || null }, { timeout: FAST_TIMEOUT }).catch(
        function () {
          return { ok: false };
        },
      );
    },
    ping: function () {
      return call('ping', {}, { timeout: FAST_TIMEOUT });
    },
  };
})();

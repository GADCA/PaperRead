/*
 * PaperThink standalone client bootstrap (runs last, filename order).
 *
 * - manages persisted light / dark theme (`paperread.theme` + body[data-ds-dark-theme])
 * - manages persisted UI language (`paperread.lang`)
 * - mounts `PR.RootApp` into the page's `#root` element using React 18 createRoot
 * - kicks off the mount clientReport and host ping diagnostics
 */
(function () {
  'use strict';

  const KATEX_CSS = '/paperread/assets/katex/katex.min.css';
  const THEME_KEY = 'paperread.theme';
  const DARK_VARIANT_KEY = 'paperread.darkVariant';
  const LANG_KEY = 'paperread.lang';

  PR.katexCssHref = function () {
    return KATEX_CSS;
  };

  function detectInitialTheme() {
    try {
      const saved = window.localStorage.getItem(THEME_KEY);
      if (saved === 'dark' || saved === 'light' || saved === 'comfort') return saved;
    } catch (error) {
      /* ignore */
    }
    try {
      if (typeof document !== 'undefined' && document.body && document.body.hasAttribute('data-ds-dark-theme')) {
        return 'dark';
      }
      if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        return 'dark';
      }
    } catch (error) {
      /* ignore */
    }
    return 'light';
  }

  function applyThemeDom(theme) {
    const dark = theme === 'dark' || theme === 'comfort';
    try {
      if (typeof document !== 'undefined') {
        if (document.documentElement) {
          if (dark) document.documentElement.setAttribute('data-theme', 'dark');
          else document.documentElement.removeAttribute('data-theme');
        }
        if (document.body) {
          if (dark) document.body.setAttribute('data-ds-dark-theme', 'true');
          else document.body.removeAttribute('data-ds-dark-theme');
        }
      }
    } catch (error) {
      /* ignore */
    }
    return dark ? theme : 'light';
  }

  PR.theme = {
    get: function () {
      return detectInitialTheme();
    },
    set: function (theme) {
      const normalized = theme === 'comfort' ? 'comfort' : theme === 'dark' ? 'dark' : 'light';
      applyThemeDom(normalized);
      try {
        window.localStorage.setItem(THEME_KEY, normalized);
        if (normalized !== 'light') window.localStorage.setItem(DARK_VARIANT_KEY, normalized);
      } catch (error) {
        /* ignore */
      }
      const store = PR._store;
      if (store) store.setState({ theme: normalized });
      return normalized;
    },
    toggle: function () {
      const current = PR._store ? PR._store.getSnapshot().theme : detectInitialTheme();
      if (current !== 'light') return PR.theme.set('light');
      let resume = 'dark';
      try {
        if (window.localStorage.getItem(DARK_VARIANT_KEY) === 'comfort') resume = 'comfort';
      } catch {
        /* Storage is optional. */
      }
      return PR.theme.set(resume);
    },
  };

  function initLanguage() {
    try {
      const saved = window.localStorage.getItem(LANG_KEY);
      if (saved === 'zh' || saved === 'en') {
        PR.setLang(saved);
        return;
      }
    } catch (error) {
      /* ignore */
    }
    PR.setLang('zh');
  }

  PR.setUiLang = function (lang) {
    const next = String(lang || '').toLowerCase().startsWith('en') ? 'en' : 'zh';
    PR.setLang(next);
    try {
      window.localStorage.setItem(LANG_KEY, next);
    } catch (error) {
      /* ignore */
    }
    const store = PR.getStore();
    const state = store.getSnapshot();
    store.setState({ localeRevision: (state.localeRevision || 0) + 1 });
    return next;
  };

  /** Root component: the whole page wrapped in the crash boundary. */
  PR.RootApp = function RootApp() {
    return h(PR.ErrorBoundary, null, h(PR.LayoutApp));
  };

  /** Mount the standalone PaperThink web application into a DOM element. */
  PR.mount = function (container, ReactDOMLib) {
    initLanguage();
    const initialTheme = applyThemeDom(detectInitialTheme());
    const store = PR.getStore();
    store.setState({ theme: initialTheme });

    const App = PR.RootApp || PR.LayoutApp;
    let reactRoot = null;
    if (container && ReactDOMLib) {
      PR.motion.flushScreen = ReactDOMLib.flushSync;
      if (typeof ReactDOMLib.createRoot === 'function') {
        reactRoot = ReactDOMLib.createRoot(container);
        reactRoot.render(h(App));
      } else if (typeof ReactDOMLib.render === 'function') {
        ReactDOMLib.render(h(App), container);
      }
    }

    PR.api
      .report('mounted', 'paperread-standalone-ui', {
        version: PR.version,
        standalone: true,
        hasToken: PR.api.hasToken(),
        locale: PR.lang,
        theme: initialTheme,
        features: PR.featureList().map(function (feature) {
          return feature.id;
        }),
      })
      .catch(PR.util.noop);

    PR.api
      .ping()
      .then(function (info) {
        if (!info || !info.ok) {
          PR.reportClient('error', 'ping-unexpected', { info: info || null });
        }
      })
      .catch(function (error) {
        PR.reportClient('error', 'ping-failed', { message: PR.api.errText(error), code: error && error.code });
      });

    return function unmount() {
      try {
        if (reactRoot && typeof reactRoot.unmount === 'function') reactRoot.unmount();
        else if (container && ReactDOMLib && typeof ReactDOMLib.unmountComponentAtNode === 'function') {
          ReactDOMLib.unmountComponentAtNode(container);
        }
      } catch (error) {
        /* ignore */
      }
    };
  };
})();

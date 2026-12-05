/*
 * PaperThink client core — loaded first (filename order).
 *
 * Owns the shared `PR` infrastructure that every other client module relies on:
 *   PR.dict / PR.t / PR.setLang      minimal i18n engine (dictionary content: i18n.js)
 *   PR.util                          tiny dependency-free helpers
 *   PR.features / PR.hooks           feature extension registry (see 40-layout.js header)
 *   PR.svc(name)                     cordis service access that also works before inject
 *   PR.warn / PR.reportClient        diagnostics helpers
 *
 * No React component is defined here and nothing runs at load time that touches
 * the DOM or the network. `PR.dict` is created eagerly (empty) so that dictionary
 * files with a name earlier than i18n.js can always Object.assign into it.
 */
(function () {
  'use strict';

  /* ---------------------------------------------------------------- i18n core */

  PR.dict = PR.dict || { zh: {}, en: {} };
  PR.dict.zh = PR.dict.zh || {};
  PR.dict.en = PR.dict.en || {};
  PR.lang = PR.lang || 'zh';
  PR.supportedLangs = ['zh', 'en'];

  /** Map a locale id (zh, zh-CN, en-US, ...) onto one of our dictionary keys. */
  PR.normalizeLang = function (id) {
    const raw = String(id == null ? '' : id).toLowerCase();
    if (!raw) return null;
    if (raw.indexOf('zh') === 0) return 'zh';
    if (raw.indexOf('en') === 0) return 'en';
    if (PR.dict[raw]) return raw;
    return null;
  };

  /** Switch the dictionary language used by PR.t (does not touch the host locale). */
  PR.setLang = function (id) {
    const normalized = PR.normalizeLang(id);
    if (normalized) PR.lang = normalized;
    return PR.lang;
  };

  /**
   * Translate one dictionary key. Falls back to Chinese and finally to the key
   * itself, so a missing English string never renders blank.
   * @param {string} key
   * @param {object} [params] values for `{name}` placeholders
   */
  PR.t = function (key, params) {
    if (key == null) return '';
    const lang = PR.dict[PR.lang] ? PR.lang : 'zh';
    const table = PR.dict[lang] || {};
    let value = table[key];
    if (value === undefined && lang !== 'zh') value = (PR.dict.zh || {})[key];
    if (value === undefined) return String(key);
    if (params && typeof value === 'string') {
      value = value.replace(/\{(\w+)\}/g, function (match, name) {
        return params[name] !== undefined && params[name] !== null ? String(params[name]) : match;
      });
    }
    return value;
  };

  /**
   * Merge extra strings (used by feature modules, e.g. 05-i18n-features.js).
   * The host locale registration keeps references to PR.dict.zh / PR.dict.en, so
   * late merges are visible without re-registering.
   */
  PR.registerLocaleDict = function (zh, en) {
    if (zh) Object.assign(PR.dict.zh, zh);
    if (en) Object.assign(PR.dict.en, en);
    return PR.dict;
  };

  /* ------------------------------------------------------------------ helpers */

  PR.util = {
    noop: function () {},

    /** Join truthy class names. */
    cls: function () {
      const out = [];
      for (let i = 0; i < arguments.length; i++) {
        const arg = arguments[i];
        if (!arg) continue;
        if (Array.isArray(arg)) {
          const inner = arg.filter(Boolean).join(' ');
          if (inner) out.push(inner);
        } else {
          out.push(String(arg));
        }
      }
      return out.join(' ').trim();
    },

    shallowEqual: function (a, b) {
      if (a === b) return true;
      if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
      const ka = Object.keys(a);
      const kb = Object.keys(b);
      if (ka.length !== kb.length) return false;
      for (let i = 0; i < ka.length; i++) {
        if (a[ka[i]] !== b[ka[i]]) return false;
      }
      return true;
    },

    debounce: function (fn, wait) {
      let timer = 0;
      const debounced = function () {
        const args = arguments;
        const self = this;
        if (timer) clearTimeout(timer);
        timer = setTimeout(function () {
          timer = 0;
          fn.apply(self, args);
        }, wait || 120);
      };
      debounced.cancel = function () {
        if (timer) clearTimeout(timer);
        timer = 0;
      };
      return debounced;
    },

    /** Run at most once per animation frame; extra calls are coalesced. */
    rafThrottle: function (fn) {
      let queued = false;
      let lastArgs = null;
      return function () {
        lastArgs = arguments;
        if (queued) return;
        queued = true;
        requestAnimationFrame(function () {
          queued = false;
          fn.apply(null, lastArgs || []);
        });
      };
    },

    escapeRegExp: function (text) {
      return String(text == null ? '' : text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    },

    uid: function (prefix) {
      PR._uid = (PR._uid || 0) + 1;
      return String(prefix || 'u') + PR._uid;
    },

    clamp: function (value, min, max) {
      const n = Number(value);
      if (!isFinite(n)) return min;
      return n < min ? min : n > max ? max : n;
    },

    toInt: function (value, fallback) {
      const n = parseInt(value, 10);
      return isFinite(n) ? n : fallback || 0;
    },

    /** Last path segment for both `C:\a\b` and `/a/b`. */
    baseName: function (path) {
      const text = String(path == null ? '' : path);
      const parts = text.split(/[\\/]+/).filter(Boolean);
      return parts.length ? parts[parts.length - 1] : text;
    },

    stripExt: function (name) {
      return String(name == null ? '' : name).replace(/\.[a-z0-9]+$/i, '');
    },

    truncate: function (text, max) {
      const value = String(text == null ? '' : text);
      if (!max || value.length <= max) return value;
      return value.slice(0, max - 1) + '…';
    },

    /** Flatten Inline[]/children to plain text (tooltips, footnote content, ...). */
    plainText: function (runs) {
      if (runs == null) return '';
      if (typeof runs === 'string') return runs;
      if (!Array.isArray(runs)) {
        if (runs.v !== undefined) return String(runs.v);
        if (runs.text !== undefined) return String(runs.text);
        if (runs.tex !== undefined) return String(runs.tex);
        if (runs.children) return PR.util.plainText(runs.children);
        return '';
      }
      let out = '';
      for (let i = 0; i < runs.length; i++) {
        const node = runs[i];
        if (!node) continue;
        if (node.v !== undefined && node.k !== 'math') out += String(node.v);
        else if (node.text !== undefined) out += String(node.text);
        else if (node.children) out += PR.util.plainText(node.children);
      }
      return out;
    },

    /** Pre-order list of sections: [{ section, depth }]. */
    flattenSections: function (sections) {
      const out = [];
      function walk(list, depth) {
        if (!Array.isArray(list)) return;
        for (let i = 0; i < list.length; i++) {
          const section = list[i];
          if (!section) continue;
          out.push({ section: section, depth: depth });
          walk(section.children, depth + 1);
        }
      }
      walk(sections, 0);
      return out;
    },

    /**
     * Index a Doc once: every block (including theorem/list children and the
     * abstract/front matter) mapped to its owning section id, plus block order.
     * Cached per doc object with a WeakMap.
     */
    docIndex: function (doc) {
      if (!doc) return { blockSection: {}, sectionBlocks: {}, blocks: [] };
      if (typeof WeakMap === 'function') {
        PR._docIndexCache = PR._docIndexCache || new WeakMap();
        const hit = PR._docIndexCache.get(doc);
        if (hit) return hit;
      }
      const blockSection = {};
      const sectionBlocks = {};
      const blocks = [];
      function addBlock(block, sectionId) {
        if (!block || !block.id) return;
        blocks.push(block);
        blockSection[block.id] = sectionId;
        if (!sectionBlocks[sectionId]) sectionBlocks[sectionId] = [];
        sectionBlocks[sectionId].push(block.id);
        if (block.t === 'theorem' && Array.isArray(block.blocks)) {
          block.blocks.forEach(function (child) {
            addBlock(child, sectionId);
          });
        }
        if (block.t === 'list' && Array.isArray(block.items)) {
          block.items.forEach(function (item) {
            if (item && Array.isArray(item.blocks)) {
              item.blocks.forEach(function (child) {
                addBlock(child, sectionId);
              });
            }
          });
        }
      }
      if (doc.meta && doc.meta.abstract && Array.isArray(doc.meta.abstract.blocks)) {
        doc.meta.abstract.blocks.forEach(function (block) {
          addBlock(block, '__root');
        });
      }
      (doc.rootBlocks || []).forEach(function (block) {
        addBlock(block, '__root');
      });
      (doc.sections || []).forEach(function walkSection(section) {
        if (!section) return;
        (section.blocks || []).forEach(function (block) {
          addBlock(block, section.id);
        });
        (section.children || []).forEach(walkSection);
      });
      const index = { blockSection: blockSection, sectionBlocks: sectionBlocks, blocks: blocks };
      if (typeof WeakMap === 'function') PR._docIndexCache.set(doc, index);
      return index;
    },

    /**
     * Split a translation string into text pieces and placeholder tokens.
     * `⟦M0⟧`, `⟦R1⟧`, `⟦C2⟧`, `⟦I3⟧` are the model's inline placeholders.
     */
    splitPlaceholders: function (text) {
      const value = String(text == null ? '' : text);
      const out = [];
      const re = /⟦([MRCI])(\d+)⟧/g;
      let last = 0;
      let match;
      while ((match = re.exec(value))) {
        if (match.index > last) out.push({ type: 'text', value: value.slice(last, match.index) });
        out.push({ type: 'ph', marker: match[0], letter: match[1], num: parseInt(match[2], 10) });
        last = match.index + match[0].length;
      }
      if (last < value.length) out.push({ type: 'text', value: value.slice(last) });
      return out;
    },
  };

  /* ------------------------------------------------------- feature registry ---
   * The extension contract is documented in the header of 40-layout.js. These
   * helpers stay here because they must exist before every module (including
   * feature modules 05/80-84) is evaluated in filename order.
   */
  PR.features = PR.features || {};
  PR.hooks = PR.hooks || {};

  /** Ordered array of registered feature objects (registration order, `order` respected). */
  PR.featureList = function () {
    const ids = Object.keys(PR.features || {});
    ids.sort(function (a, b) {
      const fa = PR.features[a] || {};
      const fb = PR.features[b] || {};
      const oa = typeof fa.order === 'number' ? fa.order : 1000;
      const ob = typeof fb.order === 'number' ? fb.order : 1000;
      if (oa !== ob) return oa - ob;
      return 0; /* stable sort keeps insertion order */
    });
    return ids.map(function (id) {
      const feature = PR.features[id] || {};
      if (!feature.id) feature.id = id;
      return feature;
    });
  };

  /** True when a feature with one of the given ids is registered. */
  PR.hasFeature = function (ids) {
    const list = Array.isArray(ids) ? ids : [ids];
    return PR.featureList().some(function (feature) {
      return list.indexOf(feature.id) >= 0;
    });
  };

  function wrapHookNode(node, key) {
    if (node === null || node === undefined || node === false || node === true) return null;
    return h(React.Fragment, { key: key }, node);
  }

  /**
   * Collect React nodes contributed by every feature hook of the given name.
   * Hook signature: hooks[name](...args, fctx). Direct PR.hooks[name] runs first.
   * Exceptions in one feature never break the page.
   */
  PR.renderHookNodes = function (name, fctx, args) {
    const nodes = [];
    const callArgs = (args || []).concat([fctx]);
    const direct = PR.hooks && PR.hooks[name];
    if (typeof direct === 'function') {
      try {
        nodes.push(wrapHookNode(direct.apply(null, callArgs), 'hook:' + name));
      } catch (error) {
        PR.warn('PR.hooks.' + name + ' failed', error);
      }
    }
    PR.featureList().forEach(function (feature, index) {
      const hook = feature && feature.hooks && feature.hooks[name];
      if (typeof hook !== 'function') return;
      /* Some feature modules also install the same function on PR.hooks for
       * convenience; do not render the contribution twice. */
      if (hook === direct) return;
      try {
        nodes.push(wrapHookNode(hook.apply(null, callArgs), feature.id + ':' + name + ':' + index));
      } catch (error) {
        PR.warn('feature ' + feature.id + ' hook ' + name + ' failed', error);
      }
    });
    return nodes.filter(Boolean);
  };

  /**
   * First non-undefined result among PR.hooks[name] and feature hooks.
   * Used for "provide a value/override" hooks such as buildZhRuns.
   */
  PR.callHook = function (name, fctx, args) {
    const callArgs = (args || []).concat([fctx]);
    const direct = PR.hooks && PR.hooks[name];
    if (typeof direct === 'function') {
      try {
        const value = direct.apply(null, callArgs);
        if (value !== undefined) return value;
      } catch (error) {
        PR.warn('PR.hooks.' + name + ' failed', error);
      }
    }
    const list = PR.featureList();
    for (let i = 0; i < list.length; i++) {
      const feature = list[i];
      const hook = feature && feature.hooks && feature.hooks[name];
      if (typeof hook !== 'function') continue;
      try {
        const value = hook.apply(null, callArgs);
        if (value !== undefined) return value;
      } catch (error) {
        PR.warn('feature ' + feature.id + ' hook ' + name + ' failed', error);
      }
    }
    return undefined;
  };

  /** Fire-and-forget notification hook for all features (never throws). */
  PR.runHook = function (name, fctx, args) {
    const callArgs = (args || []).concat([fctx]);
    const direct = PR.hooks && PR.hooks[name];
    if (typeof direct === 'function') {
      try {
        direct.apply(null, callArgs);
      } catch (error) {
        PR.warn('PR.hooks.' + name + ' failed', error);
      }
    }
    PR.featureList().forEach(function (feature) {
      const hook = feature && feature.hooks && feature.hooks[name];
      if (typeof hook !== 'function') return;
      try {
        hook.apply(null, callArgs);
      } catch (error) {
        PR.warn('feature ' + feature.id + ' hook ' + name + ' failed', error);
      }
    });
  };

  /* ------------------------------------------------------------ service access */

  /**
   * Resolve an optional cordis client service. Uses the injected property when
   * available and falls back to `ctx.reflect.get(name)` so the page keeps working
   * before/without a matching inject declaration.
   */
  PR.svc = function (name) {
    const ctx = PR.ctx;
    if (!ctx) return null;
    try {
      const direct = ctx[name];
      if (direct) return direct;
    } catch (error) {
      /* service not injected: fall through to reflect */
    }
    try {
      if (ctx.reflect && typeof ctx.reflect.get === 'function') {
        const value = ctx.reflect.get(name);
        if (value) return value;
      }
    } catch (error) {
      /* no provider yet */
    }
    return null;
  };

  PR.warn = function () {
    try {
      const args = ['[paperread]'].concat(Array.prototype.slice.call(arguments));
      console.warn.apply(console, args);
    } catch (error) {
      /* console is best effort */
    }
  };

  /** Report a client-side diagnostic to the host (best effort, never throws). */
  PR.reportClient = function (kind, message, detail) {
    try {
      if (!PR.api || typeof PR.api.report !== 'function') return;
      const promise = PR.api.report(kind, message, detail);
      if (promise && typeof promise.catch === 'function') promise.catch(PR.util.noop);
    } catch (error) {
      /* diagnostics are best effort */
    }
  };

  PR.escapeHtml = function (text) {
    return String(text == null ? '' : text).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  };
})();

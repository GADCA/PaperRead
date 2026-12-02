/*
 * PaperRead application store + actions + persistence.
 *
 * A tiny external store (subscribe / getSnapshot / setState with shallow merge)
 * consumed through React.useSyncExternalStore. Persisted in localStorage:
 *   paperread.prefs        UI preferences (see DEFAULT_PREFS)
 *   paperread.lastProject  absolute path of the last opened project folder
 *
 * Feature modules may put their own data in `translation`, `diff`, `settings`
 * and `selection`, and may extend the shared `actions` object at init time.
 * The extension contract lives in the header comment of 40-layout.js.
 */
(function () {
  'use strict';

  const PREFS_KEY = 'paperread.prefs';
  const LAST_PROJECT_KEY = 'paperread.lastProject';
  const RECENT_PROJECTS_KEY = 'paperread.recentProjects';
  const PROJECT_ALIASES_KEY = 'paperread.projectAliases';
  const MAX_RECENT_PROJECTS = 6;

  const DEFAULT_PREFS = {
    showZh: true, /* render the translated paragraph under each EN paragraph */
    showSentences: true, /* wrap EN text in sentence spans (hover alignment) */
    onlyChanges: false, /* diff mode: collapse unchanged blocks */
    tocCollapsed: false, /* hide the outline column */
    gutter: true, /* annotation gutter buttons */
    serif: true, /* serif reading font */
    /* round 2: layout / readability */
    readerFontSize: 16, /* px, 12–24 — unified EN+ZH reading size */
    tocWidth: 300, /* px, 220–520 */
    rightWidth: 360, /* px, 240–560 — reserved for the feature right panel */
    focusMode: false, /* outline click narrows the reader to that section */
    hideDeleted: false, /* diff mode: accepted view (no deleted words/sentences) */
    /* round 3: two font tiers — uiFontSize drives toolbars/outline/panels/chat */
    uiFontSize: 14, /* px, 12–18 */
  };

  const PREF_RANGES = {
    readerFontSize: [12, 24],
    uiFontSize: [12, 18],
    tocWidth: [220, 520],
    rightWidth: [240, 560],
  };

  function readJSON(key) {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      return null;
    }
  }

  function writeJSON(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      /* storage may be unavailable; preferences just do not persist */
    }
  }

  PR.DEFAULT_PREFS = DEFAULT_PREFS;

  PR.PREF_RANGES = PREF_RANGES;

  PR.clampPref = function (key, value) {
    const range = PREF_RANGES[key];
    if (!range) return value;
    const number = Number(value);
    if (!isFinite(number)) return DEFAULT_PREFS[key];
    return Math.round(Math.min(range[1], Math.max(range[0], number)));
  };

  PR.loadPrefs = function () {
    const stored = readJSON(PREFS_KEY);
    const prefs = Object.assign({}, DEFAULT_PREFS);
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      Object.keys(stored).forEach(function (key) {
        if (stored[key] === undefined) return;
        const fallback = DEFAULT_PREFS[key];
        if (typeof fallback === 'boolean') {
          prefs[key] = !!stored[key];
        } else if (typeof fallback === 'number') {
          prefs[key] = PR.clampPref(key, stored[key]);
        } else {
          /* feature-owned keys keep their value */
          prefs[key] = stored[key];
        }
      });
    }
    /* feature-owned defaults (see 05-i18n-features.js fx.prefDefaults) */
    if (prefs.selectionTranslate === undefined) prefs.selectionTranslate = true;
    if (prefs.autoTranslate === undefined) prefs.autoTranslate = true;
    return prefs;
  };

  PR.savePrefs = function (prefs) {
    writeJSON(PREFS_KEY, prefs || {});
  };

  PR.getLastProject = function () {
    try {
      const value = window.localStorage.getItem(LAST_PROJECT_KEY);
      return value == null ? '' : String(value);
    } catch (error) {
      return '';
    }
  };

  PR.getRecentProjects = function () {
    const stored = readJSON(RECENT_PROJECTS_KEY);
    const list = Array.isArray(stored)
      ? stored.filter(function (item) {
          return typeof item === 'string' && item.trim();
        })
      : [];
    const last = PR.getLastProject();
    if (last && list.indexOf(last) < 0) list.unshift(last);
    return list.slice(0, MAX_RECENT_PROJECTS);
  };

  PR.projectPathKey = function (p) {
    return String(p || '')
      .trim()
      .replace(/^["']|["']$/g, '')
      .replace(/[\\/]+/g, '/')
      .replace(/\/+$/, '')
      .toLowerCase();
  };

  PR.getProjectAliases = function () {
    const stored = readJSON(PROJECT_ALIASES_KEY);
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {};
    const out = {};
    Object.keys(stored).forEach(function (k) {
      const val = typeof stored[k] === 'string' ? stored[k].trim() : '';
      const nk = PR.projectPathKey(k);
      if (nk && val) out[nk] = val.slice(0, 80);
    });
    return out;
  };

  PR.lookupProjectAlias = function (aliases, path) {
    if (!aliases || !path) return '';
    const direct = aliases[path];
    if (typeof direct === 'string' && direct.trim()) return direct.trim();
    const nk = PR.projectPathKey(path);
    const byKey = nk ? aliases[nk] : '';
    return typeof byKey === 'string' && byKey.trim() ? byKey.trim() : '';
  };

  PR.setProjectAlias = function (path, alias) {
    const nk = PR.projectPathKey(path);
    if (!nk) return PR.getProjectAliases();
    const map = PR.getProjectAliases();
    const cleanAlias = String(alias == null ? '' : alias).trim().slice(0, 80);
    if (cleanAlias) map[nk] = cleanAlias;
    else delete map[nk];
    writeJSON(PROJECT_ALIASES_KEY, map);
    return map;
  };

  PR.removeRecentProject = function (path) {
    const cleanPath = String(path || '').trim();
    if (!cleanPath) return PR.getRecentProjects();
    const next = PR.getRecentProjects().filter(function (item) {
      return item !== cleanPath;
    });
    writeJSON(RECENT_PROJECTS_KEY, next);
    try {
      if (PR.getLastProject() === cleanPath) {
        if (next.length) window.localStorage.setItem(LAST_PROJECT_KEY, next[0]);
        else window.localStorage.removeItem(LAST_PROJECT_KEY);
      }
    } catch (error) {
      /* ignore */
    }
    return next;
  };

  PR.setLastProject = function (path) {
    try {
      const clean = String(path || '').trim();
      if (!clean) return;
      window.localStorage.setItem(LAST_PROJECT_KEY, clean);
      const next = [clean].concat(
        PR.getRecentProjects().filter(function (item) {
          return item !== clean;
        }),
      );
      writeJSON(RECENT_PROJECTS_KEY, next.slice(0, MAX_RECENT_PROJECTS));
    } catch (error) {
      /* non-persistent session is still usable */
    }
  };

  /* ---------------------------------------------- content-aware re-anchoring */

  let _anchorCacheDoc = null;
  let _anchorCacheIndex = null;

  function normForAnchor(str) {
    return String(str || '')
      .replace(/\\(?:[cC]ite[a-zA-Z*]*|parencite|textcite|footcite|autocite|eqref|ref|autoref|cref|Cref|label)(?:\[[^\]]*\]){0,2}\{[^}]*\}/g, ' ')
      .replace(/\\(?:IEEEPARstart|PARstart|lettrine)\{([^{}]*)\}\{([^{}]*)\}/g, '$1$2')
      .replace(/\\(?:emph|textit|textbf|texttt|textrm|mathrm|text|underline)\{([^{}]*)\}/g, '$1')
      .replace(/\$\$[\s\S]*?\$\$/g, ' ')
      .replace(/\$[^$\n]*\$/g, ' ')
      .replace(/\\[A-Za-z]+\*?/g, ' ')
      .replace(/⟦[MRCI]\d+⟧/g, ' ')
      .replace(/\[[\d,\s–—-]+\]/g, ' ')
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function anchorWordList(norm) {
    if (!norm) return [];
    const parts = norm.split(' ');
    const seen = Object.create(null);
    const out = [];
    for (let i = 0; i < parts.length; i++) {
      const w = parts[i];
      if (!w || seen[w]) continue;
      seen[w] = true;
      out.push(w);
    }
    return out;
  }

  function runsPlainForAnchor(runs) {
    if (!Array.isArray(runs)) return '';
    const out = [];
    for (let i = 0; i < runs.length; i++) {
      const node = runs[i];
      if (!node) continue;
      if (typeof node === 'string') {
        out.push(node);
        continue;
      }
      if (node.k === 'text' || node.k === 'raw') {
        if (node.v != null) out.push(String(node.v));
      } else if (node.k === 'cite' || node.k === 'ref' || node.k === 'math') {
        out.push(' ');
      } else if (Array.isArray(node.children)) {
        out.push(runsPlainForAnchor(node.children));
      }
    }
    return out.join('');
  }

  function indexDocForAnchoring(doc) {
    if (!doc || typeof doc !== 'object') return null;
    if (_anchorCacheDoc === doc && _anchorCacheIndex) return _anchorCacheIndex;

    const blocksById = Object.create(null);
    const allBlocks = [];
    const sentsBySid = Object.create(null);
    const sentsByBlock = Object.create(null);
    const allSents = [];

    function addSentence(blockId, sid, rawText, line, sectionPath) {
      if (!sid) return;
      const normText = normForAnchor(rawText);
      const entry = {
        sid: sid,
        blockId: blockId,
        line: Number(line) || 0,
        sectionPath: sectionPath.slice(),
        normText: normText,
        words: anchorWordList(normText),
      };
      sentsBySid[sid] = entry;
      if (!sentsByBlock[blockId]) sentsByBlock[blockId] = [];
      sentsByBlock[blockId].push(entry);
      allSents.push(entry);
    }

    function collectGroupSentences(blockId, runs, sentences, sidFn, line, sectionPath, blockTexts) {
      const r = Array.isArray(runs) ? runs : [];
      const s = Array.isArray(sentences) ? sentences : [];
      if (s.length) {
        for (let i = 0; i < s.length; i++) {
          const sent = s[i];
          if (!sent) continue;
          const r0 = Math.max(0, Number(sent.r0) || 0);
          const r1 = sent.r1 == null ? r0 : Number(sent.r1);
          const sliceText = r.length ? runsPlainForAnchor(r.slice(r0, r1 + 1)) : '';
          const text = sliceText.trim() ? sliceText : String(sent.text || '');
          blockTexts.push(text);
          addSentence(blockId, sidFn(sent), text, line, sectionPath);
        }
      } else if (r.length) {
        blockTexts.push(runsPlainForAnchor(r));
      }
    }

    function walkBlocks(blocks, sectionPath) {
      if (!Array.isArray(blocks)) return;
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        if (!b || typeof b !== 'object') continue;
        const bid = b.id ? String(b.id) : '';
        const line = Number(b.line) || 0;
        const blockTexts = [];

        if (b.t === 'theorem' && Array.isArray(b.blocks)) {
          walkBlocks(b.blocks, sectionPath);
        }
        if (bid) {
          if (b.t === 'list' && Array.isArray(b.items)) {
            for (let li = 0; li < b.items.length; li++) {
              const item = b.items[li];
              if (!item) continue;
              collectGroupSentences(
                bid,
                item.runs,
                item.sentences,
                function (sent) {
                  return bid + ':' + li + ':' + sent.i;
                },
                line,
                sectionPath,
                blockTexts,
              );
            }
          } else if (b.t === 'algorithm' && Array.isArray(b.steps)) {
            for (let si = 0; si < b.steps.length; si++) {
              const step = b.steps[si];
              if (!step) continue;
              collectGroupSentences(
                bid,
                step.runs,
                step.sentences,
                function (sent) {
                  return bid + ':' + si + ':' + sent.i;
                },
                line,
                sectionPath,
                blockTexts,
              );
            }
          } else if (b.t === 'figure' || b.t === 'table') {
            collectGroupSentences(
              bid,
              b.captionRuns,
              b.captionSentences,
              function (sent) {
                return bid + ':cap:' + sent.i;
              },
              line,
              sectionPath,
              blockTexts,
            );
          } else if (Array.isArray(b.runs) || Array.isArray(b.sentences)) {
            collectGroupSentences(
              bid,
              b.runs,
              b.sentences,
              function (sent) {
                return bid + ':' + sent.i;
              },
              line,
              sectionPath,
              blockTexts,
            );
          }
          const fullText = blockTexts.join(' ');
          const normText = normForAnchor(fullText);
          const bEntry = {
            id: bid,
            line: line,
            sectionPath: sectionPath.slice(),
            normText: normText,
            words: anchorWordList(normText),
          };
          blocksById[bid] = bEntry;
          allBlocks.push(bEntry);
        }
      }
    }

    function walkSections(sections, parentPath) {
      if (!Array.isArray(sections)) return;
      for (let i = 0; i < sections.length; i++) {
        const sec = sections[i];
        if (!sec || typeof sec !== 'object') continue;
        const label = ((sec.number ? String(sec.number) + ' ' : '') + (sec.title ? String(sec.title) : '')).trim();
        const nextPath = label ? parentPath.concat([label]) : parentPath.slice();
        walkBlocks(sec.blocks, nextPath);
        walkSections(sec.children, nextPath);
      }
    }

    if (doc.meta && doc.meta.abstract && Array.isArray(doc.meta.abstract.blocks)) {
      walkBlocks(doc.meta.abstract.blocks, ['Abstract']);
    }
    if (doc.abstract && Array.isArray(doc.abstract.blocks)) {
      walkBlocks(doc.abstract.blocks, ['Abstract']);
    }
    walkBlocks(doc.rootBlocks, []);
    walkSections(doc.sections, []);

    const index = {
      blocksById: blocksById,
      allBlocks: allBlocks,
      sentsBySid: sentsBySid,
      sentsByBlock: sentsByBlock,
      allSents: allSents,
    };
    _anchorCacheDoc = doc;
    _anchorCacheIndex = index;
    return index;
  }

  function anchorSimilarity(candNorm, candWords, targetNorm, targetWords) {
    if (!candNorm || !targetNorm) return 0;
    if (candNorm === targetNorm) return 1;
    const minLen = Math.min(candNorm.length, targetNorm.length);
    const maxLen = Math.max(candNorm.length, targetNorm.length);
    if (minLen >= 18 && (targetNorm.indexOf(candNorm) >= 0 || candNorm.indexOf(targetNorm) >= 0)) {
      return 0.85 + 0.14 * (minLen / Math.max(1, maxLen));
    }
    if (!candWords.length || !targetWords.length) return 0;
    const targetSet = Object.create(null);
    for (let i = 0; i < targetWords.length; i++) targetSet[targetWords[i]] = true;
    let common = 0;
    for (let j = 0; j < candWords.length; j++) {
      if (targetSet[candWords[j]]) common += 1;
    }
    if (!common) return 0;
    const dice = (2 * common) / (candWords.length + targetWords.length);
    const containment = common / Math.max(1, Math.min(candWords.length, targetWords.length));
    return 0.62 * dice + 0.38 * containment;
  }

  function lineProximityBonus(candidateLine, origLine) {
    const a = Number(candidateLine) || 0;
    const b = Number(origLine) || 0;
    if (!a || !b) return 0;
    const dist = Math.abs(a - b);
    if (dist === 0) return 0.03;
    if (dist <= 30) return 0.025 * (1 - dist / 30);
    if (dist <= 150) return 0.01 * (1 - dist / 150);
    return 0;
  }

  function candidateTextsForAnnotation(ann) {
    const rawList = [];
    if (ann.status === 'applied') {
      if (ann.approval && ann.approval.appliedProposed) rawList.push(ann.approval.appliedProposed);
      if (ann.aiResponse && ann.aiResponse.proposedLatex) rawList.push(ann.aiResponse.proposedLatex);
      if (ann.quote) rawList.push(ann.quote);
    } else {
      if (ann.quote) rawList.push(ann.quote);
      if (ann.aiResponse && ann.aiResponse.originalLatex) rawList.push(ann.aiResponse.originalLatex);
      if (Array.isArray(ann.aiHistory) && ann.aiHistory.length) {
        const lastHist = ann.aiHistory[ann.aiHistory.length - 1];
        if (lastHist && lastHist.originalLatex) rawList.push(lastHist.originalLatex);
      }
      if (!ann.sentenceId && ann.latexSnippet) rawList.push(ann.latexSnippet);
    }
    const seen = Object.create(null);
    const out = [];
    for (let i = 0; i < rawList.length; i++) {
      const norm = normForAnchor(rawList[i]);
      if (norm.length < 10 || seen[norm]) continue;
      seen[norm] = true;
      out.push({ norm: norm, words: anchorWordList(norm) });
    }
    return out;
  }

  function bestCandidateScore(candidates, targetNorm, targetWords) {
    let best = 0;
    for (let i = 0; i < candidates.length; i++) {
      const s = anchorSimilarity(candidates[i].norm, candidates[i].words, targetNorm, targetWords);
      if (s > best) best = s;
    }
    return best;
  }

  /**
   * Re-anchor annotations against the current parsed `doc` by content whenever
   * paragraph/sentence insertions or splits have shifted positional blockIds/sentenceIds.
   */
  PR.reanchorAnnotations = function (doc, annotations) {
    if (!Array.isArray(annotations) || !annotations.length || !doc) return Array.isArray(annotations) ? annotations : [];
    const index = indexDocForAnchoring(doc);
    if (!index || (!index.allBlocks.length && !index.allSents.length)) return annotations;

    let anyChanged = false;
    const mapped = annotations.map(function (ann) {
      if (!ann || typeof ann !== 'object') return ann;
      const candidates = candidateTextsForAnnotation(ann);
      if (!candidates.length) return ann;

      if (ann.sentenceId) {
        const curSent = index.sentsBySid[ann.sentenceId] || null;
        const curScore = curSent ? bestCandidateScore(candidates, curSent.normText, curSent.words) : 0;
        if (curSent && curScore >= 0.72) return ann;

        let bestSent = null;
        let bestRaw = 0;
        let bestRank = 0;
        for (let i = 0; i < index.allSents.length; i++) {
          const s = index.allSents[i];
          const raw = bestCandidateScore(candidates, s.normText, s.words);
          if (raw < 0.42) continue;
          const rank = raw + lineProximityBonus(s.line, ann.line);
          if (rank > bestRank) {
            bestRank = rank;
            bestRaw = raw;
            bestSent = s;
          }
        }
        // If an applied edit split/expanded 1 sentence across a paragraph, match the owning block first
        if (!bestSent || bestRaw < 0.72) {
          let bestBlk = null;
          let bestBlkScore = 0;
          for (let b = 0; b < index.allBlocks.length; b++) {
            const blk = index.allBlocks[b];
            const bs = bestCandidateScore(candidates, blk.normText, blk.words);
            if (bs > bestBlkScore) {
              bestBlkScore = bs;
              bestBlk = blk;
            }
          }
          if (bestBlk && bestBlkScore >= 0.72 && index.sentsByBlock[bestBlk.id] && index.sentsByBlock[bestBlk.id].length) {
            const blkSents = index.sentsByBlock[bestBlk.id];
            let localBest = blkSents[0];
            let localScore = -1;
            for (let k = 0; k < blkSents.length; k++) {
              const sc = bestCandidateScore(candidates, blkSents[k].normText, blkSents[k].words);
              if (sc > localScore) {
                localScore = sc;
                localBest = blkSents[k];
              }
            }
            if (localScore >= 0.35 && (!bestSent || bestBlkScore > bestRaw)) {
              bestSent = localBest;
              bestRaw = Math.max(localScore, bestBlkScore * 0.85);
            }
          }
        }

        if (bestSent && bestRaw >= 0.45 && bestRaw > curScore + 0.12) {
          if (bestSent.sid !== ann.sentenceId || bestSent.blockId !== ann.blockId) {
            anyChanged = true;
            return Object.assign({}, ann, {
              blockId: bestSent.blockId,
              sentenceId: bestSent.sid,
              line: bestSent.line || ann.line,
              sectionPath: bestSent.sectionPath.length ? bestSent.sectionPath : ann.sectionPath,
            });
          }
        }
        return ann;
      }

      // Paragraph-level annotation
      const curBlk = index.blocksById[ann.blockId] || null;
      const curBlkScore = curBlk ? bestCandidateScore(candidates, curBlk.normText, curBlk.words) : 0;
      if (curBlk && curBlkScore >= 0.72) return ann;

      let bestBlock = null;
      let bestBlockRaw = 0;
      let bestBlockRank = 0;
      for (let bi = 0; bi < index.allBlocks.length; bi++) {
        const blk = index.allBlocks[bi];
        const raw = bestCandidateScore(candidates, blk.normText, blk.words);
        if (raw < 0.42) continue;
        const rank = raw + lineProximityBonus(blk.line, ann.line);
        if (rank > bestBlockRank) {
          bestBlockRank = rank;
          bestBlockRaw = raw;
          bestBlock = blk;
        }
      }
      if (bestBlock && bestBlockRaw >= 0.45 && bestBlockRaw > curBlkScore + 0.12 && bestBlock.id !== ann.blockId) {
        anyChanged = true;
        return Object.assign({}, ann, {
          blockId: bestBlock.id,
          line: bestBlock.line || ann.line,
          sectionPath: bestBlock.sectionPath.length ? bestBlock.sectionPath : ann.sectionPath,
        });
      }
      return ann;
    });

    return anyChanged ? mapped : annotations;
  };

  /* ------------------------------------------------------------- tiny store -- */

  /**
   * Create an external store. setState shallow-merges a patch (or the result of
   * a patch function) and notifies subscribers only when something changed.
   */
  PR.createStore = function (initial) {
    let state = initial || {};
    const listeners = new Set();
    const store = {
      getSnapshot: function () {
        return state;
      },
      subscribe: function (listener) {
        if (typeof listener !== 'function') return function () {};
        listeners.add(listener);
        return function () {
          listeners.delete(listener);
        };
      },
      setState: function (patch) {
        const partial = typeof patch === 'function' ? patch(state) : patch;
        if (!partial || typeof partial !== 'object') return state;
        let changed = false;
        const keys = Object.keys(partial);
        for (let i = 0; i < keys.length; i++) {
          if (state[keys[i]] !== partial[keys[i]]) {
            changed = true;
            break;
          }
        }
        if (!changed) return state;
        state = Object.assign({}, state, partial);
        const snapshot = listeners.size ? Array.from(listeners) : [];
        for (let i = 0; i < snapshot.length; i++) {
          try {
            snapshot[i]();
          } catch (error) {
            PR.warn('store subscriber failed', error);
          }
        }
        return state;
      },
    };
    return store;
  };

  PR.initialState = function () {
    return {
      /* project + document */
      project: null, /* ProjectInfo from openProject */
      doc: null, /* Doc from loadDocument (possibly diff-augmented) */
      annotations: [], /* Annotation[] */
      warnings: [], /* host project warnings */
      mode: 'read', /* 'read' | 'diff' */
      prefs: PR.loadPrefs(),
      /* feature-owned slices (documented in 40-layout.js) */
      translation: null,
      diff: null,
      settings: null,
      /* round 3: persistent reader selection — single source of truth shared by
       * the document highlighter and the chat context chip.
       *   { blockId, sectionId, sentenceKeys:[data-sid strings], text, quote,
       *     sectionPath:[], line } | null */
      selection: null,
      /* request state */
      loading: null, /* { kind:'project'|'document'|'reload', label:string } | null */
      error: null, /* { message, code, detail? } | null */
      toast: null, /* { id, message, type } | null */
      activeSection: '', /* outline scroll-spy result (TOC keeps its own copy too) */
      focusSectionId: '', /* round 2: focused section id when prefs.focusMode is on */
      lastProject: PR.getLastProject(),
      recentProjects: PR.getRecentProjects(),
      projectAliases: PR.getProjectAliases(),
      theme: PR.theme && typeof PR.theme.get === 'function' ? PR.theme.get() : 'light',
      localeRevision: 0,
    };
  };

  /** Lazily create the singleton store; safe to call from any module. */
  PR.getStore = function () {
    if (!PR._store) {
      PR._store = PR.createStore(PR.initialState());
      PR.actions = PR.createActions(PR._store);
    }
    return PR._store;
  };

  PR.getActions = function () {
    PR.getStore();
    return PR.actions;
  };

  /** Shared render context handed to feature render functions (see 40-layout.js). */
  PR.getFctx = function () {
    const store = PR.getStore();
    return {
      state: store.getSnapshot(),
      actions: PR.actions,
      t: PR.t,
      api: PR.api,
      PR: PR,
      store: store,
      app: PR.appContext || null,
    };
  };

  /** React hook: subscribe to the whole snapshot (or a selected slice). */
  PR.useApp = function (selector) {
    const store = PR.getStore();
    React.useSyncExternalStore(store.subscribe, store.getSnapshot);
    const snapshot = store.getSnapshot();
    if (typeof selector === 'function') return selector(snapshot);
    return snapshot;
  };

  /* ---------------------------------------------------------------- actions -- */

  /**
   * Bootstrap the host-configured default project once per fresh session.
   * Priority: an existing lastProject (explicit user history) always wins; the
   * settings `defaultProject` path is only a fallback so the Lead can point a
   * fresh page at a fixture. Never throws; resolves true when a load was started.
   */
  PR.bootstrapDefaultProject = function () {
    const store = PR.getStore();
    const actions = PR.actions;
    const snapshot = store.getSnapshot();
    if (snapshot.project || snapshot.loading) return Promise.resolve(false);
    /* Standalone entry: ?project=... query param or CLI --project takes top priority */
    let explicit = '';
    try {
      if (typeof window !== 'undefined' && window.location && window.location.search) {
        const params = new URLSearchParams(window.location.search);
        explicit = String(params.get('project') || '').trim();
      }
      if (!explicit && typeof window !== 'undefined' && window.__PAPERREAD_INITIAL_PROJECT__) {
        explicit = String(window.__PAPERREAD_INITIAL_PROJECT__).trim();
      }
    } catch (error) {
      /* ignore URL parsing issues */
    }
    if (explicit) {
      actions.openPath(explicit);
      return Promise.resolve(true);
    }
    if (snapshot.lastProject || PR.getLastProject()) return Promise.resolve(false);
    const settingsPromise = snapshot.settings
      ? Promise.resolve(snapshot.settings)
      : PR.api.call('getSettings', {}, { timeout: PR.api.FAST_TIMEOUT }).then(function (settings) {
          if (settings) actions.setSettings(settings);
          return settings;
        });
    return settingsPromise
      .then(function (settings) {
        const current = store.getSnapshot();
        if (current.project || current.loading) return false;
        if (current.lastProject || PR.getLastProject()) return false;
        const candidate =
          settings && typeof settings.defaultProject === 'string' ? settings.defaultProject.trim() : '';
        if (!candidate) return false;
        PR.reportClient('bootstrap-default-project', 'paperread-ui', { path: candidate });
        actions.openPath(candidate);
        return true;
      })
      .catch(function (error) {
        PR.warn('default project bootstrap failed', error);
        return false;
      });
  };

  function findFeatureHook(name) {
    const direct = PR.hooks && PR.hooks[name];
    if (typeof direct === 'function') return direct;
    const list = PR.featureList();
    for (let i = 0; i < list.length; i++) {
      const hook = list[i] && list[i].hooks && list[i].hooks[name];
      if (typeof hook === 'function') return hook;
    }
    return null;
  }

  PR.createActions = function (store) {
    let toastTimer = 0;

    function get() {
      return store.getSnapshot();
    }
    function set(patch) {
      return store.setState(patch);
    }
    function clearToastTimer() {
      if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = 0;
      }
    }

    function dismissToast() {
      clearToastTimer();
      set({ toast: null });
    }

    function toast(message, type) {
      if (message === undefined || message === null || message === '') return null;
      clearToastTimer();
      const id = Date.now() + ':' + Math.random().toString(36).slice(2, 7);
      set({ toast: { id: id, message: String(message), type: type || 'info' } });
      toastTimer = setTimeout(function () {
        toastTimer = 0;
        set({ toast: null });
      }, type === 'error' ? 6000 : 3600);
      return id;
    }

    function setError(error) {
      if (!error) {
        set({ error: null });
        return;
      }
      if (typeof error === 'string') error = { message: error, code: 'CLIENT_ERROR' };
      set({ error: error });
    }

    function clearError() {
      set({ error: null });
    }

    function setPref(key, value) {
      const state = get();
      const prefs = Object.assign({}, state.prefs);
      if (key && typeof key === 'object') Object.assign(prefs, key);
      else prefs[key] = value;
      PR.savePrefs(prefs);
      set({ prefs: prefs });
    }

    function setMode(mode) {
      const next = mode === 'diff' ? 'diff' : 'read';
      const state = get();
      if (state.mode === next) return;
      /* round 3: a selection belongs to the document view it was made in */
      set({ mode: next, selection: null });
      PR.runHook('onModeChange', PR.getFctx(), [next]);
      if (next === 'diff' && !PR.hasFeature('diff')) toast(PR.t('diff.needFeature'), 'info');
    }

    function setDoc(doc) {
      const state = get();
      const patch = { doc: doc };
      if (doc && Array.isArray(state.annotations) && state.annotations.length) {
        patch.annotations = PR.reanchorAnnotations(doc, state.annotations);
      }
      set(patch);
    }

    function setAnnotations(list) {
      const next = Array.isArray(list) ? list : [];
      const doc = get().doc;
      set({ annotations: doc && next.length ? PR.reanchorAnnotations(doc, next) : next });
    }

    function setTranslation(translation) {
      set({ translation: translation });
    }

    function setDiff(diff) {
      set({ diff: diff });
    }

    function setSettings(settings) {
      set({ settings: settings });
    }

    /**
     * Round 3 persistent selection — the single data source for the reader
     * highlight (60-docview `pr-selected`) and the chat context chip (85-chat).
     * Shape: { blockId, sectionId, sentenceKeys:[data-sid], text, quote,
     * sectionPath:[], line } | null. It is NOT cleared by clicks, scrolling or
     * focus changes; only by a new selection, clearSelection(), Esc, or a
     * document/mode switch (handled in loadDocumentBundle/setMode).
     */
    function setSelection(selection) {
      if (!selection || typeof selection !== 'object') {
        set({ selection: null });
        return null;
      }
      const sentenceKeys = Array.isArray(selection.sentenceKeys)
        ? selection.sentenceKeys.filter(function (key) {
            return typeof key === 'string' && key;
          })
        : [];
      let blockId = selection.blockId ? String(selection.blockId) : '';
      if (!blockId && sentenceKeys.length) {
        const first = sentenceKeys[0];
        const cut = first.indexOf(':');
        blockId = cut > 0 ? first.slice(0, cut) : first;
      }
      if (!blockId && !sentenceKeys.length) {
        set({ selection: null });
        return null;
      }
      const text = selection.text === null || selection.text === undefined ? '' : String(selection.text);
      const normalized = {
        blockId: blockId,
        sectionId: selection.sectionId ? String(selection.sectionId) : '',
        sentenceKeys: sentenceKeys,
        text: text,
        quote: selection.quote === null || selection.quote === undefined ? text : String(selection.quote),
        sectionPath: Array.isArray(selection.sectionPath) ? selection.sectionPath.slice() : [],
        line: typeof selection.line === 'number' ? selection.line : null,
      };
      set({ selection: normalized });
      PR.runHook('onSelectionChange', PR.getFctx(), [normalized]);
      return normalized;
    }

    function clearSelection() {
      if (get().selection) set({ selection: null });
    }

    function setLoading(loading) {
      set({ loading: loading || null });
    }

    function setActiveSection(sectionId) {
      set({ activeSection: sectionId || '' });
    }

    function setProject(project) {
      set({ project: project || null });
    }

    function setWarnings(warnings) {
      set({ warnings: Array.isArray(warnings) ? warnings : [] });
    }

    /* ----- round 2: reading size / focus mode / resizable layout ----------- */

    function setReaderFontSize(px) {
      setPref('readerFontSize', PR.clampPref('readerFontSize', px));
    }

    function toggleFocusMode(next) {
      const enabled = next === undefined ? !get().prefs.focusMode : !!next;
      setPref('focusMode', enabled);
      if (!enabled) set({ focusSectionId: '' });
    }

    function setFocusSection(sectionId) {
      const id = sectionId == null ? '' : String(sectionId);
      if (!get().prefs.focusMode) setPref('focusMode', true);
      set({ focusSectionId: id });
      if (id) {
        PR.runHook('onFocusSection', PR.getFctx(), [id]);
      }
    }

    function showFullDocument() {
      set({ focusSectionId: '' });
    }

    function setTocWidth(px) {
      setPref('tocWidth', PR.clampPref('tocWidth', px));
    }

    function setRightWidth(px) {
      setPref('rightWidth', PR.clampPref('rightWidth', px));
    }

    /** Round 3: UI font tier (toolbars/outline/panels/chat), 12–18px. */
    function setUiFontSize(px) {
      setPref('uiFontSize', PR.clampPref('uiFontSize', px));
    }

    /* ----- project/document loading ---------------------------------------- */

    function loadDocumentBundle(project, relPath, options) {
      const opts = options || {};
      set({
        loading: { kind: opts.reload ? 'reload' : 'document', label: PR.t(opts.reload ? 'loading.reload' : 'loading.document') },
        error: null,
      });
      return PR.api
        .call('loadDocument', { projectRoot: project.root, relPath: relPath }, { timeout: 180000 })
        .then(function (bundle) {
          const doc = (bundle && bundle.doc) || null;
          const rawAnnotations = (bundle && bundle.annotations) || [];
          const annotations = doc && rawAnnotations.length ? PR.reanchorAnnotations(doc, rawAnnotations) : rawAnnotations;
          set({
            doc: doc,
            annotations: annotations,
            loading: null,
            error: null,
            translation: null,
            diff: null,
            selection: null,
            activeSection: '',
            mode: 'read',
          });
          PR.runHook('onDocumentLoaded', PR.getFctx(), [doc, bundle]);
          const after = get();
          PR.reportClient('doc-rendered', 'paperread-doc', {
            docHash: (doc && doc.hash) || '',
            sections: doc && Array.isArray(doc.sections) ? doc.sections.length : 0,
            blocks: (doc && doc.stats && doc.stats.blocks) || 0,
            rootBlocks: (doc && Array.isArray(doc.rootBlocks) && doc.rootBlocks.length) || 0,
            mode: after.mode,
            showZh: !!(after.prefs && after.prefs.showZh),
          });
          const docWarnings = (doc && doc.warnings) || [];
          if (docWarnings.length) toast(docWarnings[0], 'info');
          return { ok: true, doc: doc, annotations: annotations };
        })
        .catch(function (error) {
          const message = PR.api.errText(error);
          set({ loading: null, error: { message: message, code: error && error.code, detail: error && error.detail } });
          PR.reportClient('error', 'load-document', { message: message, code: error && error.code });
          PR.reportClient('doc-render-error', 'paperread-doc', {
            stage: 'load-document',
            message: message,
            code: error && error.code,
            stack: String((error && error.stack) || '').slice(0, 3000),
          });
          toast(message, 'error');
          return { ok: false, error: { message: message, code: error && error.code } };
        });
    }

    function loadPath(path, options) {
      const dir = String(path == null ? '' : path).trim();
      if (!dir) {
        const error = { message: PR.t('error.noTex'), code: 'NO_PATH' };
        set({ error: error });
        return Promise.resolve({ ok: false, error: error });
      }
      set({ loading: { kind: 'project', label: PR.t('loading.project') }, error: null });
      return PR.api
        .call('openProject', { path: dir }, { timeout: 60000 })
        .then(function (info) {
          PR.runHook('onProjectOpen', PR.getFctx(), [info]);
          if (!info || !info.root) {
            throw Object.assign(new Error(PR.t('error.openProject')), { code: 'BAD_PROJECT' });
          }
          const rel = info.mainRelPath || (info.texFiles && info.texFiles.length ? info.texFiles[0].rel : '');
          PR.setLastProject(info.root);
          set({
            project: info,
            warnings: (info.warnings || []).slice(),
            lastProject: info.root,
            recentProjects: PR.getRecentProjects(),
          });
          try {
            if (typeof document !== 'undefined') {
              const titleName = PR.util.baseName(info.root) || info.root;
              document.title = titleName + ' · PaperRead';
            }
          } catch (error) {
            /* ignore */
          }
          if (!rel) {
            const error = { message: PR.t('error.noTex'), code: 'NO_TEX', detail: info.warnings || [] };
            set({ loading: null, error: error, doc: null });
            PR.reportClient('error', 'no-tex', { root: info.root });
            return { ok: false, project: info, error: error };
          }
          return loadDocumentBundle(info, rel, options || {});
        })
        .catch(function (error) {
          const message = PR.api.errText(error);
          set({ loading: null, error: { message: message, code: error && error.code } });
          PR.reportClient('error', 'open-project', { message: message, code: error && error.code });
          toast(message, 'error');
          return { ok: false, error: { message: message, code: error && error.code } };
        });
    }

    function loadTexFile(relPath) {
      const state = get();
      if (!state.project || !relPath) return Promise.resolve({ ok: false });
      return loadDocumentBundle(state.project, relPath, { reload: true });
    }

    function reload() {
      const state = get();
      if (!state.project) return openProjectDialog();
      const rel =
        (state.doc && state.doc.relPath) ||
        state.project.mainRelPath ||
        (state.project.texFiles && state.project.texFiles.length ? state.project.texFiles[0].rel : '');
      if (!rel) return Promise.resolve({ ok: false });
      return loadDocumentBundle(state.project, rel, { reload: true });
    }

    function openProjectDialog() {
      const state = get();
      const initialDir = (state.project && state.project.root) || state.lastProject || PR.getLastProject() || '';
      const pickPromise = PR.api
        .call('pickDirectory', { initialDir: initialDir }, { timeout: 0 })
        .then(function (result) {
          if (!result || result.cancelled || !result.path) return null;
          return String(result.path);
        });
      return pickPromise
        .then(function (dir) {
          if (!dir) {
            set({ loading: null });
            return null;
          }
          return loadPath(dir);
        })
        .catch(function (error) {
          const message = PR.api.errText(error);
          set({ loading: null, error: { message: message, code: error && error.code } });
          toast(message, 'error');
          return null;
        });
    }

    function toggleTheme() {
      if (PR.theme && typeof PR.theme.toggle === 'function') {
        const next = PR.theme.toggle();
        set({ theme: next });
        return next;
      }
      const next = get().theme === 'dark' ? 'light' : 'dark';
      set({ theme: next });
      return next;
    }

    function openLastProject() {
      const state = get();
      const path = state.lastProject || PR.getLastProject();
      if (!path) return openProjectDialog();
      return loadPath(path);
    }

    function refreshAnnotations() {
      const state = get();
      if (!state.project || !state.doc) return Promise.resolve([]);
      return PR.api
        .call('listAnnotations', { projectRoot: state.project.root, relPath: state.doc.relPath })
        .then(function (result) {
          const list = (result && result.annotations) || [];
          set({ annotations: list });
          PR.runHook('onAnnotationsChanged', PR.getFctx(), [list]);
          return list;
        })
        .catch(function (error) {
          PR.warn('refreshAnnotations failed', error);
          return get().annotations;
        });
    }

    function openAnnotationEditor(blockId) {
      const fctx = PR.getFctx();
      const hook = findFeatureHook('openAnnotationEditor');
      if (hook) {
        try {
          return hook(blockId, fctx);
        } catch (error) {
          PR.warn('openAnnotationEditor hook failed', error);
        }
      }
      toast(PR.t('error.noFeature'), 'info');
      return undefined;
    }

    /** Scroll the reading pane to a block (used by features, e.g. annotation list). */
    function scrollToBlock(blockId) {
      if (PR.appContext && typeof PR.appContext.scrollToBlock === 'function') {
        return PR.appContext.scrollToBlock(blockId);
      }
      return false;
    }

    /** Scroll the reading pane to a section anchor. */
    function scrollToSection(sectionId) {
      if (PR.appContext && typeof PR.appContext.scrollToSection === 'function') {
        return PR.appContext.scrollToSection(sectionId);
      }
      return false;
    }

    function renameProject(path, alias) {
      const nextAliases = PR.setProjectAlias(path, alias);
      set({ projectAliases: nextAliases });
      return nextAliases;
    }

    function removeRecentProject(path) {
      const nextRecent = PR.removeRecentProject(path);
      set({ recentProjects: nextRecent, lastProject: PR.getLastProject() });
      return nextRecent;
    }

    /** Return to the Landing home page (to view stats or switch projects). */
    function goHome() {
      set({
        project: null,
        doc: null,
        diff: null,
        translation: null,
        annotations: null,
        selection: null,
        loading: null,
        error: null,
        warnings: [],
        activeSectionId: null,
        focusMode: false,
        focusSectionId: null,
        mode: 'read',
      });
    }

    return {
      /* state setters */
      setDoc: setDoc,
      setAnnotations: setAnnotations,
      setTranslation: setTranslation,
      setDiff: setDiff,
      setSettings: setSettings,
      setSelection: setSelection,
      setLoading: setLoading,
      setActiveSection: setActiveSection,
      setProject: setProject,
      setWarnings: setWarnings,
      setError: setError,
      clearError: clearError,
      setMode: setMode,
      setPref: setPref,
      /* round 2: reading size + focus mode + resizable layout */
      setReaderFontSize: setReaderFontSize,
      toggleFocusMode: toggleFocusMode,
      setFocusSection: setFocusSection,
      showFullDocument: showFullDocument,
      setTocWidth: setTocWidth,
      setRightWidth: setRightWidth,
      /* round 3: UI font tier + persistent selection */
      setUiFontSize: setUiFontSize,
      setSelection: setSelection,
      clearSelection: clearSelection,
      /* feedback */
      toast: toast,
      dismissToast: dismissToast,
      /* project lifecycle */
      openProjectDialog: openProjectDialog,
      openLastProject: openLastProject,
      goHome: goHome,
      renameProject: renameProject,
      removeRecentProject: removeRecentProject,
      loadPath: loadPath,
      openPath: loadPath,
      loadTexFile: loadTexFile,
      reload: reload,
      refreshAnnotations: refreshAnnotations,
      toggleTheme: toggleTheme,
      /* collaboration with features */
      openAnnotationEditor: openAnnotationEditor,
      scrollToBlock: scrollToBlock,
      scrollToSection: scrollToSection,
    };
  };
})();

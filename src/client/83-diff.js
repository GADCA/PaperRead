/**
 * PaperThink feature — diff mode UI (ROUND3 minimal).
 *
 * Registers PR.features.diff (order 30):
 *   toolbar(fctx)   [diff mode only] the complete diff chrome per ROUND3 C/H:
 *                     - original-version picker (HEAD / git commits / project .tex files)
 *                     - “开始对比” button
 *                     - the two independent view toggles:
 *                         “只显示改动段落”  -> prefs.onlyChanges (60-docview collapses
 *                                              unchanged blocks)
 *                         “仅看改后内容（隐藏删除）” -> prefs.hideDeleted (accepted text:
 *                                              no del words/sentences/panels; 60-docview
 *                                              renders this and also skips deleted panels)
 *                     - tiny git-log loading / error hints only
 *                   The R2 belowToolbar summary strip (total counts, original→new reminder,
 *                   per-section chips, global deleted-sentence panel) is REMOVED: ROUND3 C
 *                   moves per-section +N/-N into the TOC (client-reader) and allows only a
 *                   compact total line in the TOC header. No per-section chips are rendered
 *                   anywhere by this feature any more.
 *   overlays(fctx)  controller: loads gitLog when diff mode is entered (also via
 *                   PR.hooks.onModeChange), reloads the plain document when leaving diff mode,
 *                   clears store diff state on project change.
 *   hooks.renderDeletedSentences(section, fctx)  inline deleted-sentence list under a section
 *                   (returns null when prefs.hideDeleted is on; 60-docview already skips this
 *                   hook in the accepted view).
 *
 * Data flow (unchanged from R2):
 *   buildDiff({projectRoot, relPath, source}) -> { doc, summary, original }
 *   actions.setDoc(augmentedDoc) + actions.setDiff({summary, original}); diff mode renders
 *   state.doc as-is; counts live in doc.diffSummary for the outline (client-reader).
 *   Source is {kind:'git', commit:'HEAD'|'<sha>'} | {kind:'file', relPath}.
 *
 * Colours: all diff colours (light green insert / light red delete / no amber for modified
 * sentences) are owned by client-reader's 70-styles; this feature adds no amber anywhere.
 */
(function () {
  'use strict';

  var fx = PR.fx;
  PR.hooks = PR.hooks || {};
  PR.features = PR.features || {};

  var diff = {
    key: '',
    gitLog: null,
    gitLogState: 'idle', // idle | loading | ready | error
    gitLogError: '',
    source: 'git:HEAD',
    building: false,
    error: '',
    lastResult: null,
    lastBuilt: false,
  };

  function emitUi() {
    fx.emit('diff-ui', null);
  }

  function resetState() {
    diff.key = '';
    diff.gitLog = null;
    diff.gitLogState = 'idle';
    diff.gitLogError = '';
    diff.source = 'git:HEAD';
    diff.building = false;
    diff.error = '';
    diff.lastResult = null;
    diff.lastBuilt = false;
  }

  function parseSource(value) {
    var text = String(value || '');
    if (text.indexOf('file:') === 0) return { kind: 'file', relPath: text.slice(5) };
    if (text.indexOf('git:') === 0) return { kind: 'git', commit: text.slice(4) || 'HEAD' };
    return { kind: 'git', commit: 'HEAD' };
  }

  function sourceFrom(value) {
    if (!value || String(value).indexOf(':') < 0) return 'git:HEAD';
    return String(value);
  }

  function sourceText(fctx) {
    var parsed = parseSource(diff.source);
    if (parsed.kind === 'file') return parsed.relPath || PR.tf('fx.unknown');
    if (parsed.commit === 'HEAD') {
      var head =
        diff.gitLog && Array.isArray(diff.gitLog.commits)
          ? diff.gitLog.commits.filter(function (commit) {
              return commit && commit.isHead;
            })[0]
          : null;
      return head ? 'HEAD (' + (head.short || '') + ')' : 'HEAD';
    }
    return 'Git ' + String(parsed.commit).slice(0, 8);
  }

  function friendlyDiffError(error, isRepo) {
    var message = fx.errorText(error);
    if (!message) message = PR.tf('fx.unknown');
    if (/not a git repo|not a repository|not a git|不是\s*git|不是 Git|fatal: not a git/i.test(message)) return PR.tf('fx.diffNotRepo');
    if (!isRepo && /git/i.test(message)) return PR.tf('fx.diffNotRepo');
    return PR.tf('fx.diffFailed', { message: message });
  }

  /* ------------------------------------------------------------------ */
  /* git log                                                            */
  /* ------------------------------------------------------------------ */

  function ensureGitLog(fctx, force) {
    var projectRoot = fx.projectRoot(fctx);
    var relPath = fx.relPath(fctx);
    if (!projectRoot || !relPath) return;
    var key = projectRoot + '|' + relPath;
    if (diff.key !== key) {
      diff.key = key;
      diff.gitLog = null;
      diff.gitLogState = 'idle';
      diff.gitLogError = '';
      diff.lastResult = null;
      diff.lastBuilt = false;
    }
    if (!force && (diff.gitLogState === 'loading' || diff.gitLogState === 'ready')) return;
    diff.gitLogState = 'loading';
    diff.gitLogError = '';
    emitUi();
    PR.api.call('gitLog', { projectRoot: projectRoot, relPath: relPath }).then(
      function (data) {
        if (diff.key !== key) return;
        diff.gitLog = data || { isRepo: false, commits: [] };
        diff.gitLogState = 'ready';
        diff.gitLogError = '';
        // fall back to a project tex file when the project is not a git repository
        if (!diff.gitLog.isRepo && parseSource(diff.source).kind === 'git') {
          var project = fx.project(fctx);
          var files = project && Array.isArray(project.texFiles) ? project.texFiles : [];
          var candidate =
            files.filter(function (file) {
              return file && file.rel && file.rel !== relPath;
            })[0] || files[0];
          if (candidate) diff.source = 'file:' + candidate.rel;
        }
        emitUi();
      },
      function (error) {
        if (diff.key !== key) return;
        diff.gitLogState = 'error';
        diff.gitLogError = friendlyDiffError(error, true);
        emitUi();
      },
    );
  }

  /* ------------------------------------------------------------------ */
  /* build diff                                                         */
  /* ------------------------------------------------------------------ */

  function clearDiff(fctx) {
    diff.lastResult = null;
    diff.lastBuilt = false;
    diff.error = '';
    diff.building = false;
    fx.actAny(fctx, ['setDiff'], [null]);
    emitUi();
  }

  function restorePlainDocument(fctx) {
    if (!diff.lastBuilt) {
      clearDiff(fctx);
      return;
    }
    diff.lastBuilt = false;
    diff.lastResult = null;
    diff.error = '';
    fx.actAny(fctx, ['setDiff'], [null]);
    emitUi();
    var reloaded = fx.actAny(fctx, ['reload'], []);
    if (reloaded) return;
    // fallback when the App has no reload action
    var projectRoot = fx.projectRoot(fctx);
    var relPath = fx.relPath(fctx);
    if (!projectRoot || !relPath) return;
    PR.api
      .call('loadDocument', { projectRoot: projectRoot, relPath: relPath })
      .then(function (bundle) {
        fx.act(fctx, 'setDoc', bundle && bundle.doc);
        fx.actAny(fctx, ['setAnnotations'], [(bundle && bundle.annotations) || []]);
      })
      .catch(function () {
        /* keep the current document */
      });
  }

  function startDiff(fctx, sourceValue) {
    var projectRoot = fx.projectRoot(fctx);
    var relPath = fx.relPath(fctx);
    if (!projectRoot || !relPath) {
      fx.toastFor(fctx, PR.tf('fx.needDoc'), 'error');
      return;
    }
    var value = sourceFrom(sourceValue || diff.source);
    var source = parseSource(value);
    if (diff.building) return;
    diff.building = true;
    diff.error = '';
    emitUi();
    function isCurrentDocument() {
      var current = PR.getFctx();
      return fx.projectRoot(current) === projectRoot && fx.relPath(current) === relPath;
    }
    PR.api.call('buildDiff', { projectRoot: projectRoot, relPath: relPath, source: source }).then(
      function (result) {
        if (!isCurrentDocument()) return;
        diff.building = false;
        diff.error = '';
        if (!result || !result.doc) {
          diff.error = PR.tf('fx.diffFailed', { message: PR.tf('fx.unknown') });
          emitUi();
          return;
        }
        diff.lastResult = result;
        diff.lastBuilt = true;
        diff.source = value;
        // diff mode renders state.doc; the augmented doc carries diffSummary + diff markers
        fx.act(fctx, 'setDoc', result.doc);
        fx.actAny(fctx, ['setDiff'], [{ summary: result.summary || null, original: result.original || null }]);
        if (fx.mode(fctx) !== 'diff') fx.act(fctx, 'setMode', 'diff');
        emitUi();
        var summary = result.summary || (result.doc && result.doc.diffSummary) || null;
        if (summary && !summary.mod && !summary.add && !summary.del) {
          fx.toastFor(fctx, PR.tf('fx.diffNoChange'), 'info');
        }
      },
      function (error) {
        if (!isCurrentDocument()) return;
        diff.building = false;
        diff.error = friendlyDiffError(error, !!(diff.gitLog && diff.gitLog.isRepo));
        emitUi();
        fx.toastFor(fctx, diff.error, 'error');
      },
    );
  }

  /* ------------------------------------------------------------------ */
  /* toolbar: original source picker + compare + the two view toggles    */
  /* ------------------------------------------------------------------ */

  function DiffToolbar(props) {
    var fctx = props.fctx;
    fx.useSignal('diff-ui');
    var prefs = fx.usePrefs(fctx);
    var shown = fx.mode(fctx) === 'diff';
    var project = fx.project(fctx);
    var projectGit = project && project.git;
    var log = diff.gitLog;
    var isRepo = log ? !!log.isRepo : !!(projectGit && projectGit.isRepo);
    var commits = log && Array.isArray(log.commits) ? log.commits : [];
    var files = project && Array.isArray(project.texFiles) ? project.texFiles : [];

    var options = [];
    if (isRepo) {
      options.push({ value: 'git:HEAD', label: PR.tf('fx.diffCompareHead') });
      for (var c = 0; c < commits.length; c++) {
        var commit = commits[c];
        if (!commit || !commit.sha) continue;
        var dateText = commit.date ? String(commit.date).slice(0, 10) : '';
        var labelParts = [commit.short || String(commit.sha).slice(0, 8)];
        if (dateText) labelParts.push(dateText);
        if (commit.subject) labelParts.push(String(commit.subject).slice(0, 40));
        options.push({ value: 'git:' + commit.sha, label: labelParts.join(' · ') + (commit.isHead ? ' ★' : '') });
      }
    }
    for (var f = 0; f < files.length; f++) {
      var file = files[f];
      if (!file || !file.rel) continue;
      options.push({ value: 'file:' + file.rel, label: PR.tf('fx.diffProjectFiles') + ' · ' + file.rel });
    }

    // keep the stored value selectable even when the list is still loading
    var currentValue = sourceFrom(diff.source);
    var currentKnown = options.some(function (option) {
      return option.value === currentValue;
    });
    if (!currentKnown) options.unshift({ value: currentValue, label: currentValue });

    return h('div', {
      className: 'pr-diff-tray',
      id: 'pr-diff-tray',
      'data-open': shown,
      'aria-hidden': !shown,
      inert: shown ? undefined : '',
    }, h('div', { className: 'pr-diff-tray-clip' }, h('div', {
      className: 'pr-featurebar pr-diff-controls',
      role: 'group',
      'aria-label': PR.t('toolbar.diff'),
    },
      h(
        'span',
        { className: 'pr-diff-source pr-tour-diff-source' },
        h('span', { className: 'pr-diff-source-label' }, PR.tf('fx.diffSource')),
        fx.ui.select({
          value: diff.source,
          title: PR.tf('fx.diffSourceLabel'),
          options: options,
          disabled: diff.building || (!isRepo && files.length === 0),
          onChange: function (value) {
            diff.source = sourceFrom(value);
            diff.error = '';
            emitUi();
          },
        }),
      ),
      fx.ui.button(
        {
          size: 'sm',
          variant: 'primary',
          icon: 'compare',
          className: 'pr-tour-diff-start',
          disabled: diff.building || !fx.doc(fctx) || (!isRepo && files.length === 0),
          onClick: function () {
            startDiff(fctx, diff.source);
          },
        },
        diff.building ? PR.tf('fx.diffBuilding') : PR.tf('fx.diffStart'),
      ),
      h('div', { className: 'pr-diff-options' }, fx.ui.toggle({
        checked: !!prefs.onlyChanges,
        label: PR.tf('fx.diffOnlyChanges'),
        title: PR.tf('fx.diffOnlyChangesTip'),
        onChange: function (value) {
          fx.setPref(fctx, 'onlyChanges', !!value);
        },
      }),
      fx.ui.toggle({
        checked: !!prefs.hideDeleted,
        label: PR.tf('fx.diffHideDeleted'),
        title: PR.tf('fx.diffHideDeletedTip'),
        onChange: function (value) {
          fx.setPref(fctx, 'hideDeleted', !!value);
        },
      })),
      diff.gitLogState === 'loading' ? h('span', { className: 'prfx-small prfx-muted' }, PR.tf('fx.diffLoadingCommits')) : null,
      diff.error ? h('span', { className: 'prfx-small prfx-err' }, diff.error) : null,
    )));
  }

  /* ------------------------------------------------------------------ */
  /* inline deleted sentences hook (per section; no global panel anymore) */
  /* ------------------------------------------------------------------ */

  function renderDeletedSentences(section, fctx) {
    try {
      /* hideDeleted: 60-docview already skips hooks in the accepted view; guard for safety */
      if (fctx && fx.prefs(fctx).hideDeleted) return null;
      if (!section || !section.diff || !Array.isArray(section.diff.delSentences) || !section.diff.delSentences.length) return null;
      return h(
        'div',
        { className: 'prfx-diffbox', key: 'prfx-section-deleted-' + (section.id || '') },
        h(
          'div',
          { className: 'prfx-row' },
          h('b', null, PR.tf('fx.diffDeleted')),
          h('span', { className: 'prfx-badge prfx-badge-err' }, PR.tf('fx.diffDeletedCount', { n: section.diff.delSentences.length })),
        ),
        h(
          'div',
          { className: 'prfx-dellist' },
          section.diff.delSentences.map(function (item, index) {
            return h(
              'div',
              { key: 'prfx-sdel-' + index, className: 'prfx-delrow' },
              h('span', { className: 'prfx-deltext' }, item && item.text ? item.text : ''),
              h('span', { className: 'prfx-delsection' }, (item && item.file ? item.file : '') + (item && item.line ? ':' + item.line : '')),
            );
          }),
        ),
      );
    } catch (error) {
      return null;
    }
  }

  /* ------------------------------------------------------------------ */
  /* mode controller                                                     */
  /* ------------------------------------------------------------------ */

  function handleModeChange(mode, fctx) {
    if (!fctx) fctx = fx._latest;
    if (mode === 'diff') {
      ensureGitLog(fctx, false);
      return;
    }
    // leaving diff mode: the App only sets state.mode, so restore the plain document
    restorePlainDocument(fctx);
  }

  PR.hooks.onModeChange = function (mode, fctx) {
    handleModeChange(mode, fctx || fx._latest);
  };

  function DiffController(props) {
    var fctx = props.fctx;
    var ctxRef = fx.useLatest(fctx);
    var mode = fx.mode(fctx);
    var projectRoot = fx.projectRoot(fctx);
    var relPath = fx.relPath(fctx);
    var docHash = (fx.doc(fctx) && fx.doc(fctx).hash) || '';
    var prevModeRef = React.useRef(mode);
    var prevKeyRef = React.useRef('');

    React.useEffect(
      function () {
        var key = projectRoot + '|' + relPath;
        if (prevKeyRef.current !== '' && prevKeyRef.current !== key) resetState();
        prevKeyRef.current = key;
        var previous = prevModeRef.current;
        prevModeRef.current = mode;
        if (mode === 'diff') {
          ensureGitLog(ctxRef.current, false);
          return;
        }
        if (previous === 'diff') restorePlainDocument(ctxRef.current);
      },
      [mode, projectRoot, relPath],
    );

    React.useEffect(
      function () {
        // diff built, then the user reloads the document: drop stale diff state
        if (diff.lastBuilt && mode !== 'diff') restorePlainDocument(ctxRef.current);
      },
      [docHash],
    );

    return null;
  }

  /* ------------------------------------------------------------------ */
  /* registration                                                        */
  /* ------------------------------------------------------------------ */

  var renderDeletedSentencesHook = renderDeletedSentences;
  PR.hooks.renderDeletedSentences = renderDeletedSentencesHook;

  PR.diffFeature = {
    start: function (fctx, source) {
      startDiff(fctx || fx._latest, source);
    },
    reloadGitLog: function (fctx) {
      ensureGitLog(fctx || fx._latest, true);
    },
    sourceText: sourceText,
  };

  fx.registerFeature('diff', {
    id: 'diff',
    order: 30,
    belowToolbar: function (fctx) {
      if (fctx) fx._latest = fctx;
      return fx.guard('diff.toolbar', h(DiffToolbar, { fctx: fctx, key: 'prfx-diff-toolbar' }));
    },
    overlays: function (fctx) {
      if (fctx) fx._latest = fctx;
      return fx.guard('diff.overlays', h(DiffController, { fctx: fctx, key: 'prfx-diff-controller' }));
    },
    hooks: {
      renderDeletedSentences: renderDeletedSentencesHook,
    },
  });
})();

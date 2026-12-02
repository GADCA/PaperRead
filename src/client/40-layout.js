/*
 * ============================================================================
 *  PaperRead — page shell, toolbar, landing page, extension contract
 * ============================================================================
 *
 *  FEATURE EXTENSION CONTRACT (round 2 — supersedes v1; feature owner agreed)
 *  ------------------------------------------------------------------------
 *  Feature modules (src/client/80-*.js ... 85-*.js) register themselves:
 *
 *      PR.features.translation = {
 *        id: 'translation',
 *        order: 20,                         // optional, default 1000
 *        toolbar(fctx)        -> node|null, // appended to the top toolbar
 *        toolbarRight(fctx)   -> node|null, // appended to the right toolbar group
 *        belowToolbar(fctx)   -> node|null, // strip under the toolbar
 *        sidebarPanel(fctx)   -> node|null, // top of the outline column
 *        rightPanel(fctx)     -> node|null, // right column (e.g. 85-chat.js);
 *                                           // the column only exists while at
 *                                           // least one feature returns a node
 *        rightPanelWidth      -> number?,   // initial px (240–560) for the column
 *                                           // when the user has no stored width
 *        overlays(fctx)       -> node|null, // last inside the page root (dialogs)
 *        init(app)            -> cleanup|void, // once after mount
 *        hooks: { ... },                    // see below
 *      };
 *
 *  Rendering order = registration order (stable sort on `order`). Every slot is
 *  optional, and a throwing feature is contained (console.warn) instead of
 *  breaking the reader. `fctx` is:
 *
 *      { state, actions, t, api, PR, store, app }
 *
 *  state (store snapshot, 30-state.js):
 *      { project, doc, annotations, warnings, mode:'read'|'diff', prefs,
 *        translation, diff, settings, selection, loading, error, toast,
 *        activeSection, focusSectionId, lastProject, localeRevision }
 *    - translation/diff/settings/selection are feature-owned shapes:
 *        translation = { jobId?, state?, done?, total?,
 *                        units:{ [unitId]: { zh, zhRuns? } }, errors?, ... }
 *        (round 2: docview always rebuilds ZH runs from `zh` with the correct
 *         container runs — `zhRuns` is accepted but ignored for rendering)
 *        diff        = { summary?, source?, ... } (state.doc carries the
 *                      diff-augmented Doc; see CONTRACT.md §3)
 *    - prefs keys owned here (persisted in localStorage paperread.prefs):
 *        showZh, showSentences, onlyChanges, tocCollapsed, gutter, serif,
 *        readerFontSize (12–24, default 16 — document content EN+ZH/KaTeX/
 *        captions/tables/algorithms), uiFontSize (12–18, default 14 — round 3
 *        second tier: toolbar/outline/panels/settings/chat/buttons), tocWidth
 *        (220–520, default 300), rightWidth (240–560, default 360), focusMode
 *        (default false), hideDeleted (default false — diff accepted view).
 *      The root element exposes both tiers as CSS variables `--pr-font-size`
 *      (reader) and `--pr-ui-font-size` (UI); `.pr-root` font-size is the UI
 *      tier so feature modules can use plain em units inside the chrome.
 *    - focusSectionId is runtime state: when prefs.focusMode is on, the reader
 *      renders only that section's subtree ('' = full document, '__root' =
 *      front matter only).
 *    - selection (round 3, reader-owned, shared with features):
 *        { blockId, sectionId, sentenceKeys:[data-sid strings], text, quote,
 *          sectionPath:[], line } | null
 *      sentenceKeys are the exact `data-sid` attribute values rendered by
 *      60-docview (blockId:i, blockId:itemIndex:i for list items,
 *      blockId:cap:i for captions, blockId:stepIndex:i for algorithm steps).
 *      60-docview adds `pr-selected` to EN+ZH spans whose data-sid is in
 *      sentenceKeys; selection persists across clicks/scroll/focus and is
 *      cleared only by a new selection, clearSelection(), Esc, or a
 *      document/mode switch (never by feature modules other than those).
 *
 *  actions (30-state.js, shared mutable object):
 *      setDoc, setAnnotations, setTranslation, setDiff, setSettings,
 *      setSelection(sel|null), clearSelection(), setLoading, setActiveSection,
 *      setProject, setWarnings, setError, clearError, setMode, setPref,
 *      toast(msg,type), dismissToast, openProjectDialog, openLastProject,
 *      loadPath/openPath, loadTexFile, reload, refreshAnnotations,
 *      openAnnotationEditor(blockId), scrollToBlock(blockId),
 *      scrollToSection(sectionId), setReaderFontSize(px), setUiFontSize(px),
 *      toggleFocusMode(next?), setFocusSection(id), showFullDocument(),
 *      setTocWidth(px), setRightWidth(px)
 *
 *  Per-node hooks consulted by the document renderer (60-docview.js), direct
 *  `PR.hooks.<name>` first, then each feature's `hooks.<name>` in order:
 *      openAnnotationEditor(blockId, fctx)
 *      buildZhRuns(block, sentence, zh, fctx) -> Inline[]  (block.runs is the
 *          container's real run array, also for captions/list/algorithm steps)
 *      renderBlockAfter(block, fctx) -> node
 *      renderSentenceExtra(sentence, block, fctx) -> node
 *      renderDeletedSentences(section, fctx) -> node     (diff mode; skipped
 *          entirely when prefs.hideDeleted is on)
 *      renderMetaExtra(fctx) -> node
 *      renderSectionAfter(section, fctx) -> node
 *      getZhUnitId(block, sentence, extra) -> string      (optional override)
 *  Notification hooks: onProjectOpen(info,fctx), onDocumentLoaded(doc,bundle,
 *      fctx), onModeChange(mode,fctx), onAnnotationsChanged(list,fctx),
 *      onAppMounted(fctx), onFocusSection(sectionId,fctx),
 *      onSelectionChange(selection,fctx).
 *
 *  init(app) receives { store, actions, PR, h, api, getState, getFctx } and may
 *  return a cleanup function. Feature modules are free to add keys to the
 *  shared `actions` object at init time; the shell reads them lazily on click.
 * ============================================================================
 */
(function () {
  'use strict';

  function renderFeatureSlots(features, slotName, fctx, wrapperClass) {
    const nodes = [];
    features.forEach(function (feature) {
      const fn = feature && feature[slotName];
      if (typeof fn !== 'function') return;
      let node;
      try {
        node = fn(fctx);
      } catch (error) {
        PR.warn('feature ' + feature.id + '.' + slotName + ' failed', error);
        return;
      }
      if (node === null || node === undefined || node === false) return;
      const wrapperProps = {
        key: feature.id + ':' + slotName,
        className: PR.util.cls(wrapperClass, wrapperClass && wrapperClass + '-' + feature.id),
        'data-feature-slot': wrapperClass ? feature.id : undefined,
      };
      nodes.push(
        wrapperClass
          ? h('span', wrapperProps, node)
          : h(React.Fragment, { key: feature.id + ':' + slotName }, node),
      );
    });
    return nodes;
  }

  function projectDisplayName(project, aliases) {
    if (!project) return '';
    const custom =
      typeof PR.lookupProjectAlias === 'function'
        ? PR.lookupProjectAlias(aliases, project.root)
        : aliases && project.root && typeof aliases[project.root] === 'string'
          ? aliases[project.root].trim()
          : '';
    if (custom) return custom;
    if (project.mainRelPath) {
      const base = PR.util.stripExt(PR.util.baseName(project.mainRelPath));
      if (base && base.toLowerCase() !== 'main') return base;
    }
    return PR.util.baseName(project.root) || project.root;
  }

  /** First feature-provided default width for the right column (round 2). */
  function featureRightPanelWidth(features) {
    for (let i = 0; i < features.length; i++) {
      const width = features[i] && features[i].rightPanelWidth;
      if (typeof width === 'number' && isFinite(width)) {
        return PR.util.clamp(width, 240, 560);
      }
    }
    return 0;
  }

  /**
   * Draggable vertical divider for the resizable layout (round 2).
   * During a drag the parent updates the CSS variable directly (no store write,
   * no document re-render); the final width is committed on pointer up.
   */
  function PRDivider(props) {
    const opts = props || {};
    const dragRef = React.useRef(null);
    const draggingState = React.useState(false);
    const dragging = draggingState[0];
    const setDragging = draggingState[1];
    function handleDown(event) {
      if (event.button !== undefined && event.button !== 0) return;
      const startValue = typeof opts.value === 'number' ? opts.value : 0;
      dragRef.current = { x: event.clientX, start: startValue, invert: !!opts.invert, latest: startValue };
      setDragging(true);
      try {
        if (event.currentTarget.setPointerCapture) event.currentTarget.setPointerCapture(event.pointerId);
      } catch (error) {
        /* pointer capture is best effort */
      }
      if (event.preventDefault) event.preventDefault();
    }
    function handleMove(event) {
      const drag = dragRef.current;
      if (!drag) return;
      const delta = (event.clientX - drag.x) * (drag.invert ? -1 : 1);
      drag.latest = Math.round(drag.start + delta);
      if (typeof opts.onLive === 'function') opts.onLive(drag.latest);
    }
    function handleUp(event) {
      const drag = dragRef.current;
      if (!drag) return;
      dragRef.current = null;
      setDragging(false);
      try {
        if (event && event.currentTarget && event.currentTarget.releasePointerCapture) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      } catch (error) {
        /* ignore */
      }
      if (typeof opts.onCommit === 'function') opts.onCommit(drag.latest);
    }
    return h('div', {
      className: 'pr-divider',
      role: 'separator',
      'aria-orientation': 'vertical',
      'aria-label': opts.title || '',
      title: opts.title || '',
      'data-dragging': dragging ? 'true' : undefined,
      onPointerDown: handleDown,
      onPointerMove: handleMove,
      onPointerUp: handleUp,
      onPointerCancel: handleUp,
      onDoubleClick: function () {
        if (typeof opts.onReset === 'function') opts.onReset();
      },
    });
  }

  /* ------------------------------------------------------------------ toolbar */

  PR.Toolbar = function Toolbar(props) {
    const state = props.state;
    const actions = props.actions;
    const fctx = props.fctx;
    const features = props.features || [];
    const project = state.project;
    const doc = state.doc;
    const git = project && project.git;
    const projectName = projectDisplayName(project, state.projectAliases);
    const mainRel = (doc && doc.relPath) || (project && project.mainRelPath) || '';
    const toolbarNodes = renderFeatureSlots(features, 'toolbar', fctx, 'pr-toolbar-slot');
    const rightNodes = renderFeatureSlots(features, 'toolbarRight', fctx, 'pr-toolbar-slot');

    const fontControl = doc
      ? h(
          'span',
          { className: 'pr-toolbar-appearance', key: 'appearance' },
          h('span', { className: 'pr-toolbar-group-label' }, PR.t('toolbar.fontSize')),
          h(PR.FontSizeControl, {
            value: state.prefs.readerFontSize,
            min: 12,
            max: 24,
            defaultValue: 16,
            onChange: function (next) {
              if (typeof actions.setReaderFontSize === 'function') actions.setReaderFontSize(next);
              else actions.setPref('readerFontSize', next);
            },
          }),
        )
      : null;

    return h(
      'div',
      { className: 'pr-toolbar', role: 'toolbar' },
      h(
        'div',
        { className: 'pr-toolbar-group pr-toolbar-group-project' },
        project
          ? h(
              PR.Button,
              {
                variant: 'default',
                size: 'sm',
                icon: 'home',
                title: PR.t('toolbar.homeTip'),
                onClick: function () {
                  if (typeof actions.goHome === 'function') actions.goHome();
                  else actions.openProjectDialog();
                },
              },
              PR.t('toolbar.home'),
            )
          : h(
              PR.Button,
              {
                variant: 'default',
                size: 'sm',
                icon: 'folder',
                title: PR.t('toolbar.openProject'),
                onClick: function () {
                  actions.openProjectDialog();
                },
              },
              PR.t('toolbar.openProject'),
            ),
        project
          ? h(
              'div',
              { className: 'pr-project-chip', title: project.root },
              h('span', { className: 'pr-project-name' }, projectName),
              mainRel ? h('span', { className: 'pr-project-file' }, mainRel) : null,
              git && git.isRepo
                ? h(
                    'span',
                    {
                      className: PR.util.cls('pr-git', git.dirty && 'pr-git-dirty'),
                      title: PR.t('toolbar.branch') + ': ' + (git.branch || '') + (git.dirty ? ' · ' + PR.t('toolbar.dirty') : ''),
                    },
                    h('span', { className: 'pr-git-dot' }),
                    git.branch || 'git',
                  )
                : null,
            )
          : h('span', { className: 'pr-muted' }, PR.t('toolbar.noProject')),
        doc ? h('span', { className: 'pr-toolbar-sep pr-toolbar-sep-inner', key: 'sep-inner' }) : null,
        doc
          ? h(
              'div',
              { className: 'pr-seg', role: 'group', 'aria-label': PR.t('toolbar.mode') },
              h(
                'button',
                {
                  type: 'button',
                  className: PR.util.cls('pr-seg-btn', state.mode === 'read' && 'pr-seg-on'),
                  title: PR.t('toolbar.reading'),
                  onClick: function () {
                    actions.setMode('read');
                  },
                },
                h(PR.Icon, { name: 'bookOpen', size: 16 }),
                h('span', null, PR.t('toolbar.reading')),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: PR.util.cls('pr-seg-btn', state.mode === 'diff' && 'pr-seg-on'),
                  title: PR.t('toolbar.diff'),
                  onClick: function () {
                    actions.setMode('diff');
                  },
                },
                h(PR.Icon, { name: 'compare', size: 16 }),
                h('span', null, PR.t('toolbar.diff')),
              ),
            )
          : null,
        doc
          ? h(
              PR.Button,
              {
                size: 'sm',
                icon: 'focus',
                variant: 'ghost',
                className: state.prefs.focusMode ? 'pr-btn-active' : undefined,
                title: PR.t('toolbar.focusTitle'),
                onClick: function () {
                  if (typeof actions.toggleFocusMode === 'function') actions.toggleFocusMode();
                },
              },
              state.prefs.focusMode ? PR.t('toolbar.focusOn') : PR.t('toolbar.focusMode'),
            )
          : null,
        doc && state.prefs.focusMode && state.focusSectionId
          ? h(
              PR.Button,
              {
                size: 'sm',
                icon: 'expand',
                variant: 'ghost',
                title: PR.t('doc.showFull'),
                onClick: function () {
                  if (typeof actions.toggleFocusMode === 'function') actions.toggleFocusMode(false);
                  else if (typeof actions.showFullDocument === 'function') actions.showFullDocument();
                },
              },
              PR.t('toolbar.showFull'),
            )
          : null,
      ),
      h('span', { className: 'pr-toolbar-sep', key: 'sep-workflow' }),
      h('div', { className: 'pr-toolbar-group pr-toolbar-center' }, toolbarNodes),
      h('span', { className: 'pr-toolbar-sep', key: 'sep-system' }),
      h(
        'div',
        { className: 'pr-toolbar-group pr-toolbar-right' },
        fontControl,
        state.loading
          ? h(
              'span',
              { className: 'pr-toolbar-loading', title: state.loading.label },
              h(PR.Spinner, { size: 14 }),
              h('span', { className: 'pr-toolbar-loading-label' }, state.loading.label),
            )
          : null,
        h(PR.IconButton, {
          icon: 'reload',
          title: PR.t('toolbar.reload'),
          disabled: !!state.loading,
          onClick: function () {
            actions.reload();
          },
        }),
        h(PR.IconButton, {
          icon: state.theme === 'dark' ? 'sun' : 'moon',
          title: state.theme === 'dark' ? PR.t('toolbar.themeLight') : PR.t('toolbar.themeDark'),
          onClick: function () {
            if (typeof actions.toggleTheme === 'function') actions.toggleTheme();
          },
        }),
        rightNodes,
      ),
    );
  };

  /* -------------------------------------------------------------- error banner */

  PR.ErrorBanner = function ErrorBanner(props) {
    const error = props.error;
    if (!error) return null;
    const message = typeof error === 'string' ? error : error.message || String(error);
    const details = error && Array.isArray(error.detail) ? error.detail.filter(function (item) { return typeof item === 'string'; }) : [];
    return h(
      'div',
      { className: 'pr-errorbanner', role: 'alert' },
      h(PR.Icon, { name: 'warn', size: 15 }),
      h(
        'div',
        { className: 'pr-errorbanner-body' },
        h('div', { className: 'pr-errorbanner-title' }, PR.t('error.title')),
        h('div', { className: 'pr-errorbanner-msg' }, message),
        details.length
          ? h(
              'ul',
              { className: 'pr-errorbanner-details' },
              details.slice(0, 5).map(function (item, index) {
                return h('li', { key: index }, item);
              }),
            )
          : null,
      ),
      props.onRetry
        ? h(
            PR.Button,
            {
              size: 'sm',
              variant: 'ghost',
              onClick: props.onRetry,
            },
            PR.t('error.retryLoad'),
          )
        : null,
      h(PR.IconButton, { icon: 'close', title: PR.t('app.dismiss'), onClick: props.onDismiss }),
    );
  };

  /* ------------------------------------------------------------- landing page */

  function splitProjectPath(rawPath) {
    const clean = String(rawPath || '').replace(/[\\/]+$/, '');
    if (!clean) return { name: '', dir: '' };
    const sepIdx = Math.max(clean.lastIndexOf('\\'), clean.lastIndexOf('/'));
    if (sepIdx < 0) return { name: clean, dir: '' };
    return {
      name: clean.slice(sepIdx + 1) || clean,
      dir: clean.slice(0, sepIdx) || '',
    };
  }

  PR.UserGuideModal = function UserGuideModal(props) {
    const open = !!(props && props.open);
    const onClose = props && props.onClose;
    if (!open) return null;
    const sections = [
      ['landing.guideS1Title', 'landing.guideS1Body'],
      ['landing.guideS2Title', 'landing.guideS2Body'],
      ['landing.guideS3Title', 'landing.guideS3Body'],
      ['landing.guideS4Title', 'landing.guideS4Body'],
      ['landing.guideS5Title', 'landing.guideS5Body'],
      ['landing.guideS6Title', 'landing.guideS6Body'],
    ];
    return h(
      PR.Modal,
      {
        open: true,
        title: PR.t('landing.guideTitle'),
        width: 720,
        onClose: onClose,
        footer: h(
          PR.Button,
          { variant: 'primary', size: 'sm', onClick: onClose },
          PR.t('app.close'),
        ),
      },
      h(
        'div',
        { className: 'pr-guide-body' },
        h('p', { className: 'pr-guide-intro' }, PR.t('landing.guideIntro')),
        h(
          'div',
          { className: 'pr-guide-list' },
          sections.map(function (entry) {
            return h(
              'section',
              { className: 'pr-guide-sec', key: entry[0] },
              h('h3', { className: 'pr-guide-sec-title' }, PR.t(entry[0])),
              h('p', { className: 'pr-guide-sec-text' }, PR.t(entry[1])),
            );
          }),
        ),
      ),
    );
  };

  PR.Landing = function Landing(props) {
    const state = props.state;
    const actions = props.actions;
    const pathState = React.useState('');
    const manualPath = pathState[0];
    const setManualPath = pathState[1];
    const guideState = React.useState(false);
    const guideOpen = guideState[0];
    const setGuideOpen = guideState[1];
    const ctxState = React.useState(null); /* { path, x, y } */
    const ctxMenu = ctxState[0];
    const setCtxMenu = ctxState[1];
    const renameState = React.useState(null); /* { path, value } */
    const renameDraft = renameState[0];
    const setRenameDraft = renameState[1];
    const ctxMenuRef = React.useRef(null);
    const renameInputRef = React.useRef(null);

    React.useEffect(
      function () {
        if (!ctxMenu) return undefined;
        function closeMenu() {
          setCtxMenu(null);
        }
        function onMouseDown(event) {
          if (ctxMenuRef.current && event.target && ctxMenuRef.current.contains(event.target)) return;
          closeMenu();
        }
        function onKeyDown(event) {
          if (event && event.key === 'Escape') closeMenu();
        }
        document.addEventListener('mousedown', onMouseDown, true);
        document.addEventListener('keydown', onKeyDown, true);
        window.addEventListener('scroll', closeMenu, true);
        window.addEventListener('blur', closeMenu);
        return function () {
          document.removeEventListener('mousedown', onMouseDown, true);
          document.removeEventListener('keydown', onKeyDown, true);
          window.removeEventListener('scroll', closeMenu, true);
          window.removeEventListener('blur', closeMenu);
        };
      },
      [ctxMenu],
    );

    React.useEffect(
      function () {
        if (renameDraft && renameInputRef.current && typeof renameInputRef.current.focus === 'function') {
          renameInputRef.current.focus();
          if (typeof renameInputRef.current.select === 'function') renameInputRef.current.select();
        }
      },
      [renameDraft && renameDraft.path],
    );

    const aliases = (state.projectAliases && typeof state.projectAliases === 'object') ? state.projectAliases : {};
    const recentList = Array.isArray(state.recentProjects) && state.recentProjects.length
      ? state.recentProjects
      : state.lastProject || PR.getLastProject()
        ? [state.lastProject || PR.getLastProject()]
        : [];
    const loadingLabel = state.loading ? state.loading.label || PR.t('app.loading') : '';

    function handlePathSubmit(event) {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      const trimmed = String(manualPath || '').trim().replace(/^["']|["']$/g, '');
      if (!trimmed || state.loading) return;
      actions.openPath(trimmed);
    }

    function openCardContextMenu(event, itemPath) {
      event.preventDefault();
      event.stopPropagation();
      const vw = typeof window !== 'undefined' ? window.innerWidth || 1200 : 1200;
      const vh = typeof window !== 'undefined' ? window.innerHeight || 800 : 800;
      const menuW = 196;
      const menuH = 172;
      const x = Math.min(Math.max(8, event.clientX || 0), Math.max(8, vw - menuW - 8));
      const y = Math.min(Math.max(8, event.clientY || 0), Math.max(8, vh - menuH - 8));
      setCtxMenu({ path: itemPath, x: Math.round(x), y: Math.round(y) });
    }

    function startRenameProject(itemPath) {
      const info = splitProjectPath(itemPath);
      const existingAlias =
        typeof PR.lookupProjectAlias === 'function'
          ? PR.lookupProjectAlias(aliases, itemPath)
          : (aliases[itemPath] && aliases[itemPath].trim()) || '';
      const currentName = existingAlias || info.name || itemPath;
      setCtxMenu(null);
      setRenameDraft({ path: itemPath, value: currentName });
    }

    function commitRenameProject() {
      if (!renameDraft) return;
      const targetPath = renameDraft.path;
      const info = splitProjectPath(targetPath);
      const rawVal = String(renameDraft.value || '').trim();
      const effectiveAlias = rawVal && rawVal !== info.name ? rawVal : '';
      setRenameDraft(null);
      if (typeof actions.renameProject === 'function') {
        actions.renameProject(targetPath, effectiveAlias);
      }
      if (typeof actions.toast === 'function') {
        actions.toast(PR.t('landing.recentRenamed'), 'success');
      }
    }

    function copyProjectPath(itemPath) {
      setCtxMenu(null);
      const text = String(itemPath || '');
      if (!text) return;
      if (PR.fx && typeof PR.fx.copyText === 'function') {
        PR.fx.copyText(text).then(function (ok) {
          if (typeof actions.toast === 'function') {
            actions.toast(ok ? PR.t('landing.recentPathCopied') : text, ok ? 'success' : 'info');
          }
        });
      } else if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(function () {
          if (typeof actions.toast === 'function') actions.toast(PR.t('landing.recentPathCopied'), 'success');
        }).catch(function () {});
      }
    }

    function removeProjectFromRecent(itemPath) {
      setCtxMenu(null);
      if (renameDraft && renameDraft.path === itemPath) setRenameDraft(null);
      if (typeof actions.removeRecentProject === 'function') {
        actions.removeRecentProject(itemPath);
      }
      if (typeof actions.toast === 'function') {
        actions.toast(PR.t('landing.recentRemoved'), 'info');
      }
    }

    return h(
      'div',
      { className: 'pr-landing' },
      h(
        'div',
        { className: 'pr-landing-card' },
        h(
          'div',
          { className: 'pr-landing-top' },
          h(
            'div',
            { className: 'pr-landing-brand' },
            h('div', { className: 'pr-logo' }, h(PR.Icon, { name: 'bookOpen', size: 20 })),
            h('span', { className: 'pr-landing-brand-name' }, PR.t('app.name')),
          ),
          h(
            'div',
            { className: 'pr-landing-top-actions' },
            h(
              PR.Button,
              {
                variant: 'ghost',
                size: 'sm',
                icon: 'help',
                className: 'pr-guide-btn',
                title: PR.t('landing.guideTip'),
                onClick: function () {
                  setGuideOpen(true);
                },
              },
              PR.t('landing.guideBtn'),
            ),
            h(PR.IconButton, {
              icon: state.theme === 'dark' ? 'sun' : 'moon',
              title: state.theme === 'dark' ? PR.t('toolbar.themeLight') : PR.t('toolbar.themeDark'),
              onClick: function () {
                if (typeof actions.toggleTheme === 'function') actions.toggleTheme();
              },
            }),
          ),
        ),
        h(
          'div',
          { className: 'pr-landing-hero' },
          h('h1', { className: 'pr-landing-greeting' }, PR.t('landing.greeting')),
        ),
        state.error
          ? h(PR.ErrorBanner, {
              error: state.error,
              onDismiss: actions.clearError,
              onRetry: function () {
                actions.openLastProject();
              },
            })
          : null,
        h(
          'form',
          { className: 'pr-landing-openbar', onSubmit: handlePathSubmit },
          h(
            PR.Button,
            {
              variant: 'primary',
              size: 'md',
              icon: 'folder',
              disabled: !!state.loading,
              onClick: function () {
                actions.openProjectDialog();
              },
            },
            state.loading ? loadingLabel : PR.t('landing.pick'),
          ),
          h('input', {
            type: 'text',
            className: 'pr-path-input',
            value: manualPath,
            disabled: !!state.loading,
            placeholder: PR.t('landing.pathPlaceholder'),
            onChange: function (event) {
              setManualPath(event.target.value);
            },
          }),
          h(
            PR.Button,
            {
              type: 'submit',
              size: 'md',
              disabled: !!state.loading || !String(manualPath || '').trim(),
            },
            PR.t('landing.openPath'),
          ),
        ),
        recentList.length
          ? h(
              'div',
              { className: 'pr-recent' },
              h('div', { className: 'pr-recent-label' }, PR.t('landing.recent')),
              h(
                'div',
                { className: 'pr-recent-list' },
                recentList.map(function (itemPath) {
                  const info = splitProjectPath(itemPath);
                  const customName =
                    typeof PR.lookupProjectAlias === 'function'
                      ? PR.lookupProjectAlias(aliases, itemPath)
                      : aliases[itemPath] && aliases[itemPath].trim()
                        ? aliases[itemPath].trim()
                        : '';
                  const displayName = customName || info.name || itemPath;
                  const isRenaming = !!(renameDraft && renameDraft.path === itemPath);
                  return h(
                    'div',
                    {
                      role: 'button',
                      tabIndex: isRenaming || state.loading ? -1 : 0,
                      className: PR.util.cls('pr-recent-card', isRenaming && 'pr-recent-card-editing', state.loading && 'pr-recent-card-disabled'),
                      key: itemPath,
                      'data-project-path': itemPath,
                      title: itemPath,
                      onClick: function () {
                        if (isRenaming || state.loading) return;
                        actions.openPath(itemPath);
                      },
                      onKeyDown: function (event) {
                        if (isRenaming || state.loading) return;
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          actions.openPath(itemPath);
                        }
                      },
                      onContextMenu: function (event) {
                        openCardContextMenu(event, itemPath);
                      },
                    },
                    h('span', { className: 'pr-recent-icon' }, h(PR.Icon, { name: 'book', size: 17 })),
                    h(
                      'span',
                      { className: 'pr-recent-meta' },
                      isRenaming
                        ? h('input', {
                            ref: renameInputRef,
                            type: 'text',
                            className: 'pr-recent-rename-input',
                            value: renameDraft.value,
                            placeholder: PR.t('landing.recentRenamePh'),
                            onClick: function (event) {
                              event.stopPropagation();
                            },
                            onChange: function (event) {
                              const val = event.target.value;
                              setRenameDraft(function (prev) {
                                return prev ? { path: prev.path, value: val } : null;
                              });
                            },
                            onKeyDown: function (event) {
                              event.stopPropagation();
                              if (event.key === 'Enter') {
                                event.preventDefault();
                                commitRenameProject();
                              } else if (event.key === 'Escape') {
                                event.preventDefault();
                                setRenameDraft(null);
                              }
                            },
                            onBlur: commitRenameProject,
                          })
                        : h('span', { className: 'pr-recent-name' }, displayName),
                      h('span', { className: 'pr-recent-dir' }, customName ? itemPath : info.dir || itemPath),
                    ),
                    !isRenaming
                      ? h(
                          'span',
                          { className: 'pr-recent-cta' },
                          h('span', null, PR.t('landing.openRecent')),
                          h(PR.Icon, { name: 'arrowRight', size: 14 }),
                        )
                      : null,
                  );
                }),
              ),
            )
          : null,
        typeof PR.StatsCard === 'function'
          ? h(
              React.Fragment,
              null,
              h('div', { className: 'pr-landing-divider' }),
              h(PR.StatsCard, { key: 'landing-stats', embedded: true }),
            )
          : null,
      ),
      ctxMenu
        ? h(
            'div',
            {
              ref: ctxMenuRef,
              className: 'pr-ctxmenu',
              role: 'menu',
              style: { left: ctxMenu.x + 'px', top: ctxMenu.y + 'px' },
              onContextMenu: function (event) {
                event.preventDefault();
              },
            },
            h(
              'button',
              {
                type: 'button',
                role: 'menuitem',
                className: 'pr-ctxmenu-item',
                onClick: function () {
                  const target = ctxMenu.path;
                  setCtxMenu(null);
                  actions.openPath(target);
                },
              },
              h(PR.Icon, { name: 'bookOpen', size: 15 }),
              h('span', null, PR.t('landing.recentOpen')),
            ),
            h(
              'button',
              {
                type: 'button',
                role: 'menuitem',
                className: 'pr-ctxmenu-item',
                onClick: function () {
                  startRenameProject(ctxMenu.path);
                },
              },
              h(PR.Icon, { name: 'annotate', size: 15 }),
              h('span', null, PR.t('landing.recentRename')),
            ),
            h(
              'button',
              {
                type: 'button',
                role: 'menuitem',
                className: 'pr-ctxmenu-item',
                onClick: function () {
                  copyProjectPath(ctxMenu.path);
                },
              },
              h(PR.Icon, { name: 'copy', size: 15 }),
              h('span', null, PR.t('landing.recentCopyPath')),
            ),
            h('div', { className: 'pr-ctxmenu-sep' }),
            h(
              'button',
              {
                type: 'button',
                role: 'menuitem',
                className: 'pr-ctxmenu-item pr-ctxmenu-item-danger',
                onClick: function () {
                  removeProjectFromRecent(ctxMenu.path);
                },
              },
              h(PR.Icon, { name: 'trash', size: 15 }),
              h('span', null, PR.t('landing.recentRemove')),
            ),
          )
        : null,
      h(PR.UserGuideModal, {
        open: guideOpen,
        onClose: function () {
          setGuideOpen(false);
        },
      }),
    );
  };

  /* ------------------------------------------------------------- page shell -- */

  PR.LayoutApp = function LayoutApp() {
    const store = PR.getStore();
    const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot);
    const actions = PR.getActions();
    const readingRef = React.useRef(null);
    const initRef = React.useRef(false);
    const features = PR.featureList();
    const fctx = {
      state: state,
      actions: actions,
      t: PR.t,
      api: PR.api,
      PR: PR,
      store: store,
      app: PR.appContext || null,
    };

    /* expose imperative helpers used by feature modules / actions */
    React.useEffect(
      function () {
        function readerEl() {
          return readingRef.current;
        }
        function selectorSafe(value) {
          return String(value == null ? '' : value).replace(/(["\\])/g, '\\$1');
        }
        PR.appContext = {
          store: store,
          actions: actions,
          readerEl: readerEl,
          scrollToBlock: function (blockId) {
            const el = readerEl();
            if (!el || !blockId) return false;
            const target = el.querySelector('[data-block-id="' + selectorSafe(blockId) + '"]');
            if (!target) return false;
            try {
              target.scrollIntoView({ block: 'center', behavior: 'smooth' });
            } catch (error) {
              target.scrollIntoView();
            }
            return true;
          },
          scrollToSection: function (sectionId) {
            const el = readerEl();
            if (!el) return false;
            if (!sectionId || sectionId === '__root') {
              el.scrollTo ? el.scrollTo({ top: 0, behavior: 'smooth' }) : (el.scrollTop = 0);
              return true;
            }
            const target = el.querySelector('[data-pr-sec="' + selectorSafe(sectionId) + '"]');
            if (!target) return false;
            try {
              target.scrollIntoView({ block: 'start', behavior: 'smooth' });
            } catch (error) {
              target.scrollIntoView();
            }
            return true;
          },
        };
        return function () {
          PR.appContext = null;
        };
      },
      [store, actions],
    );

    /* run feature init() exactly once */
    React.useEffect(function () {
      if (initRef.current) return undefined;
      initRef.current = true;
      const cleanups = [];
      features.forEach(function (feature) {
        if (!feature || typeof feature.init !== 'function') return;
        try {
          const cleanup = feature.init({
            store: store,
            actions: actions,
            PR: PR,
            h: h,
            api: PR.api,
            getState: function () {
              return store.getSnapshot();
            },
            getFctx: PR.getFctx,
          });
          if (typeof cleanup === 'function') cleanups.push(cleanup);
        } catch (error) {
          PR.warn('feature ' + feature.id + '.init failed', error);
        }
      });
      PR.runHook('onAppMounted', PR.getFctx(), []);
      return function () {
        cleanups.reverse().forEach(function (cleanup) {
          try {
            cleanup();
          } catch (error) {
            PR.warn('feature cleanup failed', error);
          }
        });
      };
    }, []);

    /* Auto-open the host-configured default project once when this is a fresh
     * session (no lastProject in localStorage). The reader never auto-opens
     * lastProject — that stays behind the explicit "open recent" action. */
    const autoOpenRef = React.useRef(false);
    React.useEffect(function () {
      if (autoOpenRef.current) return undefined;
      autoOpenRef.current = true;
      PR.bootstrapDefaultProject().catch(PR.util.noop);
      return undefined;
    }, []);

    /* ---- round 2: resizable layout + right-panel extension point ---------- */
    const rootElRef = React.useRef(null);
    const rightPanelNodes = renderFeatureSlots(features, 'rightPanel', fctx);
    const hasRightPanel = rightPanelNodes.length > 0;
    const hasRightPanelRef = React.useRef(false);
    hasRightPanelRef.current = hasRightPanel;
    const featureRightWidth = featureRightPanelWidth(features);
    const tocWidth = PR.util.clamp(state.prefs.tocWidth, 220, 520);
    const rightWidth = PR.util.clamp(state.prefs.rightWidth, 240, 560);
    const readerFontSize = PR.util.clamp(state.prefs.readerFontSize || 16, 12, 24);
    /* round 3: second font tier — UI chrome / outline / panels / chat */
    const uiFontSize = PR.util.clamp(state.prefs.uiFontSize || 14, 12, 18);

    /* Round 3: Esc clears the persistent reader selection (the feature layer may
     * also clear it for its popup; both are idempotent). */
    React.useEffect(
      function () {
        function handleKey(event) {
          if (event.key !== 'Escape') return;
          const snapshot = store.getSnapshot();
          if (!snapshot.selection) return;
          if (typeof actions.clearSelection === 'function') actions.clearSelection();
        }
        if (typeof document !== 'undefined' && document.addEventListener) {
          document.addEventListener('keydown', handleKey);
        }
        return function () {
          if (typeof document !== 'undefined' && document.removeEventListener) {
            document.removeEventListener('keydown', handleKey);
          }
        };
      },
      [store, actions],
    );

    /* A feature-provided rightPanelWidth is the initial width only when the user
     * has no stored preference yet. */
    const rightDefaultApplied = React.useRef(false);
    React.useEffect(
      function () {
        if (rightDefaultApplied.current || !hasRightPanel || !featureRightWidth) return undefined;
        rightDefaultApplied.current = true;
        const pref = store.getSnapshot().prefs;
        if (pref.rightWidth === PR.DEFAULT_PREFS.rightWidth && typeof actions.setRightWidth === 'function') {
          actions.setRightWidth(featureRightWidth);
        }
        return undefined;
      },
      [hasRightPanel, featureRightWidth],
    );

    function setLiveLayoutVar(name, px) {
      const el = rootElRef.current;
      if (!el) return;
      el.style.setProperty(name, Math.round(px) + 'px');
    }

    /* Clamp the side columns when the window shrinks: the right column gives way
     * first, then the outline; the reader keeps a ~420px minimum. */
    React.useEffect(function () {
      function clampLayoutWidths() {
        const el = rootElRef.current;
        const containerWidth =
          (el && el.clientWidth) || (typeof window !== 'undefined' ? window.innerWidth : 0) || 0;
        if (!containerWidth) return;
        const snapshot = store.getSnapshot();
        const prefs = snapshot.prefs || {};
        const hasRight = !!hasRightPanelRef.current;
        const minReader = 480;
        let nextToc = PR.util.clamp(prefs.tocWidth, 220, 520);
        let nextRight = hasRight ? PR.util.clamp(prefs.rightWidth, 240, 560) : 0;
        const collapsedToc = !!prefs.tocCollapsed;
        const tocSpace = collapsedToc ? 0 : nextToc;
        if (tocSpace + nextRight + minReader > containerWidth) {
          nextRight = Math.max(0, Math.min(nextRight, containerWidth - tocSpace - minReader));
        }
        if (!collapsedToc && nextToc + nextRight + minReader > containerWidth) {
          nextToc = Math.max(220, Math.min(nextToc, containerWidth - nextRight - minReader));
        }
        if (!collapsedToc && nextToc !== prefs.tocWidth && typeof actions.setTocWidth === 'function') {
          actions.setTocWidth(nextToc);
        }
        if (hasRight && nextRight !== prefs.rightWidth && typeof actions.setRightWidth === 'function') {
          actions.setRightWidth(nextRight);
        }
      }
      clampLayoutWidths();
      if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('resize', clampLayoutWidths);
      return function () {
        if (typeof window !== 'undefined' && window.removeEventListener) {
          window.removeEventListener('resize', clampLayoutWidths);
        }
      };
    }, []);

    const toastEl = h(PR.ToastHost, { toast: state.toast, onDismiss: actions.dismissToast });
    const overlayNodes = renderFeatureSlots(features, 'overlays', fctx);
    const styleEl = h('style', null, PR.cssText());
    /* vendored KaTeX stylesheet (served by the host plugin; no CDN) */
    const katexEl = h('link', { key: 'katex-css', rel: 'stylesheet', href: PR.katexCssHref ? PR.katexCssHref() : '/paperread/assets/katex/katex.min.css' });

    /* One stable root keeps feature overlays (controllers/dialogs) mounted while
     * switching between the onboarding page and the reader. */
    let content;
    if (!state.project) {
      content = h(PR.Landing, { state: state, actions: actions });
    } else {
      const belowNodes = renderFeatureSlots(features, 'belowToolbar', fctx);
      const sidebarTopNodes = renderFeatureSlots(features, 'sidebarTop', fctx);
      const sidebarNodes = renderFeatureSlots(features, 'sidebarPanel', fctx);
      const tocCollapsed = !!state.prefs.tocCollapsed;
      const showProgress = !!state.loading && state.loading.kind !== 'project';
      content = h(
        React.Fragment,
        null,
        h(PR.Toolbar, { state: state, actions: actions, features: features, fctx: fctx }),
        belowNodes.length ? h('div', { className: 'pr-featurebar' }, belowNodes) : null,
        h(
          'div',
          { className: 'pr-main' },
          tocCollapsed
            ? null
            : h(
                'aside',
                { className: 'pr-sidebar', 'aria-label': PR.t('toc.title') },
                h(
                  'div',
                  { className: 'pr-sidebar-head' },
                  h('div', { className: 'pr-sidebar-title' }, PR.t('toc.title')),
                  h(PR.IconButton, {
                    icon: 'panelClose',
                    title: PR.t('toc.collapse'),
                    onClick: function () {
                      actions.setPref('tocCollapsed', true);
                    },
                  }),
                ),
                sidebarTopNodes.length ? h('div', { className: 'pr-sidebar-top' }, sidebarTopNodes) : null,
                sidebarNodes.length ? h('div', { className: 'pr-sidebar-extra' }, sidebarNodes) : null,
                h(PR.Toc, { state: state, actions: actions, fctx: fctx, scrollRef: readingRef }),
              ),
          tocCollapsed
            ? null
            : h(PRDivider, {
                key: 'div-toc',
                value: tocWidth,
                title: PR.t('toolbar.toggleToc') + ' / ' + PR.t('toolbar.dragHint'),
                onLive: function (px) {
                  setLiveLayoutVar('--pr-toc-width', PR.util.clamp(px, 220, 520));
                },
                onCommit: function (px) {
                  if (typeof actions.setTocWidth === 'function') actions.setTocWidth(px);
                },
                onReset: function () {
                  if (typeof actions.setTocWidth === 'function') actions.setTocWidth(300);
                },
              }),
          h(
            'div',
            { className: 'pr-readerpane', ref: readingRef },
            tocCollapsed
              ? h(PR.IconButton, {
                  icon: 'panelOpen',
                  title: PR.t('toc.expand'),
                  className: 'pr-toc-reopen',
                  onClick: function () {
                    actions.setPref('tocCollapsed', false);
                  },
                })
              : null,
            showProgress ? h('div', { className: 'pr-progress' }, h('div', { className: 'pr-progress-bar' })) : null,
            state.error
              ? h(PR.ErrorBanner, {
                  error: state.error,
                  onDismiss: actions.clearError,
                  onRetry: function () {
                    actions.reload();
                  },
                })
              : null,
            h(PR.DocView, { state: state, actions: actions, fctx: fctx }),
          ),
          hasRightPanel
            ? h(PRDivider, {
                key: 'div-right',
                value: rightWidth,
                invert: true,
                title: PR.t('toolbar.rightPanel'),
                onLive: function (px) {
                  setLiveLayoutVar('--pr-right-width', PR.util.clamp(px, 240, 560));
                },
                onCommit: function (px) {
                  if (typeof actions.setRightWidth === 'function') actions.setRightWidth(px);
                },
                onReset: function () {
                  const reset =
                    featureRightWidth || (PR.DEFAULT_PREFS && PR.DEFAULT_PREFS.rightWidth) || 360;
                  if (typeof actions.setRightWidth === 'function') actions.setRightWidth(reset);
                },
              })
            : null,
          hasRightPanel
            ? h(
                'aside',
                { className: 'pr-rightpanel', 'aria-label': PR.t('toolbar.rightPanel') },
                h('div', { className: 'pr-rightpanel-body' }, rightPanelNodes),
              )
            : null,
        ),
      );
    }

    return h(
      'div',
      {
        className: PR.util.cls('pr-root', !state.project && 'pr-onboarding'),
        ref: rootElRef,
        style: {
          '--pr-font-size': readerFontSize + 'px',
          '--pr-ui-font-size': uiFontSize + 'px',
          '--pr-toc-width': tocWidth + 'px',
          '--pr-right-width': rightWidth + 'px',
        },
      },
      styleEl,
      katexEl,
      content,
      overlayNodes,
      toastEl,
    );
  };
})();

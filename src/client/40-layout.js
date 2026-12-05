/*
 * ============================================================================
 *  PaperThink — page shell, toolbar, landing page, extension contract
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
 *        { blockId, sectionId, scope?, sentenceKeys:[string], text, quote,
 *          sectionPath:[], line } | null
 *      Reader sentenceKeys are the exact `data-sid` values rendered by
 *      60-docview. Annotation previews carry their own scope and sentence keys.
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
    if (project.demo) return PR.t('tour.sample');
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
      'data-divider-side': opts.invert ? 'chat' : 'outline',
      role: 'separator',
      'aria-orientation': 'vertical',
      'aria-label': opts.title || '',
      'data-pr-hint': opts.title || '',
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
    const workflowNodes = renderFeatureSlots(features, 'workflowTools', fctx);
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
                variant: 'ghost',
                size: 'sm',
                icon: h(PR.AppIcon, { size: 32 }),
                className: 'pr-toolbar-home',
                'aria-label': PR.t('toolbar.home'),
                title: PR.t('toolbar.homeTip'),
                onClick: function () {
                  if (typeof actions.goHome === 'function') actions.goHome();
                  else actions.openProjectDialog();
                },
              },
              PR.t('app.name'),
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
              { className: 'pr-project-chip', 'data-pr-hint': project.root },
              h('span', { className: 'pr-project-name' }, projectName),
              mainRel ? h('span', { className: 'pr-project-file' }, mainRel) : null,
              h(PR.IconButton, {
                icon: 'reload',
                size: 'sm',
                className: 'pr-project-reload',
                title: PR.t('toolbar.reload'),
                disabled: !!state.loading,
                onClick: actions.reload,
              }),
              git && git.isRepo
                ? h(
                    'span',
                    {
                      className: PR.util.cls('pr-git', git.dirty && 'pr-git-dirty'),
                      'data-pr-hint': PR.t('toolbar.branch') + ': ' + (git.branch || '') + (git.dirty ? ' · ' + PR.t('toolbar.dirty') : ''),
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
              { className: 'pr-seg', role: 'group', 'aria-label': PR.t('toolbar.mode'), 'data-mode': state.mode },
              h('span', { className: 'pr-seg-indicator', 'aria-hidden': true }),
              h(
                'button',
                {
                  type: 'button',
                  className: PR.util.cls('pr-seg-btn', state.mode === 'read' && 'pr-seg-on'),
                  'data-pr-hint': PR.t('toolbar.reading'),
                  'aria-pressed': state.mode === 'read',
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
                  'data-tour-compare': true,
                  'data-pr-hint': PR.t('toolbar.diff'),
                  'aria-pressed': state.mode === 'diff',
                  'aria-expanded': state.mode === 'diff',
                  'aria-controls': PR.hasFeature('diff') ? 'pr-diff-tray' : undefined,
                  onClick: function () {
                    actions.setMode('diff');
                  },
                },
                h(PR.Icon, { name: 'compare', size: 16 }),
                h('span', null, PR.t('toolbar.diff')),
              ),
            )
          : null,
      ),
      doc ? h('span', { className: 'pr-toolbar-sep', 'aria-hidden': true }) : null,
      h('div', { className: 'pr-toolbar-group pr-toolbar-center' }, toolbarNodes,
        doc ? h('div', { className: 'pr-workflow-tools', role: 'group', 'aria-label': PR.t('toolbar.reviewTools') },
          h(PR.Button, {
            size: 'sm',
            icon: 'focus',
            variant: 'ghost',
            className: state.prefs.focusMode ? 'pr-btn-active' : undefined,
            title: PR.t('toolbar.focusMode'),
            hintDetail: PR.t('toolbar.focusTitle'),
            'aria-pressed': !!state.prefs.focusMode,
            onClick: () => actions.toggleFocusMode?.(),
          }, state.prefs.focusMode ? PR.t('toolbar.focusOn') : PR.t('toolbar.focusMode')),
          workflowNodes,
        ) : null,
      ),
      h(
        'div',
        { className: 'pr-toolbar-group pr-toolbar-right' },
        fontControl,
        state.loading
          ? h(
              'span',
              { className: 'pr-toolbar-loading', 'data-pr-hint': state.loading.label },
              h(PR.Spinner, { size: 14 }),
              h('span', { className: 'pr-toolbar-loading-label' }, state.loading.label),
            )
          : null,
        h(PR.IconButton, {
          icon: state.theme !== 'light' ? 'sun' : 'moon',
          title: state.theme !== 'light' ? PR.t('toolbar.themeLight') : PR.t('toolbar.themeDark'),
          onClick: function () {
            if (typeof actions.toggleTheme === 'function') actions.toggleTheme();
          },
        }),
        rightNodes,
        h(PR.IconButton, { icon: 'help', size: 'sm', title: PR.t('landing.guideBtn'), className: 'pr-reader-guide',
          onClick: () => props.onManual?.() }),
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

  const GUIDE_SECTIONS = [
    ['projects', 'bookOpen', ['open', 'switch', 'navigate']],
    ['reading', 'search', ['bilingual', 'lookup', 'retry']],
    ['review', 'check', ['note', 'approve', 'archive']],
    ['models', 'message', ['connect', 'pick', 'ask']],
    ['writing', 'manuscript', ['prepare', 'preview', 'history', 'recover']],
    ['compare', 'panelOpen', ['reference', 'filtered', 'focus']],
    ['appearance', 'settings', ['comfort', 'type', 'layout']],
    ['activity', 'clock', ['ranges', 'counts', 'copy']],
  ];

  PR.UserGuideModal = function UserGuideModal({ open, initialSection, onClose }) {
    const [active, setActive] = React.useState('projects');
    const details = React.useRef(null);
    React.useLayoutEffect(() => {
      if (open) setActive(GUIDE_SECTIONS.some(([id]) => id === initialSection) ? initialSection : 'projects');
    }, [open, initialSection]);
    React.useLayoutEffect(() => {
      if (details.current) details.current.scrollTop = 0;
    }, [active, open]);
    const [id, icon, topics] = GUIDE_SECTIONS.find(([name]) => name === active);
    const prefix = 'guide.' + id;

    function navigate(event) {
      const offset = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
      if (!offset && event.key !== 'Home' && event.key !== 'End') return;
      event.preventDefault();
      const current = GUIDE_SECTIONS.findIndex(([value]) => value === active);
      const last = GUIDE_SECTIONS.length - 1;
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? last : (current + offset + last + 1) % (last + 1);
      const [target] = GUIDE_SECTIONS[next];
      setActive(target);
      document.getElementById('pr-guide-tab-' + target)?.focus();
    }

    return h(PR.Modal, { open, title: PR.t('landing.guideTitle'), width: 880, onClose, className: 'pr-guide-dialog',
      footer: h(PR.Button, { size: 'sm', onClick: onClose }, PR.t('app.close')) },
    h('div', { className: 'pr-guide-body' },
      h('nav', { className: 'pr-guide-nav', role: 'tablist', 'aria-label': PR.t('guide.topics'), onKeyDown: navigate },
        GUIDE_SECTIONS.map(([name, mark]) => h(PR.Button, { key: name, id: 'pr-guide-tab-' + name, role: 'tab',
          size: 'sm', variant: 'ghost', icon: mark, 'aria-selected': active === name, 'aria-controls': 'pr-guide-active',
          tabIndex: active === name ? 0 : -1, onClick: () => setActive(name) }, PR.t('guide.' + name + '.title'))),
      ),
      h('div', { className: 'pr-guide-details', ref: details, role: 'tabpanel', id: 'pr-guide-active',
        tabIndex: 0, 'aria-labelledby': 'pr-guide-tab-' + id },
      h('article', { className: 'pr-guide-article', key: id },
        h('header', { className: 'pr-guide-topic-head' },
          h('span', { className: 'pr-guide-topic-icon' }, h(PR.Icon, { name: icon, size: 22 })),
          h('h2', null, PR.t(prefix + '.title')),
        ),
        topics.map((topic) => h('section', { key: topic, className: 'pr-guide-sec' },
          h('h3', null, PR.t(prefix + '.' + topic + '.title')),
          h('p', null, PR.t(prefix + '.' + topic + '.body')),
        )),
      )),
    ));
  };

  function trackCoverPointer(event) {
    if (event.pointerType !== 'mouse' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const target = event.currentTarget;
    const bounds = target.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width;
    const y = (event.clientY - bounds.top) / bounds.height;
    target.style.setProperty('--pr-cover-pointer-x', PR.util.clamp(2 * x - 1, -1, 1).toFixed(3));
    target.style.setProperty('--pr-cover-pointer-y', PR.util.clamp(2 * y - 1, -1, 1).toFixed(3));
    target.dataset.pointerActive = 'true';
  }

  function resetCoverPointer(event) {
    const target = event.currentTarget;
    target.style.removeProperty('--pr-cover-pointer-x');
    target.style.removeProperty('--pr-cover-pointer-y');
    delete target.dataset.pointerActive;
  }

  const coverPointerEvents = {
    onPointerMove: trackCoverPointer,
    onPointerLeave: resetCoverPointer,
    onPointerCancel: resetCoverPointer,
  };

  const COVER_PERIODS = [
    { id: 'dawn', hour: 5, x: 16, y: 45, disc: 65, cloudY: 61, cloudHeight: 205, sun: .7, softness: 54,
      base: '#f4f5f6', sky: '#b9c6d0', mid: '#e5e6e8', horizon: '#f1e3d6', light: '#fff3e5', glow: '#efcfac', core: '#fff7ec', cloud: '#f5f5f5' },
    { id: 'morning', hour: 7, x: 23, y: 25, disc: 39, cloudY: 40, cloudHeight: 158, cloudTilt: 8,
      base: '#f5f9fc', sky: '#97c9ee', mid: '#c8e6f9', horizon: '#f0f8fc', light: '#fffef1', glow: '#f3faff', core: '#fffefb' },
    { id: 'noon', hour: 11, x: 66, y: 18, disc: 42, cloudY: 48, cloudHeight: 125, cloudOpacity: .47, brilliance: 1,
      base: '#f6f8fa', sky: '#8ec7ed', mid: '#c9e6f7', horizon: '#f7f6ec', light: '#fff9dc', glow: '#ffebac', core: '#fffdef' },
    { id: 'afternoon', hour: 13, x: 79, y: 33, disc: 47, cloudY: 57, cloudHeight: 132, cloudTilt: -6, cloudOpacity: .73,
      base: '#f4f7fb', sky: '#9fbed8', mid: '#d3e5f4', horizon: '#edf4f8', light: '#fff9e9', glow: '#fff0cf', core: '#fff9e8', cloud: '#f7fbff' },
    { id: 'dusk', hour: 17, x: 84, y: 54, disc: 70, cloudY: 66, cloudHeight: 132, cloudTilt: -3, cloudOpacity: .69, sunset: 1, softness: 61,
      base: '#f5f2ef', sky: '#a0aec6', mid: '#d5c9d2', horizon: '#f8d4b8', light: '#ffc28c', glow: '#f9a378', core: '#ffe4b6', cloud: '#bcb4bd' },
    { id: 'night', hour: 19, x: 81, y: 22, disc: 55, cloudY: 69, cloudHeight: 120, night: 1, sun: 0,
      base: '#131a27', sky: '#0c1323', mid: '#18263d', horizon: '#22334d', light: '#6584b2', glow: '#526e9b', core: '#dbe9fb', cloud: '#293c55' },
  ];
  const COVER_TRANSITION_MINUTES = 30;
  const COVER_STAR_FIELDS = [
    ['far', 45, 1641, .9, 2.2],
    ['mid', 28, 3203, 1.45, 3.5],
    ['near', 15, 6117, 2.25, 5.6],
  ].map(([name, count, initialSeed, minSize, maxSize]) => {
    let seed = initialSeed;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const columns = Math.ceil(Math.sqrt(count * 2));
    const rows = Math.ceil(count / columns);
    return { name, stars: Array.from({ length: count }, (_, index) => {
      const duration = 2.9 + random() * (name === 'far' ? 10.5 : 6.9);
      return {
        left: (index % columns + .1 + random() * .8) / columns * 100 + '%',
        top: (Math.floor(index / columns) + .14 + random() * .72) / rows * 100 + '%',
        '--pr-star-size': (minSize + random() ** 1.4 * (maxSize - minSize)).toFixed(1) + 'px',
        '--pr-star-color': random() < .19 ? '#ffe6c4' : random() < .5 ? '#c8dfff' : '#f0f6ff',
        '--pr-star-rest': (.13 + random() * .38).toFixed(2),
        '--pr-star-peak': (.65 + random() * .35).toFixed(2),
        '--pr-star-period': duration.toFixed(2) + 's',
        '--pr-star-phase': (-random() * duration).toFixed(2) + 's',
      };
    }) };
  });
  const COVER_METEOR_ANGLE = 149;
  const COVER_METEOR_RADIANS = COVER_METEOR_ANGLE * Math.PI / 180;
  const COVER_METEORS = [
    { x: 77, y: 20, interval: 24, offset: 3.2, size: 1 },
    { x: 54, y: 31, interval: 37, offset: 12.6, size: .73 },
  ].map(({ x, y, interval, offset, size }) => ({
    left: x + '%', top: y + '%', '--pr-meteor-angle': COVER_METEOR_ANGLE + 'deg',
    '--pr-meteor-dx': Math.cos(COVER_METEOR_RADIANS), '--pr-meteor-dy': Math.sin(COVER_METEOR_RADIANS),
    '--pr-meteor-period': interval + 's', '--pr-meteor-delay': offset + 's', '--pr-meteor-size': size,
  }));

  const CoverNightSky = React.memo(function CoverNightSky() {
    return h('div', { className: 'pr-cover-night-sky' },
      COVER_STAR_FIELDS.map(({ name, stars }) => h('div', { key: name, className: 'pr-cover-stars pr-cover-stars-' + name },
        stars.map((style, index) => h('span', { key: index, className: 'pr-cover-star', style })),
      )),
      COVER_METEORS.map((style, index) => h('div', { key: index, className: 'pr-cover-meteor', style },
        h('i', { className: 'pr-cover-meteor-tail' }), h('i', { className: 'pr-cover-meteor-head' }),
      )),
    );
  });

  function coverLightAt(now) {
    const minute = now.getHours() * 60 + now.getMinutes();
    const nextIndex = COVER_PERIODS.findIndex((period) => minute < period.hour * 60);
    const next = COVER_PERIODS[nextIndex < 0 ? 0 : nextIndex];
    const current = COVER_PERIODS.at(nextIndex < 0 ? -1 : nextIndex - 1);
    const untilNext = (next.hour * 60 - minute + 24 * 60) % (24 * 60);
    const progress = Math.max(0, 1 - (untilNext - now.getSeconds() / 60) / COVER_TRANSITION_MINUTES);
    const nightMinute = minute < 5 * 60 ? minute + 24 * 60 : minute;
    const moonProgress = (current.night || next.night) ?
      PR.util.clamp((nightMinute - 19 * 60 + now.getSeconds() / 60) / 600, 0, 1) : 0;
    return { current, next, progress, moonProgress };
  }

  function projectCoverLight(scene, lightX, lightY) {
    if (!scene) return { x: lightX + '%', y: lightY + '%', matrix: 'none' };

    // Use screen pixels in an orthographic view of upright lettering and a floor.
    // The light's depth behind the letters appears as this vertical distance.
    const depth = scene.height * .4;
    const x = scene.skyWidth * lightX / 100;
    // The light must sit above the entire glyph plane. Reserve room for the
    // setting sun so rays still reach the floor at narrow window sizes.
    const y = Math.min(scene.skyHeight * lightY / 100, scene.top - depth - scene.height * .44);
    const lightHeight = scene.top + scene.height - y - depth;
    const localLightX = x - scene.left;

    // With the origin at the lower-left foot of the type, v is negative above
    // the floor. Intersect the ray with the floor, then project back to screen:
    // (u', v') = ((L*u + Sx*v)/(L+v), -depth*v/(L+v)).
    const matrix = `matrix3d(1,0,0,0,${localLightX / lightHeight},${-depth / lightHeight},0,${1 / lightHeight},0,0,1,0,0,0,0,1)`;
    return { x: x + 'px', y: y + 'px', matrix };
  }

  function coverLightStyles(current, next, progress, scene, moonProgress) {
    const blend = progress * progress * (3 - 2 * progress);
    const number = (key, fallback = 0) => {
      const start = current[key] ?? fallback;
      return start + ((next[key] ?? fallback) - start) * blend;
    };
    const color = (key, fallback = '#fff') => {
      const start = current[key] ?? fallback;
      const end = next[key] ?? fallback;
      return blend && start !== end ? 'color-mix(in srgb, ' + start + ', ' + end + ' ' + (blend * 100) + '%)' : start;
    };
    const night = number('night');
    const daylight = current.night ? next : current;
    const moon = COVER_PERIODS.at(-1);
    const sunLight = projectCoverLight(scene, night ? daylight.x : number('x'), night ? daylight.y + 10 * night : number('y'));
    const moonLight = projectCoverLight(scene, 71 + 17 * moonProgress, 27 - 12 * Math.sin(Math.PI * moonProgress));
    const sunOpacity = number('sun', 1) * Math.max(0, 1 - night * 1.7);
    const moonOpacity = night * Math.max(0, (night - .32) / .68);
    return {
      '--pr-cover-base': color('base'),
      '--pr-cover-sky': color('sky'),
      '--pr-cover-mid': color('mid'),
      '--pr-cover-horizon': color('horizon'),
      '--pr-cover-light': color('light'),
      '--pr-cover-glow': color('glow'),
      '--pr-cover-disc': color('core'),
      '--pr-cover-cloud': color('cloud'),
      '--pr-cover-sun-x': sunLight.x,
      '--pr-cover-sun-y': sunLight.y,
      '--pr-cover-moon-x': moonLight.x,
      '--pr-cover-moon-y': moonLight.y,
      '--pr-cover-moon-size': moon.disc + 'px',
      '--pr-cover-disc-size': number('disc') + 'px',
      '--pr-cover-disc-softness': number('softness', 72) + '%',
      '--pr-cover-cloud-height': number('cloudHeight') + 'px',
      '--pr-cover-cloud-y': number('cloudY') + '%',
      '--pr-cover-cloud-cast': number('cloudTilt') + 'deg',
      '--pr-cover-cloud-opacity': number('cloudOpacity', .86),
      '--pr-cover-sun': sunOpacity,
      '--pr-cover-moon': moonOpacity,
      '--pr-cover-night': night,
      '--pr-cover-sunset': number('sunset'),
      '--pr-cover-brilliance': number('brilliance'),
      '--pr-cover-sun-projection': sunLight.matrix,
      '--pr-cover-moon-projection': moonLight.matrix,
    };
  }

  PR.Landing = function Landing(props) {
    const state = props.state;
    const actions = props.actions;
    const [coverLight, setCoverLight] = React.useState(() => coverLightAt(new Date()));
    const { current, next, progress, moonProgress } = coverLight;
    const coverPeriod = current.id;
    const [scene, setScene] = React.useState(null);
    const landingRef = React.useRef(null);
    const sceneryRef = React.useRef(null);
    const scriptRef = React.useRef(null);
    const refreshEdgesRef = React.useRef(null);
    const projectUsage = PR.stats.useProjectUsage();
    const coverStyle = coverLightStyles(current, next, progress, scene, moonProgress);
    const dimCover = state.theme === 'comfort' || Number(coverStyle['--pr-cover-night']) >= .42;
    const pathState = React.useState('');
    const manualPath = pathState[0];
    const setManualPath = pathState[1];
    const ctxState = React.useState(null); /* { path, x, y } */
    const ctxMenu = ctxState[0];
    const setCtxMenu = ctxState[1];
    const renameState = React.useState(null); /* { path, value } */
    const renameDraft = renameState[0];
    const setRenameDraft = renameState[1];
    const ctxMenuRef = React.useRef(null);
    const renameInputRef = React.useRef(null);

    React.useEffect(function () {
      const scenery = sceneryRef.current;
      const script = scriptRef.current;
      if (!scenery || !script) return undefined;
      const measure = function () {
        const sky = scenery.getBoundingClientRect();
        const type = script.getBoundingClientRect();
        if (!sky.width || !sky.height || !type.height) return;
        const dimensions = {
          skyWidth: sky.width, skyHeight: sky.height,
          left: type.left - sky.left, top: type.top - sky.top, height: type.height,
        };
        setScene((previous) => previous && Object.keys(dimensions).every((key) => previous[key] === dimensions[key]) ? previous : dimensions);
      };
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(scenery);
      observer.observe(script);
      window.addEventListener('resize', measure);
      return function () {
        observer.disconnect();
        window.removeEventListener('resize', measure);
      };
    }, []);

    React.useLayoutEffect(function () {
      const landing = landingRef.current;
      if (!landing) return undefined;
      let frame = 0;
      const refreshEdges = () => {
        if (frame) return;
        frame = window.requestAnimationFrame(() => {
          frame = 0;
          PR.paintCoverEdges(landing);
        });
      };
      refreshEdgesRef.current = refreshEdges;
      const observer = new ResizeObserver(refreshEdges);
      observer.observe(landing);
      observer.observe(sceneryRef.current);
      landing.addEventListener('load', refreshEdges, true);
      document.fonts?.addEventListener('loadingdone', refreshEdges);
      window.addEventListener('resize', refreshEdges);
      return () => {
        observer.disconnect();
        landing.removeEventListener('load', refreshEdges, true);
        document.fonts?.removeEventListener('loadingdone', refreshEdges);
        window.removeEventListener('resize', refreshEdges);
        window.cancelAnimationFrame(frame);
        refreshEdgesRef.current = null;
      };
    }, []);

    React.useLayoutEffect(function () {
      refreshEdgesRef.current?.();
    });

    React.useEffect(function () {
      const refresh = function () {
        if (document.hidden) return;
        const light = coverLightAt(new Date());
        setCoverLight((previous) => previous.current === light.current && previous.progress === light.progress &&
          previous.moonProgress === light.moonProgress ? previous : light);
      };
      const timer = window.setInterval(refresh, 1000);
      window.addEventListener('focus', refresh);
      document.addEventListener('visibilitychange', refresh);
      return function () {
        window.clearInterval(timer);
        window.removeEventListener('focus', refresh);
        document.removeEventListener('visibilitychange', refresh);
      };
    }, []);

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
      { ref: landingRef, className: 'pr-landing', 'data-cover-period': coverPeriod, 'data-cover-dim': dimCover ? 'true' : undefined, style: coverStyle, ...coverPointerEvents },
      h('div', { className: 'pr-cover-scenery', 'aria-hidden': 'true', ref: sceneryRef },
        Number(coverStyle['--pr-cover-night']) > 0 ? h(CoverNightSky) : null,
        h('div', { className: 'pr-cover-glow pr-cover-sun-glow' }),
        h('div', { className: 'pr-cover-glow pr-cover-moon-glow' }),
        h('div', { className: 'pr-cover-sun' }),
        h('div', { className: 'pr-cover-moon' }),
        h('div', { className: 'pr-cover-clouds-high' }),
        h('div', { className: 'pr-cover-clouds' }),
        h('div', { className: 'pr-cover-wisps' }),
      ),
      h(
        'div',
        { className: 'pr-landing-card' },
        h(
          'header',
          { className: 'pr-landing-top' },
          h(
            'div',
            { className: 'pr-landing-brand', ...coverPointerEvents },
            h(PR.AppIcon, { className: 'pr-logo', size: 46 }),
            h('span', { className: 'pr-landing-brand-name' }, PR.t('app.name')),
            h('span', { className: 'pr-landing-period' },
              h('span', { className: 'pr-landing-period-local' }, PR.t('landing.localLight') + ' · '),
              PR.t('landing.period.' + coverPeriod),
            ),
          ),
          h(
            'div',
            { className: 'pr-landing-top-actions' },
            PR.stats ? h(PR.Button, {
              variant: 'ghost',
              size: 'sm',
              icon: 'statistics',
              className: 'pr-landing-stats-btn',
              title: PR.tf('fx.statsTitle'),
              'aria-haspopup': 'dialog',
              onClick: function (event) { PR.stats.open(event.currentTarget); },
            }, PR.tf('fx.statsTitle')) : null,
            h(PR.TourHelp, { onStart: props.onTour, onManual: props.onManual, disabled: !!state.loading }),
            PR.settingsFeature?.Button ? h(PR.settingsFeature.Button) : null,
            h(PR.IconButton, {
              icon: state.theme !== 'light' ? 'sun' : 'moon',
              title: state.theme !== 'light' ? PR.t('toolbar.themeLight') : PR.t('toolbar.themeDark'),
              onClick: function () {
                if (typeof actions.toggleTheme === 'function') actions.toggleTheme();
              },
            }),
          ),
        ),
        h(
          'div',
          { className: 'pr-landing-hero', lang: 'en' },
          h('span', { className: 'pr-landing-emblem', 'aria-hidden': 'true' },
            h('span', { className: 'pr-landing-emblem-surface', 'data-cover-surface': 'emblem' },
              h('span', { className: 'pr-landing-emblem-art' },
                h(PR.AppIcon, { size: 110 }), h(PR.CoverEdge),
              ),
            ),
          ),
          h('div', { className: 'pr-landing-quote' },
            h('div', { className: 'pr-landing-lettering' },
              h('h1', { className: 'pr-landing-greeting' },
                h('span', { className: 'pr-landing-greeting-lead', 'data-cover-surface': 'ink' }, PR.t('landing.greeting'),
                  h('span', { className: 'pr-cover-baseline', 'aria-hidden': 'true' }), h(PR.CoverEdge)), ' ',
                h('span', { className: 'pr-landing-greeting-script', 'data-cover-surface': 'ink', ref: scriptRef }, PR.t('landing.greetingAccent'),
                  h('span', { className: 'pr-cover-baseline', 'aria-hidden': 'true' }), h(PR.CoverEdge)),
              ),
              scene ? h('div', { className: 'pr-landing-ground', 'aria-hidden': 'true' },
                h('span', { className: 'pr-landing-greeting-script pr-landing-projection pr-landing-projection-sun' }, PR.t('landing.greetingAccent')),
                h('span', { className: 'pr-landing-greeting-script pr-landing-projection pr-landing-projection-moon' }, PR.t('landing.greetingAccent')),
              ) : null,
            ),
          ),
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
          { className: 'pr-landing-openbar', 'data-cover-surface': 'glass', onSubmit: handlePathSubmit },
          h(
            PR.Button,
            {
              variant: 'primary',
              size: 'md',
              icon: 'folder',
              className: 'pr-landing-pick',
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
            'aria-label': PR.t('landing.pathLabel'),
            spellCheck: false,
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
          h(PR.CoverEdge),
        ),
        recentList.length
          ? h(
              'section',
              { className: 'pr-recent', 'aria-labelledby': 'pr-landing-recent-title' },
              h('h2', { id: 'pr-landing-recent-title', className: 'pr-recent-label' }, PR.t('landing.recent')),
              h(
                'div',
                { className: 'pr-recent-list', 'data-cover-surface': 'glass' },
                h(PR.CoverEdge),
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
                      className: PR.util.cls('pr-recent-card', isRenaming && 'pr-recent-card-editing', state.loading && 'pr-recent-card-disabled'),
                      key: itemPath,
                      'data-project-path': itemPath,
                      onClick: function () {
                        if (isRenaming || state.loading) return;
                        actions.openPath(itemPath);
                      },
                      onContextMenu: function (event) {
                        openCardContextMenu(event, itemPath);
                      },
                    },
                    h(isRenaming ? 'div' : 'button', {
                      className: 'pr-recent-open',
                      type: isRenaming ? undefined : 'button',
                      disabled: isRenaming ? undefined : !!state.loading,
                    },
                      h('span', { className: 'pr-recent-icon' }, h(PR.Icon, { name: 'book', size: 17 })),
                      h('span', { className: 'pr-recent-meta' },
                        isRenaming ? h('input', {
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
                      !isRenaming ? h('span', { className: 'pr-recent-cta' },
                          h('span', null, PR.t('landing.openRecent')),
                          h(PR.Icon, { name: 'arrowRight', size: 14 }),
                      ) : null,
                    ),
                    !isRenaming ? h(PR.stats.ProjectTime, { usage: projectUsage.get(PR.projectPathKey(itemPath)) }) : null,
                  );
                }),
              ),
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
    );
  };

  /* ------------------------------------------------------------- page shell -- */

  PR.LayoutApp = function LayoutApp() {
    const store = PR.getStore();
    const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot);
    const showProject = !!state.project && (!!state.doc || !state.loading);
    const actions = PR.getActions();
    const tour = PR.useGuidedTour(state, actions);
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
              target.scrollIntoView({ block: 'center', behavior: PR.motion.scroll() });
            } catch (error) {
              target.scrollIntoView();
            }
            return true;
          },
          scrollToSection: function (sectionId) {
            const el = readerEl();
            if (!el) return false;
            if (!sectionId || sectionId === '__root') {
              el.scrollTo ? el.scrollTo({ top: 0, behavior: PR.motion.scroll() }) : (el.scrollTop = 0);
              return true;
            }
            const target = el.querySelector('[data-pr-sec="' + selectorSafe(sectionId) + '"]');
            if (!target) return false;
            try {
              target.scrollIntoView({ block: 'start', behavior: PR.motion.scroll() });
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
    const rightPresent = PR.useMotionPresence(hasRightPanel);
    const lastRightNodes = React.useRef([]);
    if (hasRightPanel) lastRightNodes.current = rightPanelNodes;
    else if (!rightPresent) lastRightNodes.current = [];
    const hasRightPanelRef = React.useRef(false);
    hasRightPanelRef.current = hasRightPanel;
    const featureRightWidth = featureRightPanelWidth(features);
    const tocWidth = PR.util.clamp(state.prefs.tocWidth, 220, 520);
    const rightWidth = PR.util.clamp(state.prefs.rightWidth, 240, 560);
    const readerFontSize = PR.util.clamp(state.prefs.readerFontSize || 16, 12, 24);
    const leftMargin = PR.clampPref('readerMarginLeft', state.prefs.readerMarginLeft);
    const rightMargin = PR.clampPref('readerMarginRight', state.prefs.readerMarginRight);
    const marginTotal = leftMargin + rightMargin || 1;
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
        const tocSpace = collapsedToc ? 44 : nextToc;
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
    if (!showProject) {
      content = h(PR.Landing, { state: state, actions: actions, onTour: tour.start, onManual: tour.openManual });
    } else {
      const belowNodes = renderFeatureSlots(features, 'belowToolbar', fctx);
      const sidebarTopNodes = renderFeatureSlots(features, 'sidebarTop', fctx);
      const sidebarNodes = renderFeatureSlots(features, 'sidebarPanel', fctx);
      const tocCollapsed = !!state.prefs.tocCollapsed;
      const showProgress = !!state.loading && state.loading.kind !== 'project';
      content = h(
        React.Fragment,
        null,
        h(PR.Toolbar, { state: state, actions: actions, features: features, fctx: fctx, onManual: tour.openManual }),
        belowNodes,
        h(
          'div',
          { className: 'pr-main', 'data-outline-open': !tocCollapsed, 'data-chat-open': hasRightPanel },
          h('aside', { className: 'pr-sidebar', 'aria-label': PR.t('toc.title') },
            h('div', { className: 'pr-sidebar-head' },
              h(PR.IconButton, {
                icon: tocCollapsed ? 'panelOpen' : 'panelClose',
                title: PR.t(tocCollapsed ? 'toc.expand' : 'toc.collapse'),
                className: PR.util.cls('pr-sidebar-toggle', tocCollapsed && 'pr-toc-reopen'),
                'aria-expanded': !tocCollapsed,
                'aria-controls': 'pr-outline-content',
                onClick: () => actions.setPref('tocCollapsed', !tocCollapsed),
              }),
              h('div', { className: 'pr-sidebar-title', 'aria-hidden': tocCollapsed }, PR.t('toc.title')),
            ),
            h('div', {
                className: 'pr-sidebar-body', id: 'pr-outline-content',
                'aria-hidden': tocCollapsed, inert: tocCollapsed ? '' : undefined,
              },
                sidebarTopNodes.length ? h('div', { className: 'pr-sidebar-top' }, sidebarTopNodes) : null,
                sidebarNodes.length ? h('div', { className: 'pr-sidebar-extra' }, sidebarNodes) : null,
                h(PR.Toc, { state: state, actions: actions, fctx: fctx, scrollRef: readingRef }),
            ),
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
          rightPresent
            ? h(
                'aside',
                { className: 'pr-rightpanel', id: 'pr-chat-panel', 'aria-label': PR.t('toolbar.rightPanel'),
                  'aria-hidden': !hasRightPanel, inert: hasRightPanel ? undefined : '' },
                h('div', { className: 'pr-rightpanel-body' }, lastRightNodes.current),
              )
            : null,
        ),
      );
    }

    return h(
      'div',
      {
        className: PR.util.cls('pr-root', !showProject && 'pr-onboarding', showProject && state.project.demo && 'pr-demo-project'),
        ref: rootElRef,
        'data-comfort': state.theme === 'comfort' ? PR.comfortPalette(state.prefs.comfortPalette) : undefined,
        style: {
          '--pr-comfort-warmth': PR.clampPref('comfortWarmth', state.prefs.comfortWarmth) / 100,
          '--pr-font-size': readerFontSize + 'px',
          '--pr-reader-margin-left': leftMargin + 'px',
          '--pr-reader-margin-right': rightMargin + 'px',
          '--pr-reader-margin-left-share': leftMargin / marginTotal,
          '--pr-reader-margin-right-share': rightMargin / marginTotal,
          '--pr-ui-font-size': uiFontSize + 'px',
          '--pr-toc-width': tocWidth + 'px',
          '--pr-right-width': rightWidth + 'px',
        },
      },
      styleEl,
      katexEl,
      h('div', {
        key: showProject ? 'project' : 'home',
        className: PR.util.cls('pr-app-screen', showProject ? 'pr-app-screen-project' : 'pr-app-screen-home'),
      }, content),
      overlayNodes,
      tour.overlay,
      toastEl,
      h(PR.TooltipLayer, { rootRef: rootElRef }),
    );
  };
})();

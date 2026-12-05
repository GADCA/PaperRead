/*
 * PaperThink outline (TOC) column.
 *
 * - hierarchical section tree with LaTeX numbering (document order = pre-order)
 * - click jumps inside the reading pane (uses PR.appContext.scrollToSection)
 * - scroll-spy active section tracking (rAF-throttled scroll listener; local
 *   state only so the huge document subtree never re-renders on scroll)
 * - badges: translation presence, annotation count, diff change counts
 * - shared translation-unit helpers live here (loaded before 60-docview.js)
 */
(function () {
  'use strict';

  /* ------------------------------------------------- translation units helpers */

  /** Normalize `state.translation` to a { unitId: {zh,zhRuns?} } map. */
  PR.translationUnits = function (translation) {
    if (!translation || typeof translation !== 'object') return null;
    if (translation.units && typeof translation.units === 'object') return translation.units;
    if (translation.byUnit && typeof translation.byUnit === 'object') return translation.byUnit;
    /* A plain { unitId: zh } / { unitId: {zh} } map is also accepted. */
    const keys = Object.keys(translation);
    for (let i = 0; i < keys.length; i++) {
      const value = translation[keys[i]];
      if (keys[i].indexOf(':') >= 0 && (typeof value === 'string' || (value && typeof value === 'object'))) {
        return translation;
      }
    }
    return null;
  };

  /**
   * Resolve a translation unitId back to its blockId. Unit ids are
   *   blockId + ':' + sentence.i              (paragraphs / headings)
   *   blockId + ':' + itemIndex + ':' + i     (list items)
   *   blockId + ':cap:' + i                   (figure/table captions)
   * so we strip one or two trailing segments until a known block matches.
   */
  PR.resolveUnitBlockId = function (unitId, blockSection) {
    const id = String(unitId == null ? '' : unitId);
    if (!blockSection) return null;
    let cut = id.lastIndexOf(':');
    if (cut < 0) return null;
    let candidate = id.slice(0, cut);
    if (blockSection[candidate] !== undefined) return candidate;
    cut = candidate.lastIndexOf(':');
    if (cut < 0) return null;
    candidate = candidate.slice(0, cut);
    if (blockSection[candidate] !== undefined) return candidate;
    return null;
  };

  /* -------------------------------------------------------------------- badges */

  /**
   * Compute per-section badges for the outline.
   * @returns {{bySection:Object<string,{ann:number,zh:number,diff:object|null}>,
   *            root:{ann:number,zh:number,diff:object|null},
   *            totals:{ann:number,zh:number,diff:{mod:number,add:number,del:number}}}}
   */
  PR.buildTocBadges = function (doc, state) {
    const result = {
      bySection: {},
      root: { ann: 0, zh: 0, diff: null },
      totals: { ann: 0, zh: 0, diff: { mod: 0, add: 0, del: 0 } },
    };
    if (!doc) return result;
    const index = PR.util.docIndex(doc);
    function slot(sectionId) {
      if (!sectionId || sectionId === '__root') return result.root;
      if (!result.bySection[sectionId]) result.bySection[sectionId] = { ann: 0, zh: 0, diff: null };
      return result.bySection[sectionId];
    }

    /* annotations */
    const annotations = (state && state.annotations) || [];
    annotations.forEach(function (annotation) {
      if (!annotation || !annotation.blockId || annotation.anchorState === 'unresolved' || annotation.status === 'rejected') return;
      const sectionId = index.blockSection[annotation.blockId] || '__root';
      slot(sectionId).ann += 1;
      result.totals.ann += 1;
    });

    /* translation presence (sentence count per section) */
    const units = PR.translationUnits(state && state.translation);
    if (units) {
      Object.keys(units).forEach(function (unitId) {
        const blockId = PR.resolveUnitBlockId(unitId, index.blockSection);
        if (!blockId) return;
        slot(index.blockSection[blockId]).zh += 1;
        result.totals.zh += 1;
      });
    }

    /* diff counts */
    let diffSections = null;
    if (doc.diffSummary && doc.diffSummary.sections) diffSections = doc.diffSummary.sections;
    else if (state && state.diff && state.diff.summary && state.diff.summary.sections) diffSections = state.diff.summary.sections;
    else if (state && state.diff && state.diff.sections) diffSections = state.diff.sections;
    if (diffSections) {
      Object.keys(diffSections).forEach(function (sectionId) {
        const counts = diffSections[sectionId] || {};
        const mod = PR.util.toInt(counts.mod, 0);
        const add = PR.util.toInt(counts.add, 0);
        const del = PR.util.toInt(counts.del, 0);
        slot(sectionId).diff = { mod: mod, add: add, del: del };
        result.totals.diff.mod += mod;
        result.totals.diff.add += add;
        result.totals.diff.del += del;
      });
    } else if (state && state.mode === 'diff') {
      /* fall back to section augmentation on the diff document itself */
      (doc.sections || []).forEach(function walkSection(section) {
        if (!section) return;
        if (section.diff) {
          const mod = PR.util.toInt(section.diff.mod, 0);
          const add = PR.util.toInt(section.diff.add, 0);
          const del = PR.util.toInt(section.diff.del, 0);
          slot(section.id).diff = { mod: mod, add: add, del: del };
          result.totals.diff.mod += mod;
          result.totals.diff.add += add;
          result.totals.diff.del += del;
        }
        (section.children || []).forEach(walkSection);
      });
    }

    return result;
  };

  /* ---------------------------------------------------------------------- rows */

  function TocRow(props) {
    const depth = props.depth;
    const badges = props.badges || null;
    const indent = depth < 0 ? 0.55 : 0.55 + Math.min(depth, 5) * 0.9;
    const diff = badges && badges.diff;
    return h(
      'div',
      {
        className: PR.util.cls(
          'pr-toc-row',
          props.active && 'pr-toc-active',
          depth >= 0 && 'pr-toc-l' + Math.min(depth + 1, 5),
        ),
        role: 'button',
        'aria-current': props.active ? 'location' : undefined,
        'data-tour-section': props.sectionId,
        tabIndex: 0,
        style: { paddingLeft: indent + 'em' },
        'data-pr-hint': (props.number ? props.number + '  ' : '') + (props.title || ''),
        onClick: props.onClick,
        onKeyDown: function (event) {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            props.onClick();
          }
        },
      },
      h('span', { className: 'pr-toc-num' }, props.number || ''),
      h('span', { className: 'pr-toc-title' }, props.title || ''),
      badges && badges.zh
        ? h('span', { className: 'pr-toc-badge pr-toc-badge-zh', 'data-pr-hint': PR.t('toc.translated') }, '译')
        : null,
      badges && badges.ann
        ? h(
            'span',
            { className: 'pr-toc-badge pr-toc-badge-ann', 'data-pr-hint': PR.t('toc.annotations', { n: badges.ann }) },
            String(badges.ann),
          )
        : null,
      /* round 3: per-section added/deleted sentence counts (removed top strip) */
      diff && diff.add
        ? h(
            'span',
            {
              className: 'pr-toc-badge pr-toc-badge-add',
              'data-pr-hint': PR.t('toc.diffAddTitle', { n: diff.add }),
            },
            '+' + diff.add,
          )
        : null,
      diff && diff.del
        ? h(
            'span',
            {
              className: 'pr-toc-badge pr-toc-badge-del',
              'data-pr-hint': PR.t('toc.diffDelTitle', { n: diff.del }),
            },
            '-' + diff.del,
          )
        : null,
    );
  }

  /* ------------------------------------------------------------------ toc root */

  /** Does `section` contain `id` somewhere in its subtree? (focus highlight) */
  function sectionHasChild(section, id) {
    if (!section || !id) return false;
    const children = section.children || [];
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (!child) continue;
      if (child.id === id || sectionHasChild(child, id)) return true;
    }
    return false;
  }

  /* Round-3 diff total for the outline header. Kept as a plain function (not a
   * hook) so it can be computed after the `!doc` early return without breaking
   * the hook order of Toc between the empty and loaded states. */
  function computeDiffTotal(doc, state) {
    if (!state || state.mode !== 'diff') return null;
    const summary = (doc && doc.diffSummary) || (state.diff && state.diff.summary) || null;
    if (!summary) return null;
    const mod = PR.util.toInt(summary.mod, 0);
    const add = PR.util.toInt(summary.add, 0);
    const del = PR.util.toInt(summary.del, 0);
    if (!mod && !add && !del) return null;
    return { mod: mod, add: add, del: del };
  }

  PR.Toc = function Toc(props) {
    const state = props.state;
    const actions = props.actions;
    const scrollRef = props.scrollRef;
    const doc = state.doc;
    const activeIdState = React.useState('__root');
    const activeId = activeIdState[0];
    const setActiveId = activeIdState[1];
    const filterState = React.useState('');
    const filterText = filterState[0];
    const setFilterText = filterState[1];

    const entries = React.useMemo(
      function () {
        return doc ? PR.util.flattenSections(doc.sections || []) : [];
      },
      [doc],
    );

    const badges = React.useMemo(
      function () {
        return PR.buildTocBadges(doc, state);
      },
      [doc, state.annotations, state.translation, state.diff, state.mode],
    );

    const hasFront = !!(
      doc &&
      ((doc.rootBlocks && doc.rootBlocks.length) || (doc.meta && doc.meta.abstract && doc.meta.abstract.blocks && doc.meta.abstract.blocks.length))
    );

    const focusMode = !!state.prefs.focusMode;
    const collapsed = !!state.prefs.tocCollapsed;
    const focusedId = focusMode ? state.focusSectionId || '' : '';

    /* scroll spy: track which section anchor is at the top of the reading pane */
    React.useEffect(
      function () {
        const el = scrollRef && scrollRef.current;
        if (!el || !doc || collapsed) return undefined;
        let rafId = 0;
        let last = '';
        function measure() {
          rafId = 0;
          const anchors = el.querySelectorAll('[data-pr-sec]');
          if (!anchors.length) return;
          const paneTop = el.getBoundingClientRect().top;
          const threshold = paneTop + 72;
          let low = 0;
          let high = anchors.length - 1;
          while (low < high) {
            const middle = Math.ceil((low + high) / 2);
            if (anchors[middle].getBoundingClientRect().top <= threshold) low = middle;
            else high = middle - 1;
          }
          const current = anchors[low].getAttribute('data-pr-sec') || '';
          if (current !== last) {
            last = current;
            setActiveId(current);
          }
        }
        function onScroll() {
          if (!rafId) rafId = requestAnimationFrame(measure);
        }
        el.addEventListener('scroll', onScroll, { passive: true });
        let observer = null;
        if (typeof ResizeObserver === 'function' && el.firstElementChild) {
          try {
            observer = new ResizeObserver(onScroll);
            observer.observe(el.firstElementChild);
          } catch (error) {
            observer = null;
          }
        }
        measure();
        return function () {
          el.removeEventListener('scroll', onScroll);
          if (rafId) cancelAnimationFrame(rafId);
          if (observer) observer.disconnect();
        };
      },
      [doc, scrollRef, focusMode, focusedId, collapsed],
    );

    function jump(sectionId) {
      const targetId = sectionId || '__root';
      function markJump() {
        setActiveId(targetId);
        if (state.project && state.project.demo) PR.fx.emit('tour-outline', targetId);
      }
      /* Round 2: in focus mode a TOC click switches the focused section instead
       * of scrolling the full document; exiting is done from the focus banner or
       * the toolbar toggle. */
      if (state.prefs.focusMode) {
        const hostActions = PR.actions || actions || {};
        if (typeof hostActions.setFocusSection === 'function') {
          hostActions.setFocusSection(targetId);
          markJump();
          return;
        }
      }
      const app = PR.appContext;
      if (app && typeof app.scrollToSection === 'function') {
        if (app.scrollToSection(targetId)) {
          markJump();
          return;
        }
      }
      const el = scrollRef && scrollRef.current;
      if (!el) return;
      if (targetId === '__root') {
        el.scrollTop = 0;
        setActiveId('__root');
        return;
      }
      const target = el.querySelector('[data-pr-sec="' + String(targetId).replace(/(["\\])/g, '\\$1') + '"]');
      if (!target) return;
      try {
        target.scrollIntoView({ block: 'start', behavior: PR.motion.scroll() });
      } catch (error) {
        target.scrollIntoView();
      }
      markJump();
    }

    if (!doc) {
      return h('div', { className: 'pr-toc' }, h('div', { className: 'pr-toc-empty' }, PR.t('loading.document')));
    }

    const needle = filterText.trim().toLowerCase();
    const filtered = needle
      ? entries.filter(function (entry) {
          const section = entry.section;
          const title = String(section.title || '').toLowerCase();
          const number = String(section.number || '').toLowerCase();
          return title.indexOf(needle) >= 0 || number.indexOf(needle) >= 0;
        })
      : entries;

    const warnings = doc.warnings || [];
    const blocks = (doc.stats && doc.stats.blocks) || 0;

    /* round 3: one compact diff total line replaces the removed top chip strip.
     * NOTE: plain computation, not a hook — this runs after the `if (!doc) return`
     * above, so a hook here would change the hook count between the empty state
     * and the loaded state and crash React with error #310. */
    const diffTotal = computeDiffTotal(doc, state);

    return h(
      'div',
      { className: 'pr-toc' },
      diffTotal
        ? h(
            'div',
            { className: 'pr-toc-diffsum', 'data-pr-hint': PR.t('toc.diffTotalHint') },
            h(PR.Icon, { name: 'compare', size: 13 }),
            h('span', null, PR.t('diff.summary', diffTotal)),
          )
        : null,
      entries.length > 12
        ? h(
            'div',
            { className: 'pr-toc-filter' },
            h(PR.Icon, { name: 'search', size: 13 }),
            h('input', {
              className: 'pr-input',
              type: 'text',
              placeholder: PR.t('toc.filter'),
              value: filterText,
              onChange: function (event) {
                setFilterText(event.target.value);
              },
            }),
            filterText
              ? h(PR.IconButton, {
                  icon: 'close',
                  size: 'sm',
                  title: PR.t('app.cancel'),
                  onClick: function () {
                    setFilterText('');
                  },
                })
              : null,
          )
        : null,
      focusMode
        ? h(
            'div',
            { className: 'pr-toc-focus' },
            h(PR.Icon, { name: 'focus', size: 12 }),
            h('span', { className: 'pr-toc-focus-label' }, PR.t('toc.focused')),
            h(
              'button',
              {
                type: 'button',
                className: 'pr-toc-focus-exit',
                'data-pr-hint': PR.t('toc.focusHint'),
                onClick: function () {
                  const hostActions = PR.actions || actions || {};
                  if (typeof hostActions.toggleFocusMode === 'function') hostActions.toggleFocusMode(false);
                  else if (typeof hostActions.showFullDocument === 'function') hostActions.showFullDocument();
                },
              },
              PR.t('doc.showFull'),
            ),
          )
        : null,
      h(
        'div',
        { className: 'pr-toc-scroll' },
        hasFront
          ? h(TocRow, {
              key: '__root',
              depth: -1,
              number: '',
              title: PR.t('toc.front'),
              active: focusMode ? focusedId === '__root' : activeId === '__root',
              badges: badges.root,
              onClick: function () {
                jump('__root');
              },
            })
          : null,
        filtered.map(function (entry) {
          const section = entry.section;
          return h(TocRow, {
            key: section.id,
            sectionId: section.id,
            depth: entry.depth,
            number: section.number || '',
            title: section.title || '',
            active: focusMode
              ? focusedId === section.id || (focusedId && sectionHasChild(section, focusedId))
              : activeId === section.id,
            badges: badges.bySection[section.id] || null,
            onClick: function () {
              jump(section.id);
            },
          });
        }),
        !entries.length && !hasFront ? h('div', { className: 'pr-toc-empty' }, PR.t('toc.empty')) : null,
        needle && !filtered.length ? h('div', { className: 'pr-toc-empty' }, PR.t('app.empty')) : null,
      ),
      h(
        'div',
        { className: 'pr-toc-foot' },
        h('span', { className: 'pr-toc-stat' }, PR.t('toc.stats', { sections: entries.length, blocks: blocks })),
        warnings.length
          ? h(
              'button',
              {
                type: 'button',
                className: 'pr-toc-warn',
                'data-pr-hint': warnings.join('\n'),
                onClick: function () {
                  actions.toast(warnings[0], 'info');
                },
              },
              h(PR.Icon, { name: 'warn', size: 12 }),
              String(warnings.length),
            )
          : null,
      ),
    );
  };
})();

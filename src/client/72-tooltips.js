/* Shared hover and keyboard hints. The viewport owns their placement. */
(function () {
  'use strict';

  const hintAttribute = 'data-pr-hint';
  const hintSelector = '[' + hintAttribute + ']';
  const hintId = 'paperread-hint';
  const edge = 12;
  const gap = 9;

  function nearestRect(anchor, pointer) {
    if (pointer) {
      for (const rect of anchor.getClientRects()) {
        if (pointer.x >= rect.left && pointer.x <= rect.right && pointer.y >= rect.top && pointer.y <= rect.bottom) return rect;
      }
    }
    return anchor.getBoundingClientRect();
  }

  PR.TooltipLayer = function TooltipLayer(props) {
    const rootRef = props.rootRef;
    const cardRef = React.useRef(null);
    const [hint, setHint] = React.useState(null);

    React.useEffect(function () {
      const root = rootRef.current;
      if (!root) return undefined;
      let pending = 0;
      let leaving = 0;
      let requested = null;
      let visible = null;
      let pointerAnchor = null;
      let focusAnchor = null;
      const liveLabel = new MutationObserver(function () {
        const label = visible?.getAttribute(hintAttribute)?.trim();
        if (!label) return dismiss();
        const detail = visible.getAttribute('data-pr-hint-detail')?.trim() || '';
        setHint((previous) => previous?.anchor === visible ? { ...previous, label, detail } : previous);
      });

      function findAnchor(node) {
        const anchor = node && node.closest && node.closest(hintSelector);
        return anchor && root.contains(anchor) ? anchor : null;
      }

      function inCard(node) {
        return !!(node && node.nodeType && cardRef.current && cardRef.current.contains(node));
      }

      function dismiss() {
        window.clearTimeout(pending);
        window.clearTimeout(leaving);
        liveLabel.disconnect();
        visible = requested = null;
        setHint(null);
      }

      function show(anchor, pointer, delay, focusedControl) {
        window.clearTimeout(leaving);
        if (requested === anchor && !focusedControl) return;
        window.clearTimeout(pending);
        requested = anchor;
        pending = window.setTimeout(function () {
          const label = anchor.getAttribute(hintAttribute)?.trim();
          if (!label || !anchor.isConnected) return dismiss();
          visible = anchor;
          liveLabel.disconnect();
          liveLabel.observe(anchor, { attributes: true, attributeFilter: [hintAttribute, 'data-pr-hint-detail'] });
          setHint({ anchor, label, pointer, focusedControl, detail: anchor.getAttribute('data-pr-hint-detail')?.trim() || '' });
        }, delay);
      }

      function leave() {
        window.clearTimeout(pending);
        window.clearTimeout(leaving);
        // A pointer can cross the small gap to read a long card.
        requested = visible;
        leaving = window.setTimeout(dismiss, 145);
      }

      function onPointerOver(event) {
        if (event.pointerType === 'touch') return;
        if (inCard(event.target)) return window.clearTimeout(leaving);
        const anchor = findAnchor(event.target);
        if (!anchor || anchor === pointerAnchor) return;
        pointerAnchor = anchor;
        show(anchor, { x: event.clientX, y: event.clientY }, visible ? 65 : 360);
      }

      function onPointerOut(event) {
        if (event.pointerType === 'touch') return;
        if (inCard(event.target)) {
          if (!inCard(event.relatedTarget) && findAnchor(event.relatedTarget) !== visible && focusAnchor !== visible) leave();
          return;
        }
        const anchor = findAnchor(event.target);
        if (!anchor || anchor === findAnchor(event.relatedTarget)) return;
        if (pointerAnchor === anchor) pointerAnchor = null;
        if (inCard(event.relatedTarget) || focusAnchor === anchor) return;
        if (requested === anchor || visible === anchor) leave();
      }

      function onFocusIn(event) {
        const anchor = findAnchor(event.target);
        if (!anchor || !event.target.matches(':focus-visible')) return;
        focusAnchor = anchor;
        show(anchor, null, visible ? 65 : 150, event.target);
      }

      function onFocusOut(event) {
        if (!focusAnchor || findAnchor(event.target) !== focusAnchor || findAnchor(event.relatedTarget) === focusAnchor) return;
        const previous = focusAnchor;
        focusAnchor = null;
        if (pointerAnchor !== previous && (requested === previous || visible === previous)) leave();
      }

      function onKeyDown(event) {
        if (event.key !== 'Escape') return;
        if (visible) {
          event.preventDefault();
          event.stopPropagation();
        }
        dismiss();
      }

      function onPointerDown(event) {
        if (!inCard(event.target)) dismiss();
      }

      function onScroll(event) {
        if (!inCard(event.target)) dismiss();
      }

      root.addEventListener('pointerover', onPointerOver, true);
      root.addEventListener('pointerout', onPointerOut, true);
      root.addEventListener('focusin', onFocusIn);
      root.addEventListener('focusout', onFocusOut);
      window.addEventListener('keydown', onKeyDown, true);
      document.addEventListener('pointerdown', onPointerDown, true);
      document.addEventListener('scroll', onScroll, true);
      window.addEventListener('resize', dismiss);
      window.addEventListener('blur', dismiss);
      return function () {
        window.clearTimeout(pending);
        window.clearTimeout(leaving);
        liveLabel.disconnect();
        root.removeEventListener('pointerover', onPointerOver, true);
        root.removeEventListener('pointerout', onPointerOut, true);
        root.removeEventListener('focusin', onFocusIn);
        root.removeEventListener('focusout', onFocusOut);
        window.removeEventListener('keydown', onKeyDown, true);
        document.removeEventListener('pointerdown', onPointerDown, true);
        document.removeEventListener('scroll', onScroll, true);
        window.removeEventListener('resize', dismiss);
        window.removeEventListener('blur', dismiss);
      };
    }, [rootRef]);

    React.useLayoutEffect(function () {
      const card = cardRef.current;
      if (!hint || !card) return undefined;
      const { anchor, pointer, label, detail } = hint;
      const rect = nearestRect(hint.focusedControl || anchor, pointer);
      const { offsetWidth: width, offsetHeight: height } = card;
      const { clientWidth, clientHeight } = document.documentElement;
      const center = pointer && rect.width > 160 ? PR.util.clamp(pointer.x, rect.left + 8, rect.right - 8) : (rect.left + rect.right) / 2;
      const above = rect.top - edge - gap;
      const below = clientHeight - rect.bottom - edge - gap;
      const topSide = above >= height || above >= below;
      const left = PR.util.clamp(center - width / 2, edge, Math.max(edge, clientWidth - width - edge));
      const top = PR.util.clamp(topSide ? rect.top - height - gap : rect.bottom + gap, edge, Math.max(edge, clientHeight - height - edge));
      card.style.left = Math.round(left) + 'px';
      card.style.top = Math.round(top) + 'px';
      card.style.setProperty('--pr-hint-arrow', Math.round(PR.util.clamp(center - left, 13, Math.max(13, width - 13))) + 'px');
      card.dataset.side = topSide ? 'above' : 'below';
      card.style.visibility = '';

      const control = hint.focusedControl || anchor;
      if (!detail && control.getAttribute('aria-label') === label) return undefined;
      const desc = (control.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
      if (desc.includes(hintId)) return undefined;
      control.setAttribute('aria-describedby', desc.concat(hintId).join(' '));
      return function () {
        const ids = (control.getAttribute('aria-describedby') || '').split(/\s+/).filter((id) => id && id !== hintId);
        if (ids.length) control.setAttribute('aria-describedby', ids.join(' '));
        else control.removeAttribute('aria-describedby');
      };
    }, [hint]);

    if (!hint) return null;
    return h('div', {
      id: hintId, role: 'tooltip', ref: cardRef, className: PR.util.cls('pr-hint', hint.detail && 'pr-hint-rich'),
      style: { visibility: 'hidden' }, 'data-prfx-ignore-selection': '1',
    }, h('div', { className: 'pr-hint-content' },
      h('div', { className: 'pr-hint-label' }, hint.label),
      hint.detail ? h('div', { className: 'pr-hint-detail' }, hint.detail) : null,
    ));
  };

  PR.cssParts.push(`
.pr-root{
  --pr-hint-surface:#fff;--pr-hint-border:#dce3ec;--pr-hint-ink:#253347;--pr-hint-secondary:#526176;
  --pr-hint-shadow:0 2px 4px #172b4414,0 12px 28px #172b4429;
}
body[data-ds-dark-theme] .pr-root{
  --pr-hint-surface:#272e39;--pr-hint-border:#485368;--pr-hint-ink:#f4f6fb;--pr-hint-secondary:#bec9da;
  --pr-hint-shadow:0 3px 6px #070a1055,0 14px 32px #070a1080;
}
.pr-hint{
  position:fixed;z-index:1900;width:max-content;max-width:min(320px,calc(100vw - 24px));
  border:1px solid var(--pr-hint-border);border-radius:9px;background:var(--pr-hint-surface);
  color:var(--pr-hint-ink);box-shadow:var(--pr-hint-shadow);font:500 12px/1.55 var(--pr-sans);
  animation:pr-hint-in var(--pr-motion-control,175ms) var(--pr-ease-out,ease-out) backwards;
}
.pr-hint-rich{border-radius:12px}
.pr-hint::before{
  content:"";position:absolute;left:calc(var(--pr-hint-arrow) - 4px);width:8px;height:8px;
  border:solid var(--pr-hint-border);background:var(--pr-hint-surface);rotate:45deg;pointer-events:none;
}
.pr-hint[data-side="above"]{--pr-hint-entry:3px;transform-origin:var(--pr-hint-arrow) bottom}
.pr-hint[data-side="below"]{--pr-hint-entry:-3px;transform-origin:var(--pr-hint-arrow) top}
.pr-hint[data-side="above"]::before{bottom:-5px;border-width:0 1px 1px 0}
.pr-hint[data-side="below"]::before{top:-5px;border-width:1px 0 0 1px}
.pr-hint-content{
  position:relative;padding:6px 10px;max-height:min(250px,42vh);overflow:auto;overscroll-behavior:contain;
  overflow-wrap:anywhere;white-space:pre-line;
}
.pr-hint-rich .pr-hint-content{padding:9px 12px 10px}
.pr-hint-rich .pr-hint-label{font-size:13px;font-weight:650}
.pr-hint-detail{margin-top:3px;color:var(--pr-hint-secondary);font-weight:400;white-space:pre-line}
.pr-root :is(.prfx-selpop,.prfx-stats-pop,.prfx-sent-review-tip){
  background:var(--pr-hint-surface);border-color:var(--pr-hint-border);box-shadow:var(--pr-hint-shadow);
}
.pr-root .prfx-selpop{border-radius:12px;padding:11px 14px 9px}
.pr-root .prfx-selpop-close{top:5px;right:6px;width:21px;height:21px;font-size:14px}
.pr-root .prfx-selpop-text{padding-right:14px}
.pr-root .prfx-selpop-actions{padding-top:7px;border-top:1px solid var(--pr-hint-border)}
.pr-root .prfx-dict{gap:4px;padding-right:12px}
.pr-root .prfx-dict-word{font-family:var(--pr-serif);font-size:1.24em;color:var(--pr-hint-ink)}
.pr-root .prfx-dict-phonetic,.pr-root .prfx-dict-meaning-pos,.pr-root .prfx-dict-domain{color:var(--pr-hint-secondary)}
.pr-root .prfx-dict-domain{margin-top:4px;padding:.38em .6em;background:var(--dsw-alias-bg-layer-1);border-color:var(--pr-hint-border);border-radius:0 5px 5px 0}
@keyframes pr-hint-in{from{opacity:0;translate:0 var(--pr-hint-entry,3px);scale:.985}to{opacity:1;translate:0;scale:1}}
`);
})();

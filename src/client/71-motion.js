/* Motion shared by the reader shell and feature controls. */
(function () {
  'use strict';

  function reduced() {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }

  let activeScreen = null;
  PR.motion = {
    scroll: function () { return reduced() ? 'instant' : 'smooth'; },
    changeScreen: function (destination, update) {
      if (typeof document === 'undefined' || typeof document.startViewTransition !== 'function' ||
          !PR.motion.flushScreen || reduced()) return update();

      if (activeScreen) activeScreen.skipTransition();
      const root = document.documentElement;
      root.dataset.prScreenTransition = destination;
      let transition;
      try {
        transition = document.startViewTransition(() => { PR.motion.flushScreen(update); });
      } catch (error) {
        activeScreen = null;
        delete root.dataset.prScreenTransition;
        return update();
      }
      activeScreen = transition;
      const finish = function () {
        if (activeScreen !== transition) return;
        activeScreen = null;
        delete root.dataset.prScreenTransition;
      };
      transition.finished.then(finish, finish);
      transition.ready.catch(PR.util.noop);
      return transition.updateCallbackDone;
    },
  };

  PR.useMotionPresence = function useMotionPresence(open) {
    const [mounted, setMounted] = React.useState(open);
    React.useEffect(function () {
      if (open) {
        setMounted(true);
        return undefined;
      }
      if (!mounted) return undefined;
      if (reduced()) {
        setMounted(false);
        return undefined;
      }
      const timer = window.setTimeout(function () { setMounted(false); }, 155);
      return function () { window.clearTimeout(timer); };
    }, [open, mounted]);
    return open || mounted;
  };

  PR.cssParts.push(`
.pr-root{
  --pr-motion-press:105ms;--pr-motion-control:175ms;--pr-motion-surface:235ms;--pr-motion-pane:285ms;
  --pr-ease-out:cubic-bezier(.19,.76,.25,1);--pr-ease-in:cubic-bezier(.35,0,.72,.46);
  --pr-ease-settle:cubic-bezier(.24,.92,.36,1.10);--pr-ease-move:cubic-bezier(.38,0,.22,1);
  transition:background-color var(--pr-motion-surface) var(--pr-ease-out),color var(--pr-motion-control) ease-out;
}
.pr-toolbar,.pr-sidebar,.pr-rightpanel,.pr-landing-card{
  transition:background-color var(--pr-motion-surface) var(--pr-ease-out),border-color var(--pr-motion-control) ease-out;
}
.pr-root :is(.pr-btn,.pr-ibtn,.pr-seg-btn,.pr-fontctl-btn,.pr-fontctl-value,.pr-ctxmenu-item,
  .pr-toc-row,.prfx-stats-seg-btn,.prfx-chat-send,.prfx-chip,.prfx-ctxmenu-item,.prfx-tweak-btn,.pr-gutter-btn){
  transition:background-color var(--pr-motion-control) var(--pr-ease-out),color var(--pr-motion-control) ease-out,
    border-color var(--pr-motion-control) ease-out,box-shadow var(--pr-motion-control) ease-out,
    scale var(--pr-motion-control) var(--pr-ease-settle),opacity var(--pr-motion-control) ease-out;
}
.pr-root :is(.pr-btn,.pr-ibtn,.pr-seg-btn,.pr-fontctl-btn,.pr-fontctl-value,.pr-ctxmenu-item,
  .pr-toc-row,.prfx-stats-seg-btn,.prfx-chat-send,.prfx-ctxmenu-item,.prfx-tweak-btn,.pr-gutter-btn):active:not(:disabled){
  scale:.965;transition-duration:var(--pr-motion-press);
}
.pr-root :is(.pr-btn,.pr-ibtn,.pr-seg-btn,.pr-toggle,.pr-select,.prfx-chat-send,.pr-tour-explore):focus-visible{
  outline:2px solid color-mix(in srgb,var(--dsw-alias-brand-primary) 88%,transparent);outline-offset:2px;
}
.pr-root :is(.pr-input,.pr-path-input,.pr-select,.prfx-input,.prfx-textarea,.prfx-chat-inputwrap){
  transition:border-color var(--pr-motion-control) var(--pr-ease-out),box-shadow var(--pr-motion-control) var(--pr-ease-out),
    background-color var(--pr-motion-control) ease-out;
}
.pr-landing-openbar:focus-within{
  border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 64%,var(--dsw-alias-border-l1));
  box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-brand-primary) 9%,transparent);
}
.pr-landing-openbar{transition:border-color var(--pr-motion-control) ease-out,box-shadow var(--pr-motion-control) var(--pr-ease-out)}
.pr-recent-card{transition:border-color var(--pr-motion-control) ease-out,background-color var(--pr-motion-control) ease-out}
.pr-recent-open,.pr-recent-icon,.pr-recent-cta,.pr-recent-cta svg,.pr-recent-time{
  transition:transform var(--pr-motion-surface) var(--pr-ease-settle),
    background-color var(--pr-motion-control) ease-out,color var(--pr-motion-control) ease-out;
}
@media(prefers-reduced-motion:no-preference){
  .pr-recent-open:not(:disabled):is(:hover,:focus-visible) .pr-recent-icon{transform:translateY(-2px) rotate(-7deg) scale(1.07)}
  .pr-recent-open:not(:disabled):is(:hover,:focus-visible) .pr-recent-cta svg{transform:translateX(4px)}
  .pr-recent-open:active:not(:disabled){transform:scale(.99)}
}

.pr-seg{position:relative;isolation:isolate;display:inline-grid;grid-template-columns:repeat(2,1fr);gap:0}
.pr-seg-indicator{position:absolute;z-index:-1;inset:3px auto 3px 3px;width:calc((100% - 6px) / 2);border-radius:5px;
  background:var(--dsw-alias-bg-layer-2);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--dsw-alias-border-l2) 30%,transparent);
  transition:translate var(--pr-motion-pane) var(--pr-ease-settle),background-color var(--pr-motion-control) ease-out}
.pr-seg[data-mode="diff"] .pr-seg-indicator{translate:100% 0}
.pr-seg-btn{justify-content:center}
.pr-seg-on,.pr-seg-on:hover{background:transparent;font-weight:600}
.pr-seg-btn:not(.pr-seg-on):hover{background:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 48%,transparent)}
.pr-toggle{transition:background-color var(--pr-motion-control) var(--pr-ease-out),box-shadow var(--pr-motion-control) ease-out}
.pr-toggle-knob{transform:none;translate:0;transform-origin:left center;box-shadow:0 1px 2px #1323382c;
  transition:translate var(--pr-motion-surface) var(--pr-ease-settle),scale var(--pr-motion-control) var(--pr-ease-settle),background-color var(--pr-motion-control) ease-out}
.pr-toggle-on .pr-toggle-knob{transform:none;translate:13px;transform-origin:right center}
.pr-toggle:active:not(:disabled) .pr-toggle-knob{scale:1.16 .96;transition-duration:var(--pr-motion-press)}

.pr-main{--pr-outline-space:min(var(--pr-toc-width),36vw);--pr-chat-space:min(var(--pr-right-width),40vw);
  --pr-outline-track:44px;--pr-chat-track:0px;--pr-outline-divider:0px;--pr-chat-divider:0px;
  display:grid;grid-template-columns:var(--pr-outline-track) var(--pr-outline-divider) minmax(0,1fr) var(--pr-chat-divider) var(--pr-chat-track);
  grid-template-rows:minmax(0,1fr)}
.pr-main[data-outline-open="true"]{--pr-outline-track:var(--pr-outline-space);--pr-outline-divider:6px}
.pr-main[data-chat-open="true"]{--pr-chat-track:var(--pr-chat-space);--pr-chat-divider:6px}
.pr-main:has(.pr-divider[data-dragging="true"]){transition:none}
.pr-main::before,.pr-main::after{content:"";grid-row:1;background:var(--dsw-alias-bg-layer-1);pointer-events:none}
.pr-main::before,.pr-main>.pr-sidebar{grid-column:1;grid-row:1}
.pr-main::after,.pr-main>.pr-rightpanel{grid-column:5;grid-row:1}
.pr-main>.pr-sidebar,.pr-demo-project .pr-main>.pr-sidebar,.pr-main>.pr-rightpanel{
  position:absolute;inset-block:0;min-width:0;overflow:hidden;z-index:2;grid-area:auto}
.pr-main>.pr-sidebar,.pr-demo-project .pr-main>.pr-sidebar{
  left:0;width:var(--pr-outline-space);clip-path:inset(0);transition:clip-path 230ms var(--pr-ease-move)}
.pr-main[data-outline-open="false"]>.pr-sidebar{clip-path:inset(0 max(0px,calc(100% - 44px)) 0 0)}
.pr-main>.pr-rightpanel{right:0;width:var(--pr-chat-space);translate:102% 0;opacity:0;
  transition:translate 150ms var(--pr-ease-in),opacity 150ms ease-in}
.pr-main[data-chat-open="true"]>.pr-rightpanel{translate:none;opacity:1;
  transition:translate 250ms var(--pr-ease-out),opacity 210ms ease-out}
.pr-main>.pr-divider[data-divider-side="outline"]{grid-column:2;grid-row:1}
.pr-main>.pr-divider[data-divider-side="chat"]{grid-column:4;grid-row:1}
.pr-main>.pr-readerpane{grid-column:3;grid-row:1;min-width:0}
@starting-style{.pr-main[data-chat-open="true"]>.pr-rightpanel{translate:102% 0;opacity:0}}
.pr-sidebar-title,.pr-sidebar-body{
  opacity:1;translate:0;visibility:visible;
  transition:opacity 160ms var(--pr-ease-out) 55ms,translate var(--pr-motion-pane) var(--pr-ease-move);
}
.pr-main[data-outline-open="false"] :is(.pr-sidebar-title,.pr-sidebar-body){
  opacity:0;translate:-12px 0;visibility:hidden;
  transition:opacity 130ms ease-out,translate var(--pr-motion-pane) var(--pr-ease-move),visibility 0s var(--pr-motion-pane);
}
.pr-diff-tray{
  display:grid;flex:none;grid-template-rows:0fr;
  transition:grid-template-rows 225ms var(--pr-ease-move);
}
.pr-diff-tray[data-open="true"]{grid-template-rows:1fr;transition-duration:285ms}
.pr-diff-tray-clip{min-height:0;overflow:clip}
.pr-diff-controls{
  opacity:0;translate:0 -7px;visibility:hidden;
  transition:opacity 140ms ease-in,translate 225ms var(--pr-ease-move),visibility 0s 225ms;
}
.pr-diff-tray[data-open="true"] .pr-diff-controls{
  opacity:1;translate:0;visibility:visible;
  transition:opacity 180ms var(--pr-ease-out) 45ms,translate 285ms var(--pr-ease-move);
}
.pr-toolbar,.pr-landing-card{animation:pr-motion-in var(--pr-motion-surface) var(--pr-ease-out) backwards}
.pr-root .pr-toc-row{position:relative}
.pr-toc-row::before{content:"";position:absolute;inset:25% auto 25% 0;width:2px;border-radius:2px;background:var(--dsw-alias-brand-primary);
  opacity:0;scale:1 .35;transition:opacity var(--pr-motion-control) ease-out,scale var(--pr-motion-control) var(--pr-ease-settle)}
.pr-toc-active::before{opacity:1;scale:1}
.pr-root .pr-sent{transition:background-color var(--pr-motion-press) var(--pr-ease-out),box-shadow var(--pr-motion-control) var(--pr-ease-out)}

.pr-root :is(.pr-modal-mask,.prfx-modal-backdrop,.prfx-anno-overlay){animation:pr-motion-scrim var(--pr-motion-surface) var(--pr-ease-out) backwards}
.pr-root :is(.pr-modal,.prfx-modal,.prfx-anno-dialog){animation:pr-motion-dialog var(--pr-motion-pane) var(--pr-ease-settle) backwards}
.pr-root .pr-modal-mask[data-leaving="true"]{animation:pr-motion-scrim 150ms var(--pr-ease-in) reverse both;pointer-events:none}
.pr-root .pr-modal-mask[data-leaving="true"] .pr-modal{animation:pr-motion-dialog 150ms var(--pr-ease-in) reverse both}
.pr-root :is(.pr-help-options,.pr-ctxmenu,.prfx-ctxmenu,.prfx-selpop,.prfx-sent-review-tip,
  .prfx-stats-pop,.prfx-chat-modelmenu,.prfx-anno-stash-tab,.pr-toast,.prfx-toast-wrap,.prfx-wordcount){
  animation:pr-motion-in var(--pr-motion-control) var(--pr-ease-out) backwards
}
.pr-root :is(.prfx-chat-msg,.pr-doc-loading,.prfx-diffbox){animation:pr-motion-in var(--pr-motion-surface) var(--pr-ease-out) backwards}
.pr-copy-confirmed{color:var(--dsw-alias-state-success-primary)}
.pr-copy-confirmed svg{animation:pr-motion-check var(--pr-motion-surface) var(--pr-ease-settle) both}
.pr-copy-confirmed svg path{stroke-dasharray:22;animation:pr-motion-ink var(--pr-motion-surface) var(--pr-ease-out) both}
.pr-root .prfx-progress-bar{transition:width var(--pr-motion-pane) var(--pr-ease-move)}
.pr-root .pr-tour-card{transition:top var(--pr-motion-pane) var(--pr-ease-out),left var(--pr-motion-pane) var(--pr-ease-out),border-color var(--pr-motion-surface) ease-out}
.pr-root .pr-tour-spotlight{transition:opacity var(--pr-motion-control) ease-out,top var(--pr-motion-pane) var(--pr-ease-out),
  left var(--pr-motion-pane) var(--pr-ease-out),width var(--pr-motion-pane) var(--pr-ease-out),height var(--pr-motion-pane) var(--pr-ease-out),
  border-color var(--pr-motion-surface) ease-out,box-shadow var(--pr-motion-surface) ease-out}
.pr-root .pr-tour-progress>span{transition:width var(--pr-motion-pane) var(--pr-ease-move)}

@keyframes pr-motion-pane{from{opacity:0;translate:var(--pr-pane-entry) 0}to{opacity:1;translate:0}}
@keyframes pr-motion-in{from{opacity:0;translate:0 4px}to{opacity:1;translate:0}}
@keyframes pr-motion-scrim{from{opacity:0}to{opacity:1}}
@keyframes pr-motion-dialog{from{opacity:0;translate:0 9px;scale:.982}to{opacity:1;translate:0;scale:1}}
@keyframes pr-motion-check{from{opacity:0;scale:.84}to{opacity:1;scale:1}}
@keyframes pr-motion-ink{from{stroke-dashoffset:22}to{stroke-dashoffset:0}}
@keyframes pr-stats-pill-settle{
  0%{scale:1 .93}
  35%{scale:1.16 .91}
  70%{scale:.98 1.01}
  100%{scale:1}
}
@keyframes pr-cover-cloud-drift{
  from{transform:translate3d(-9%,calc(-1 * var(--pr-cloud-drift-y)),0)}
  to{transform:translate3d(9%,var(--pr-cloud-drift-y),0)}
}
@keyframes pr-cover-high-cloud-drift{
  from{transform:translate3d(8%,var(--pr-cloud-drift-y),0)}
  to{transform:translate3d(-8%,calc(-1 * var(--pr-cloud-drift-y)),0)}
}
@keyframes pr-cover-wisp-drift{
  from{transform:translate3d(-11%,calc(-1 * var(--pr-cloud-drift-y)),0)}
  to{transform:translate3d(11%,var(--pr-cloud-drift-y),0)}
}
@keyframes pr-cover-light-breathe{
  from{scale:.88;opacity:.42}
  to{scale:1.14;opacity:.88}
}
@keyframes pr-cover-starlight{
  0%,100%{opacity:var(--pr-star-rest);scale:.78}
  25%{opacity:var(--pr-star-peak);scale:1.12}
  51%{opacity:calc(var(--pr-star-rest) * .66);scale:.69}
  69%{opacity:calc(var(--pr-star-peak) * .75);scale:.96}
  85%{opacity:calc(var(--pr-star-rest) * 1.2);scale:.84}
}
@keyframes pr-cover-star-drift{
  from{transform:translate3d(calc(-1 * var(--pr-stars-dx)),calc(-1 * var(--pr-stars-dy)),0)}
  to{transform:translate3d(var(--pr-stars-dx),var(--pr-stars-dy),0)}
}
@keyframes pr-cover-edge-flow{
  0%,10%{--pr-edge-wave:-28%;opacity:0}
  27%{opacity:.86}
  69%{opacity:.68}
  91%,100%{--pr-edge-wave:128%;opacity:0}
}
@keyframes pr-cover-meteor-pass{
  0%{translate:0 0;opacity:0}
  1.25%{opacity:.55}
  2.55%{opacity:1}
  4.15%{opacity:.75}
  6.3%,100%{translate:calc(var(--pr-meteor-travel) * var(--pr-meteor-dx)) calc(var(--pr-meteor-travel) * var(--pr-meteor-dy));opacity:0}
}
@keyframes pr-cover-meteor-plume{
  0%{scale:.18 .45}
  2.6%{scale:.86 .96}
  4.1%{scale:1.05 1}
  6.3%,100%{scale:1.22 .52}
}
@keyframes pr-screen-fallback{
  from{opacity:.18;translate:var(--pr-screen-arrival,48px) 0}
  to{opacity:1;translate:none}
}
@keyframes pr-screen-arrive{
  from{translate:var(--pr-screen-arrival,100%) 0}
  to{translate:none}
}
@keyframes pr-screen-leave{
  from{translate:none}
  to{translate:var(--pr-screen-departure,-24%) 0;filter:brightness(.93)}
}
@media (prefers-reduced-motion:no-preference){
  .prfx-stats-seg-slider{transition:transform .44s cubic-bezier(.22,.76,.24,1.06)}
  .prfx-stats-seg-pill{animation:pr-stats-pill-settle .44s cubic-bezier(.23,.74,.28,1)}
  .prfx-stats-period-data{animation:pr-motion-in .28s var(--pr-ease-out)}
  .prfx-hourly-stroke,.prfx-hourly-area{transition:d .44s cubic-bezier(.24,.73,.29,1)}
  .prfx-hourly-peak-dot{transition:cx .44s cubic-bezier(.24,.73,.29,1),cy .44s cubic-bezier(.24,.73,.29,1)}
  .pr-app-screen-home{--pr-screen-arrival:-48px}
  @supports not (view-transition-name: root){
    .pr-app-screen{animation:pr-screen-fallback .5s var(--pr-ease-move)}
  }
  html[data-pr-screen-transition]{
    --pr-screen-arrival:100%;
    --pr-screen-departure:-24%;
    --pr-screen-slide:.56s cubic-bezier(.4,0,.23,1) both;
  }
  html[data-pr-screen-transition="home"]{
    --pr-screen-arrival:-100%;
    --pr-screen-departure:24%;
  }
  html[data-pr-screen-transition]::view-transition-group(root){animation:none}
  html[data-pr-screen-transition]::view-transition-image-pair(root){overflow:hidden}
  html[data-pr-screen-transition]::view-transition-old(root){
    animation:pr-screen-leave var(--pr-screen-slide);
    mix-blend-mode:normal;z-index:0;
  }
  html[data-pr-screen-transition]::view-transition-new(root){
    animation:pr-screen-arrive var(--pr-screen-slide);
    mix-blend-mode:normal;z-index:1;
    box-shadow:0 0 32px #0c1b352b;
  }
  .pr-cover-clouds{
    --pr-cloud-drift-y:clamp(20px,5.8vh,84px);
    animation:pr-cover-cloud-drift 13s cubic-bezier(.36,.03,.64,.97) -6s infinite alternate;
  }
  .pr-cover-clouds-high{
    --pr-cloud-drift-y:clamp(16px,4.8vh,70px);
    animation:pr-cover-high-cloud-drift 16s cubic-bezier(.36,.03,.64,.97) -8s infinite alternate;
  }
  .pr-cover-wisps{
    --pr-cloud-drift-y:clamp(12px,3.4vh,48px);
    animation:pr-cover-wisp-drift 11s cubic-bezier(.36,.03,.64,.97) -5.5s infinite alternate;
  }
  .pr-cover-sun-glow{animation:pr-cover-light-breathe 19s ease-in-out -7s infinite alternate}
  .pr-cover-moon-glow{animation:pr-cover-light-breathe 23s ease-in-out -11s infinite alternate}
  .pr-cover-star{animation:pr-cover-starlight var(--pr-star-period) ease-in-out var(--pr-star-phase) infinite}
  .pr-cover-stars{
    translate:calc(var(--pr-cover-pointer-x,0) * var(--pr-stars-parallax)) calc(var(--pr-cover-pointer-y,0) * var(--pr-stars-parallax) * .6);
    transition:translate .85s cubic-bezier(.22,.68,.26,1);
    animation:pr-cover-star-drift var(--pr-stars-period) ease-in-out var(--pr-stars-phase) infinite alternate;
  }
  .pr-cover-stars-far{--pr-stars-dx:11px;--pr-stars-dy:-6px;--pr-stars-period:56s;--pr-stars-phase:-23s;--pr-stars-parallax:8px}
  .pr-cover-stars-mid{--pr-stars-dx:-22px;--pr-stars-dy:9px;--pr-stars-period:40s;--pr-stars-phase:-25s;--pr-stars-parallax:18px}
  .pr-cover-stars-near{--pr-stars-dx:42px;--pr-stars-dy:-14px;--pr-stars-period:33s;--pr-stars-phase:-14s;--pr-stars-parallax:34px}
  .pr-cover-meteor{animation:pr-cover-meteor-pass var(--pr-meteor-period) linear var(--pr-meteor-delay) infinite}
  .pr-cover-meteor-tail{animation:pr-cover-meteor-plume var(--pr-meteor-period) linear var(--pr-meteor-delay) infinite}
  .pr-cover-edge-crest{animation:pr-cover-edge-flow var(--pr-edge-period,10.4s) linear var(--pr-edge-phase,-2.5s) infinite}
  .pr-landing-greeting-lead{--pr-edge-period:9.6s;--pr-edge-phase:-2.7s}
  .pr-landing-greeting-script{--pr-edge-period:10.4s;--pr-edge-phase:-3.1s}
  .pr-landing-emblem-surface{--pr-edge-period:7.8s;--pr-edge-phase:-4.1s}
  .pr-landing-openbar{--pr-edge-period:11.1s;--pr-edge-phase:-4.9s}
  .pr-recent-list{--pr-edge-period:11.8s;--pr-edge-phase:-5.9s}
  .pr-landing-emblem-art,.pr-landing-brand .pr-logo{
    transform:perspective(380px)
      translate3d(calc(var(--pr-logo-travel,10px) * var(--pr-cover-pointer-x,0)),calc(var(--pr-logo-travel,10px) * var(--pr-cover-pointer-y,0)),0)
      rotateX(calc(-6deg * var(--pr-cover-pointer-y,0))) rotateY(calc(9deg * var(--pr-cover-pointer-x,0)));
    transition:transform .65s cubic-bezier(.22,.68,.26,1),filter .4s ease;
  }
  .pr-landing-brand .pr-logo{--pr-logo-travel:3px}
  .pr-landing-brand[data-pointer-active] .pr-logo{filter:drop-shadow(0 4px 6px rgba(42,87,178,.28))}
  .pr-landing[data-pointer-active] .pr-landing-emblem .pr-app-icon{
    filter:drop-shadow(var(--pr-emblem-cast) 15px var(--pr-cover-shadow));
  }
  .pr-landing-openbar,.pr-recent-list{transition:border-color .24s ease}
}
@media (prefers-reduced-motion:reduce){
  .pr-root,.pr-root *,.pr-root *::before,.pr-root *::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}
  .pr-root :is(.pr-btn,.pr-ibtn,.pr-seg-btn,.pr-fontctl-btn,.pr-fontctl-value,.pr-toc-row,.pr-recent-card,.prfx-chat-send):is(:active,:hover){scale:none;translate:none;transform:none}
  .pr-root .pr-toggle:active:not(:disabled) .pr-toggle-knob{scale:none}
}
`);
})();

/*
 * PaperRead stylesheet.
 *
 * All UI colors come from the `--dsw-alias-*` theme tokens (plus
 * `--dsw-specific-sidebar-fill` for the side column), so light and dark themes
 * work without extra rules. The only literal colors are:
 *   - diff / annotation / hover custom properties (contract allows literal
 *     fallbacks; they are redefined under body[data-ds-dark-theme]),
 *   - the modal mask and box-shadows (same approach as shipped DSH styles).
 * Rendered as a React <style> element by the page shell, never into document.body.
 */
(function () {
  'use strict';

  PR.cssParts = PR.cssParts || [];
  PR.cssText = function () {
    return (PR.cssParts || []).join('\n');
  };

  /* ---------------------------------------------- standalone theme tokens ---- */
  PR.cssParts.push(`
:root{
  --dsw-alias-bg-base:#ffffff;
  --dsw-alias-bg-layer-1:#f7f8fa;
  --dsw-alias-bg-layer-2:#eef1f6;
  --dsw-alias-bg-overlay:#ffffff;
  --dsw-alias-border-l1:#e5e7eb;
  --dsw-alias-border-l2:#d0d7de;
  --dsw-alias-brand-primary:#2f6feb;
  --dsw-alias-label-primary:#1f2329;
  --dsw-alias-label-primary-foreground:#ffffff;
  --dsw-alias-label-secondary:#5c6573;
  --dsw-alias-state-error-primary:#d93026;
  --dsw-alias-state-success-primary:#1f883d;
  --dsw-alias-state-warn-primary:#b4690e;
  --dsw-specific-sidebar-fill:#f7f8fa;
}
body[data-ds-dark-theme]{
  --dsw-alias-bg-base:#14161a;
  --dsw-alias-bg-layer-1:#1b1e24;
  --dsw-alias-bg-layer-2:#252a33;
  --dsw-alias-bg-overlay:#20242c;
  --dsw-alias-border-l1:#2d333f;
  --dsw-alias-border-l2:#3c4454;
  --dsw-alias-brand-primary:#5b8cff;
  --dsw-alias-label-primary:#e6e8ec;
  --dsw-alias-label-primary-foreground:#ffffff;
  --dsw-alias-label-secondary:#9aa3b2;
  --dsw-alias-state-error-primary:#f87171;
  --dsw-alias-state-success-primary:#4ade80;
  --dsw-alias-state-warn-primary:#fbbf24;
  --dsw-specific-sidebar-fill:#1b1e24;
}
html,body,#root{height:100%;margin:0;padding:0}
`);

  /* ------------------------------------------------------ layout + shell ---- */
  PR.cssParts.push(`
.pr-root{
  --pr-font-size:16px;      /* round 3: reader/document tier */
  --pr-ui-font-size:14px;   /* round 3: UI chrome/outline/panels/chat tier */
  --pr-toc-width:300px;
  --pr-right-width:360px;
  --pr-hl-bg:rgba(64,110,255,.13);
  /* round 3 diff semantics: very light, no amber anywhere */
  --pr-diff-ins-bg:rgba(46,160,67,.12);
  --pr-diff-ins-color:inherit;
  --pr-diff-del-bg:rgba(220,53,69,.09);
  --pr-diff-del-color:#b42318;
  /* round 3 persistent-selection highlight (blue, distinct from diff green/red) */
  --pr-sel-bg:rgba(37,99,235,.16);
  --pr-sel-line:rgba(37,99,235,.75);
  --pr-ann-color:#e8a33d;
  --pr-ann-bg:rgba(232,163,61,.10);
  --pr-serif:"Charter","Iowan Old Style","Source Serif Pro",Georgia,"Times New Roman","Songti SC","STSong","SimSun",serif;
  --pr-sans:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei","Helvetica Neue",Arial,sans-serif;
  --pr-mono:"SF Mono","JetBrains Mono","Fira Code",Consolas,"Liberation Mono",Menlo,monospace;
  height:100%;min-height:0;display:flex;flex-direction:column;
  background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);
  font-family:var(--pr-sans);font-size:var(--pr-ui-font-size,14px);line-height:1.5;
  box-sizing:border-box;position:relative;overflow:hidden;
}
body[data-ds-dark-theme] .pr-root{
  --pr-hl-bg:rgba(110,150,255,.22);
  --pr-diff-ins-bg:rgba(46,160,67,.18);
  --pr-diff-del-bg:rgba(220,53,69,.16);
  --pr-diff-del-color:#ff8b8b;
  --pr-sel-bg:rgba(96,140,255,.24);
  --pr-sel-line:rgba(150,180,255,.9);
  --pr-ann-color:#f0b45c;
  --pr-ann-bg:rgba(240,180,92,.12);
}
.pr-root *,.pr-root *:before,.pr-root *:after{box-sizing:border-box}
.pr-onboarding{overflow:auto}
.pr-muted{color:var(--dsw-alias-label-secondary)}
.pr-icon{display:inline-block;flex:none;vertical-align:-2px}
.pr-spin{animation:pr-spin .8s linear infinite}
@keyframes pr-spin{to{transform:rotate(360deg)}}
@keyframes pr-fade{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
@keyframes pr-progress{0%{transform:translateX(-100%)}100%{transform:translateX(400%)}}
@media (prefers-reduced-motion:reduce){
  .pr-spin{animation-duration:2.4s}
  .pr-progress-bar{animation-duration:2.4s}
  .pr-root *{scroll-behavior:auto!important}
}

/* ----------------------------------------------------------------- toolbar
 * Round 3: taller, roomier navigation. Everything is em so the whole bar follows
 * --pr-ui-font-size; groups are separated by thin rules and wrap to a second row
 * on narrow windows instead of squeezing. */
.pr-toolbar{
  flex:none;display:flex;align-items:center;flex-wrap:wrap;gap:.85em;row-gap:.5em;
  min-height:50px;padding:.5em .9em;
  border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);
  position:relative;z-index:6;
}
.pr-toolbar-group{display:flex;align-items:center;flex-wrap:wrap;gap:.65em;row-gap:.4em;min-width:0}
.pr-toolbar-group-project{flex:0 1 auto}
.pr-toolbar-center{flex:1 1 auto;justify-content:flex-start;min-width:0}
.pr-toolbar-right{flex:0 1 auto;justify-content:flex-end;margin-left:auto}
.pr-toolbar-sep{
  flex:none;width:1px;height:1.7em;margin:0 .15em;border-radius:1px;
  background:var(--dsw-alias-border-l1);
}
.pr-toolbar-sep-inner{height:1.4em;margin:0 .1em}
.pr-toolbar-appearance{display:inline-flex;align-items:center;gap:.45em;min-width:0}
.pr-toolbar-group-label{font-size:.82em;color:var(--dsw-alias-label-secondary);white-space:nowrap;letter-spacing:.02em}
.pr-toolbar-slot{
  display:inline-flex;align-items:center;gap:.55em;min-height:32px;min-width:0;
  padding:0 .2em;
}
.pr-toolbar-slot + .pr-toolbar-slot{padding-left:.55em;border-left:1px solid var(--dsw-alias-border-l1)}
.pr-project-chip{
  display:flex;align-items:center;gap:.5em;min-width:0;max-width:34em;
  padding:.22em .65em;border-radius:6px;border:1px solid var(--dsw-alias-border-l1);
  background:var(--dsw-alias-bg-base);
}
.pr-project-name{font-weight:600;font-size:.95em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:16em}
.pr-project-file{font-size:.82em;color:var(--dsw-alias-label-secondary);font-family:var(--pr-mono);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:14em}
.pr-git{display:inline-flex;align-items:center;gap:.35em;font-size:.78em;color:var(--dsw-alias-label-secondary);white-space:nowrap;max-width:10em;overflow:hidden;text-overflow:ellipsis}
.pr-git-dot{width:.45em;height:.45em;border-radius:50%;background:var(--dsw-alias-state-success-primary);flex:none}
.pr-git-dirty .pr-git-dot{background:var(--dsw-alias-state-warn-primary)}
.pr-toolbar-loading{display:inline-flex;align-items:center;gap:.45em;font-size:.82em;color:var(--dsw-alias-label-secondary);white-space:nowrap;max-width:18em;overflow:hidden}
.pr-toolbar-loading-label{overflow:hidden;text-overflow:ellipsis}
.pr-inline-warn{display:flex;align-items:center;gap:.45em;padding:.35em .7em;border-radius:6px;font-size:.86em;color:var(--dsw-alias-state-warn-primary);background:var(--dsw-alias-bg-layer-2)}
.pr-inline-warn-toolbar{padding:.2em .55em;font-size:.82em;max-width:22em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pr-seg{display:inline-flex;align-items:center;padding:3px;gap:2px;border-radius:7px;background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l1)}
.pr-seg-btn{
  display:inline-flex;align-items:center;gap:.4em;height:26px;padding:0 .7em;border:none;border-radius:5px;
  background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:.95em;cursor:pointer;white-space:nowrap;
}
.pr-seg-btn:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2)}
.pr-seg-on,.pr-seg-on:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-brand-primary);font-weight:600}
.pr-featurebar{
  flex:none;display:flex;align-items:center;gap:.7em;flex-wrap:wrap;
  padding:.45em .9em;border-bottom:1px solid var(--dsw-alias-border-l1);
  background:var(--dsw-alias-bg-layer-1);font-size:.86em;max-height:9.5em;overflow:auto;
}

/* -------------------------------------------------------------- main layout */
.pr-main{flex:1 1 auto;min-height:0;display:flex;position:relative;overflow:hidden}
.pr-sidebar{
  flex:0 0 auto;width:var(--pr-toc-width,300px);min-width:0;display:flex;flex-direction:column;min-height:0;
  border-right:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);
}
.pr-sidebar-head{flex:none;display:flex;align-items:center;justify-content:space-between;gap:.5em;min-height:2.7em;padding:0 .55em 0 1em;border-bottom:1px solid var(--dsw-alias-border-l1)}
.pr-sidebar-title{font-size:.82em;font-weight:600;letter-spacing:.06em;color:var(--dsw-alias-label-secondary);text-transform:uppercase}
.pr-sidebar-top{flex:none;border-bottom:1px solid var(--dsw-alias-border-l1);padding:.45em .8em;background:var(--dsw-alias-bg-layer-1)}
.pr-sidebar-extra{flex:none;border-bottom:1px solid var(--dsw-alias-border-l1);max-height:46%;overflow:auto}
.pr-readerpane{flex:1 1 480px;min-width:320px;min-height:0;overflow-y:auto;overflow-x:hidden;position:relative;scroll-behavior:smooth}
.pr-divider{
  flex:0 0 6px;width:6px;position:relative;z-index:3;cursor:col-resize;
  background:transparent;touch-action:none;user-select:none;
}
.pr-divider:before{
  content:"";position:absolute;top:0;bottom:0;left:2px;width:2px;border-radius:1px;
  background:var(--dsw-alias-border-l1);transition:background .12s ease;
}
.pr-divider:hover:before,.pr-divider[data-dragging="true"]:before{background:var(--dsw-alias-brand-primary)}
.pr-divider[data-dragging="true"]{background:var(--dsw-alias-bg-layer-2)}
.pr-rightpanel{
  flex:0 0 auto;width:var(--pr-right-width,360px);min-width:0;min-height:0;display:flex;flex-direction:column;
  border-left:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);overflow:hidden;
}
.pr-rightpanel-body{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;overflow:hidden}
.pr-rightpanel-body > *{min-height:0;min-width:0}
.pr-toc-reopen{position:sticky;top:10px;left:10px;z-index:5;margin:10px 0 0 10px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1)}
.pr-progress{position:sticky;top:0;z-index:4;height:2px;overflow:hidden;background:var(--dsw-alias-bg-layer-2)}
.pr-progress-bar{height:100%;width:30%;background:var(--dsw-alias-brand-primary);animation:pr-progress 1.1s ease-in-out infinite}

/* --------------------------------------------------------------------- toc */
.pr-toc{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;font-size:1em}
/* round 3: one compact diff total line replaces the removed per-section chip strip */
.pr-toc-diffsum{
  flex:none;display:flex;align-items:center;gap:.45em;padding:.45em .8em;
  border-bottom:1px solid var(--dsw-alias-border-l1);
  font-size:.78em;color:var(--dsw-alias-label-secondary);font-family:var(--pr-sans);
  background:var(--dsw-alias-bg-layer-2);
}
.pr-toc-diffsum > .pr-icon{color:var(--dsw-alias-label-secondary)}
.pr-toc-filter{flex:none;display:flex;align-items:center;gap:.4em;padding:.5em .7em;border-bottom:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary)}
.pr-input{
  flex:1;min-width:0;height:1.85em;border:1px solid var(--dsw-alias-border-l2);border-radius:5px;
  background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:.86em;padding:0 .5em;outline:none;
}
.pr-input:focus{border-color:var(--dsw-alias-brand-primary)}
.pr-toc-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;padding:.4em .4em .7em}
.pr-toc-row{
  display:flex;align-items:center;gap:.42em;min-height:2.15em;padding:.22em .55em;
  border-radius:5px;cursor:pointer;color:var(--dsw-alias-label-primary);line-height:1.4;user-select:none;
}
.pr-toc-row:hover{background:var(--dsw-alias-bg-layer-2)}
.pr-toc-row:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.pr-toc-active{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-brand-primary);font-weight:600}
.pr-toc-num{flex:none;min-width:1.9em;font-size:.78em;font-family:var(--pr-mono);color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.pr-toc-active .pr-toc-num{color:var(--dsw-alias-brand-primary)}
.pr-toc-title{flex:1 1 auto;min-width:0;font-size:.92em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pr-toc-l1 .pr-toc-title{font-size:.96em;font-weight:500}
.pr-toc-l3 .pr-toc-title,.pr-toc-l4 .pr-toc-title,.pr-toc-l5 .pr-toc-title{font-size:.88em}
.pr-toc-badge{
  flex:none;height:1.35em;min-width:1.35em;padding:0 .32em;border-radius:.4em;font-size:.74em;line-height:1.35em;
  text-align:center;font-family:var(--pr-mono);font-weight:600;letter-spacing:.01em;
}
.pr-toc-badge-zh{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-state-success-primary)}
.pr-toc-badge-ann{background:var(--pr-ann-bg);color:var(--pr-ann-color)}
/* round 3: per-section added (+N, green) / deleted (-N, red) sentence counts */
.pr-toc-badge-add{background:var(--pr-diff-ins-bg);color:#2f8f4e;font-weight:700}
.pr-toc-badge-del{background:var(--pr-diff-del-bg);color:var(--pr-diff-del-color);font-weight:700}
body[data-ds-dark-theme] .pr-toc-badge-add{color:#7ee2a8}
.pr-toc-empty{padding:1.2em .8em;font-size:.85em;color:var(--dsw-alias-label-secondary);text-align:center}
.pr-toc-foot{
  flex:none;display:flex;align-items:center;justify-content:space-between;gap:.5em;
  padding:.45em .8em;border-top:1px solid var(--dsw-alias-border-l1);font-size:.76em;color:var(--dsw-alias-label-secondary);
}
.pr-toc-warn{display:inline-flex;align-items:center;gap:.25em;border:none;background:transparent;color:var(--dsw-alias-state-warn-primary);font:inherit;font-size:.95em;cursor:pointer;padding:.15em .3em;border-radius:4px}
.pr-toc-warn:hover{background:var(--dsw-alias-bg-layer-2)}
/* round 2: focus-mode strip in the outline column */
.pr-toc-focus{
  flex:none;display:flex;align-items:center;gap:.4em;padding:.4em .7em;
  border-bottom:1px solid var(--dsw-alias-border-l1);
  font-size:.8em;color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2);
}
.pr-toc-focus-label{flex:1 1 auto;font-weight:600;letter-spacing:.04em;text-transform:uppercase}
.pr-toc-focus-exit{
  border:none;background:transparent;color:var(--dsw-alias-brand-primary);
  font:inherit;font-size:1em;cursor:pointer;padding:.1em .3em;border-radius:4px;text-decoration:underline;
}
.pr-toc-focus-exit:hover{background:var(--dsw-alias-bg-layer-1)}

/* ------------------------------------------------------------ error banner */
.pr-errorbanner{
  display:flex;align-items:flex-start;gap:9px;margin:10px 14px 0;padding:9px 11px;
  border:1px solid var(--dsw-alias-state-error-primary);border-radius:7px;
  background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);
}
.pr-errorbanner > .pr-icon{color:var(--dsw-alias-state-error-primary);margin-top:1px}
.pr-errorbanner-body{flex:1 1 auto;min-width:0}
.pr-errorbanner-title{font-size:.88em;font-weight:600;color:var(--dsw-alias-state-error-primary)}
.pr-errorbanner-msg{font-size:.9em;margin-top:2px;word-break:break-word}
.pr-errorbanner-details{margin:4px 0 0;padding-left:1.6em;font-size:.82em;color:var(--dsw-alias-label-secondary)}
`);

  /* ------------------------------------------------------------- document --- */
  PR.cssParts.push(`
.pr-doc{
  /* round 2: responsive width, less side padding, unified reader font size */
  max-width:min(1180px,94%);margin:0 auto;padding:26px clamp(18px,3vw,56px) 120px;
  font-family:var(--pr-serif);font-size:var(--pr-font-size,16px);line-height:1.76;
  color:var(--dsw-alias-label-primary);
}
.pr-doc.pr-sans{font-family:var(--pr-sans);line-height:1.72}
.pr-doc-empty{display:flex;align-items:center;justify-content:center;min-height:60vh;font-family:var(--pr-sans);font-size:1em}
.pr-doc-loading{display:flex;flex-direction:column;align-items:center;gap:.7em;font-size:.95em;color:var(--dsw-alias-label-secondary)}
.pr-doc-loading-label{font-size:1em}

/* meta */
.pr-meta{border-bottom:1px solid var(--dsw-alias-border-l1);padding-bottom:.9em;margin-bottom:.3em}
.pr-meta-title{margin:0 0 .4em;font-size:1.62em;line-height:1.28;font-weight:700;letter-spacing:.005em}
.pr-meta-authors{font-size:.98em;color:var(--dsw-alias-label-secondary);margin-bottom:.2em}
.pr-meta-authors sup,.pr-meta-aff-num{color:var(--dsw-alias-brand-primary);font-weight:600;font-size:.72em;margin-left:.15em}
.pr-meta-aff-num{margin-left:0;margin-right:.3em}
.pr-meta-date{font-size:.8em;color:var(--dsw-alias-label-secondary);margin-bottom:.2em;font-family:var(--pr-sans)}
.pr-meta-affiliations{font-size:.8em;color:var(--dsw-alias-label-secondary);font-family:var(--pr-sans);margin-top:.2em;line-height:1.6}
.pr-meta-journal{font-size:.8em;color:var(--dsw-alias-label-secondary);font-family:var(--pr-sans);margin-top:.2em}
.pr-meta-keywords{font-size:.8em;color:var(--dsw-alias-label-secondary);font-family:var(--pr-sans);margin-top:.35em}
.pr-meta-label{font-weight:600;color:var(--dsw-alias-label-primary)}
.pr-meta-extra{margin-top:.5em;font-family:var(--pr-sans);font-size:.8em}

/* abstract */
.pr-abstract{margin:1em 0 .35em;padding:.85em 1.1em;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
.pr-abstract-title{margin:0 0 .5em;font-size:.86em;font-family:var(--pr-sans);letter-spacing:.08em;text-transform:uppercase;color:var(--dsw-alias-label-secondary)}
.pr-abstract .pr-p{font-size:.96em}

/* sections */
.pr-section{margin-top:.35em}
.pr-sec-anchor{display:block;height:0;scroll-margin-top:14px;visibility:hidden}
.pr-sec-title{margin:1.35em 0 .5em;font-family:var(--pr-sans);font-size:1.13em;line-height:1.35;font-weight:600;display:flex;align-items:baseline;gap:.5em}
.pr-section-l1 .pr-sec-title{font-size:1.28em;border-bottom:1px solid var(--dsw-alias-border-l1);padding-bottom:.4em;margin-top:1.6em}
.pr-section-l3 .pr-sec-title,.pr-section-l4 .pr-sec-title,.pr-section-l5 .pr-sec-title{font-size:.96em;margin-top:1em}
.pr-sec-num{flex:none;font-family:var(--pr-mono);font-weight:600;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.pr-section-l1 .pr-sec-num{color:var(--dsw-alias-brand-primary)}
.pr-sec-text{min-width:0}

/* round 2: focus-mode banner */
.pr-focusbar{
  display:flex;align-items:center;gap:10px;flex-wrap:wrap;
  margin:.8em 0 .1em;padding:.45em .75em;border:1px solid var(--dsw-alias-brand-primary);border-radius:8px;
  background:var(--dsw-alias-bg-layer-1);font-family:var(--pr-sans);font-size:.8em;color:var(--dsw-alias-label-primary);
}
.pr-focusbar-icon{color:var(--dsw-alias-brand-primary);flex:none}
.pr-focusbar-title{flex:1 1 auto;min-width:0;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pr-focusbar-hint{font-size:.92em;color:var(--dsw-alias-label-secondary)}

/* blocks */
.pr-block{position:relative;padding-right:26px;border-radius:4px}
.pr-block-body{min-width:0}
.pr-block-changed{border-radius:5px}
.pr-annotated{background:var(--pr-ann-bg);box-shadow:inset 2px 0 0 var(--pr-ann-color)}
.pr-gutter{position:absolute;right:1px;top:3px;opacity:0;transition:opacity .12s ease;z-index:2}
.pr-block:hover .pr-gutter,.pr-gutter:focus-within{opacity:1}
.pr-annotated .pr-gutter,.pr-has-annotations .pr-gutter{opacity:1}
.pr-gutter-btn{
  display:inline-flex;align-items:center;justify-content:center;gap:2px;min-width:20px;height:20px;
  padding:0 4px;border:1px solid var(--dsw-alias-border-l2);border-radius:5px;
  background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);cursor:pointer;
}
.pr-gutter-btn:hover{color:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}
.pr-gutter-has{color:var(--pr-ann-color);border-color:var(--pr-ann-color);background:var(--pr-ann-bg)}
.pr-gutter-count{font-size:10px;font-family:var(--pr-mono);line-height:1}

/* paragraphs + sentences */
.pr-p{margin:0 0 .85em;text-indent:1.6em;text-align:justify;text-justify:inter-ideograph;overflow-wrap:break-word}
.pr-noindent{text-indent:0}
.pr-center{text-align:center;text-indent:0}
.pr-sent{border-radius:2px;transition:background-color .06s linear}
.pr-sent.pr-hl{background:var(--pr-hl-bg);box-shadow:0 0 0 1px var(--pr-hl-bg)}
/* round 3: persistent selection — blue, stays until replaced/cleared; declared
 * after hover/diff rules so it wins visually without hiding diff word colors */
.pr-sent.pr-selected,
.pr-zh-sent.pr-selected{background:var(--pr-sel-bg);box-shadow:inset 0 -2px 0 var(--pr-sel-line);border-radius:2px}
.pr-selected-block{background:var(--pr-sel-bg);box-shadow:inset 2px 0 0 var(--pr-sel-line);border-radius:4px}
.pr-zh{
  margin:-.2em 0 .9em;padding:2px 0 2px .75em;border-left:2px solid var(--dsw-alias-border-l1);
  font-size:.9em;line-height:1.72;color:var(--dsw-alias-label-secondary);
  text-align:justify;text-indent:0;
}
.pr-zh-sent{border-radius:2px}
/* round 3 diff semantics: insert=very light green, delete=very light red + red
 * strike-through, modified sentences have NO amber/yellow background at all. */
.pr-sent-mod{background:transparent}
.pr-sent-add{background:var(--pr-diff-ins-bg);border-radius:3px}
.pr-ins{background:var(--pr-diff-ins-bg);color:inherit;border-radius:2px;text-decoration:none;padding:0 .04em}
.pr-del{
  color:var(--pr-diff-del-color);background:var(--pr-diff-del-bg);
  text-decoration:line-through;text-decoration-thickness:1px;
  border-radius:2px;padding:0 .04em;
}
/* "仅看改后内容" (prefs.hideDeleted): accepted view — no deleted words/panels */
.pr-hide-deleted .pr-sent-add{background:transparent}
.pr-hide-deleted .pr-del{display:none}
.pr-collapsed{
  display:flex;align-items:center;gap:6px;width:100%;margin:.55em 0;padding:.4em .7em;
  border:1px dashed var(--dsw-alias-border-l2);border-radius:6px;background:transparent;
  color:var(--dsw-alias-label-secondary);font:inherit;font-family:var(--pr-sans);font-size:.78em;
  cursor:pointer;text-align:left;
}
.pr-collapsed:hover{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary)}
.pr-collapsed-open{margin-top:.15em;font-size:.75em}

/* equations — round 2: numbers are absolutely positioned at the RIGHT of the
 * formula (single equations previously fell below because .pr-eq-single
 * inherited .pr-eq's flex-direction:column). */
.pr-eq{margin:.8em 0;display:block}
.pr-eq-row{position:relative;display:block;padding:0 4.6em 0 1.5em;margin:.3em 0}
.pr-eq-row.pr-eq-single{padding:0 4.6em;margin:.8em 0}
.pr-eq-body{display:block;text-align:center;overflow-x:auto;overflow-y:hidden;padding:2px 0;font-family:var(--pr-serif)}
.pr-eq-body .katex-display{margin:2px 0}
.pr-eq-num{
  position:absolute;right:0;top:50%;transform:translateY(-50%);
  min-width:3.4em;text-align:right;white-space:nowrap;
  color:var(--dsw-alias-label-secondary);font-family:var(--pr-mono);
  font-size:.8em;font-variant-numeric:tabular-nums;
}
.pr-math{white-space:nowrap}
.pr-math-display{display:block;text-align:center;margin:.5em 0}

/* lists */
.pr-list{margin:.5em 0 .9em;padding-left:1.8em}
.pr-list li{margin:.25em 0}
.pr-list-ordered{list-style:decimal}
.pr-list-bullet{list-style:disc}
.pr-li > .pr-zh{margin-top:-.1em;margin-bottom:.5em}

/* figures + tables */
.pr-figure{margin:1em 0;text-align:center}
.pr-figure-images{display:flex;justify-content:center;align-items:center;gap:.6em;flex-wrap:wrap}
.pr-figure-img{max-width:100%;height:auto;border-radius:4px}
.pr-figure-caption,.pr-table-caption{margin-top:.45em;font-family:var(--pr-sans);font-size:.8em;line-height:1.65;color:var(--dsw-alias-label-secondary);text-align:justify}
.pr-caption-label{font-weight:600;color:var(--dsw-alias-label-primary)}
.pr-caption-text{display:inline}
/* round 2: PDF figures that could not be converted to PNG */
.pr-pdfcard{
  display:inline-flex;align-items:center;gap:.6em;margin:.4em auto;padding:.6em .9em;max-width:100%;
  border:1px dashed var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);
  color:var(--dsw-alias-label-primary);text-decoration:none;font-family:var(--pr-sans);font-size:.8em;cursor:pointer;
}
.pr-pdfcard:hover{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2)}
.pr-pdfcard > .pr-icon{color:var(--dsw-alias-brand-primary)}
.pr-pdfcard-body{display:flex;flex-direction:column;gap:2px;min-width:0;text-align:left}
.pr-pdfcard-name{font-family:var(--pr-mono);font-size:.95em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:34em}
.pr-pdfcard-hint{font-size:.95em;color:var(--dsw-alias-label-secondary)}
.pr-inline-pdfcard{
  display:inline-flex;align-items:center;gap:4px;padding:0 .4em;margin:0 .1em;
  border:1px dashed var(--dsw-alias-border-l2);border-radius:4px;
  color:var(--dsw-alias-brand-primary);font-size:.85em;text-decoration:none;
}
.pr-inline-pdfcard:hover{background:var(--dsw-alias-bg-layer-2)}
.pr-table-wrap{margin:1em 0;overflow-x:auto}
.pr-table{border-collapse:collapse;width:100%;font-family:var(--pr-sans);font-size:.84em}
.pr-table th,.pr-table td{padding:.35em .65em;vertical-align:top;line-height:1.55}
.pr-table thead th{border-bottom:1px solid var(--dsw-alias-label-secondary);font-weight:600;text-align:left}
.pr-table tbody tr:last-child td{border-bottom:1px solid var(--dsw-alias-border-l2)}
.pr-table-rules th,.pr-table-rules td{border-top:1px solid var(--dsw-alias-border-l2);border-bottom:1px solid var(--dsw-alias-border-l2)}
.pr-align-l{text-align:left}
.pr-align-c{text-align:center}
.pr-align-r{text-align:right}

/* theorem-like (round 2: localized labels, no redundant "(Theorem)") */
.pr-theorem{margin:1em 0;padding:.65em .9em;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;background:var(--dsw-alias-bg-layer-1)}
.pr-thm-head{font-family:var(--pr-sans);font-size:.85em;font-weight:600;margin-bottom:.25em}
.pr-thm-title{font-weight:500;color:var(--dsw-alias-label-secondary)}
.pr-thm-proof{background:transparent;border-style:dashed}
.pr-thm-qed{text-align:right;font-size:.9em;color:var(--dsw-alias-label-secondary);margin-top:2px}
.pr-theorem .pr-p:last-child{margin-bottom:0}

/* round 2: algorithm block */
.pr-algorithm{margin:1em 0;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);overflow:hidden}
.pr-alg-head{
  display:flex;align-items:baseline;gap:.55em;padding:.5em .8em;border-bottom:1px solid var(--dsw-alias-border-l1);
  background:var(--dsw-alias-bg-layer-2);font-family:var(--pr-sans);font-size:.85em;font-weight:600;
}
.pr-alg-label{flex:none;color:var(--dsw-alias-label-primary)}
.pr-alg-caption{flex:1 1 auto;min-width:0;font-weight:500;color:var(--dsw-alias-label-secondary);text-align:left}
.pr-alg-body{padding:.35em 0;font-family:var(--pr-mono);font-size:.8em;line-height:1.65}
.pr-alg-step{display:flex;align-items:baseline;gap:.45em;padding:.14em .8em;white-space:pre-wrap;overflow-wrap:break-word}
.pr-alg-step:hover{background:var(--dsw-alias-bg-layer-2)}
.pr-alg-keyword{flex:none;font-weight:700;color:var(--dsw-alias-brand-primary);font-family:var(--pr-sans)}
.pr-alg-num{flex:none;min-width:1.5em;text-align:right;color:var(--dsw-alias-label-secondary);font-size:.9em}
.pr-alg-runs{min-width:0;font-family:var(--pr-serif);font-size:1.08em}
.pr-alg-zh{margin:0 .8em .3em;padding:0 0 0 .55em;border-left:2px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-family:var(--pr-serif);font-size:.82em;line-height:1.65}
.pr-alg-zh .pr-zh{margin:0;border-left:none;padding-left:0}
.pr-alg-caption-zh .pr-zh{margin:.15em .8em .35em;border-left:none;padding-left:0}

/* headings inside sections */
.pr-heading{font-family:var(--pr-sans);margin:1.1em 0 .5em;font-weight:600;font-size:1em;display:flex;align-items:baseline;gap:.5em}
.pr-heading-2{font-size:.98em}
.pr-heading-3,.pr-heading-4,.pr-heading-5{font-size:.94em;color:var(--dsw-alias-label-secondary)}
.pr-heading-num{font-family:var(--pr-mono);font-size:.82em;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}

/* code + raw + bib */
.pr-codeblock{margin:1em 0;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;overflow:hidden;background:var(--dsw-alias-bg-layer-1)}
.pr-code-lang{padding:.2em .7em;font-size:.68em;font-family:var(--pr-mono);color:var(--dsw-alias-label-secondary);border-bottom:1px solid var(--dsw-alias-border-l1);text-transform:uppercase;letter-spacing:.06em}
.pr-pre{margin:0;padding:.6em .75em;overflow:auto;font-family:var(--pr-mono);font-size:.78em;line-height:1.6;color:var(--dsw-alias-label-primary)}
.pr-inline-code{font-family:var(--pr-mono);font-size:.9em;padding:1px 4px;border-radius:4px;background:var(--dsw-alias-bg-layer-2)}
.pr-raw{margin:.8em 0;border:1px dashed var(--dsw-alias-border-l2);border-radius:6px;padding:.4em .65em;font-family:var(--pr-sans);font-size:.78em;color:var(--dsw-alias-label-secondary)}
.pr-raw-summary{cursor:pointer;font-weight:500}
.pr-raw-pre{max-height:340px;overflow:auto;margin:.35em 0 0;font-family:var(--pr-mono);font-size:.95em;white-space:pre-wrap;word-break:break-word}
.pr-bib{margin:1.4em 0 0;padding-top:.7em;border-top:1px solid var(--dsw-alias-border-l1)}
.pr-bib-title{font-family:var(--pr-sans);font-size:.95em;font-weight:600;margin:0 0 .45em}
.pr-bib-list{margin:0;padding-left:0;list-style:none;font-size:.84em;line-height:1.6}
.pr-bib-item{display:flex;gap:.5em;margin:.22em 0;text-align:left}
.pr-bib-num{flex:none;min-width:2.1em;font-family:var(--pr-mono);font-size:.9em;color:var(--dsw-alias-label-secondary)}
.pr-bib-text{min-width:0}
.pr-doc-warnings{margin-top:2em;font-family:var(--pr-sans);font-size:.72em;color:var(--dsw-alias-label-secondary)}
.pr-doc-warnings summary{cursor:pointer;margin-bottom:4px}

/* diff strip + deleted sentences */
.pr-diffbar{
  display:flex;align-items:center;justify-content:space-between;gap:.7em;flex-wrap:wrap;
  margin:.9em 0 .2em;padding:.4em .7em;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;
  background:var(--dsw-alias-bg-layer-1);font-family:var(--pr-sans);font-size:.78em;color:var(--dsw-alias-label-secondary);
}
.pr-deleted{margin:.5em 0 .8em;padding:.4em .7em;border:1px dashed var(--dsw-alias-border-l2);border-radius:6px;font-family:var(--pr-sans);font-size:.78em;color:var(--dsw-alias-label-secondary)}
.pr-deleted-summary{cursor:pointer}
.pr-deleted-list{margin:.4em 0 0;padding-left:1.2em}
.pr-deleted-item{margin:.2em 0;line-height:1.5}
.pr-deleted-file{font-family:var(--pr-mono);font-size:.9em;opacity:.8}
.pr-deleted-text{text-decoration:line-through;text-decoration-color:var(--pr-diff-del-color);color:var(--pr-diff-del-color)}

/* misc inline */
.pr-ref,.pr-cite{font-family:var(--pr-sans);font-size:.92em;color:var(--dsw-alias-brand-primary)}
.pr-link{color:var(--dsw-alias-brand-primary);text-decoration:underline;text-underline-offset:2px}
.pr-footnote{font-family:var(--pr-sans);font-size:.75em;color:var(--dsw-alias-brand-primary);cursor:help}
.pr-inline-img{max-width:100%;height:auto;vertical-align:middle}
.pr-raw-run{color:var(--dsw-alias-label-secondary);font-style:italic}
`);

  /* ------------------------------------------------------------ primitives -- */
  PR.cssParts.push(`
.pr-btn{
  display:inline-flex;align-items:center;justify-content:center;gap:.4em;min-height:30px;padding:0 .8em;
  border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-primary);font:inherit;font-size:.96em;cursor:pointer;white-space:nowrap;
  transition:background .12s ease,border-color .12s ease,color .12s ease;
}
.pr-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}
.pr-btn:disabled{opacity:.55;cursor:default}
.pr-btn-sm{min-height:30px;padding:0 .7em;font-size:.95em;border-radius:5px}
.pr-btn-lg{min-height:36px;padding:0 1.2em;font-size:1em;border-radius:8px}
.pr-btn-primary{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary-foreground,#fff)}
.pr-btn-primary:hover:not(:disabled){background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);opacity:.9}
.pr-btn-ghost{background:transparent;border-color:transparent;color:var(--dsw-alias-label-secondary)}
.pr-btn-ghost:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.pr-btn-danger{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}
.pr-btn-danger:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}
.pr-btn-label{display:inline-block}
.pr-btn-active,.pr-btn-active:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
/* round 2/3: body-size stepper (em-scaled with the UI tier, right toolbar) */
.pr-fontctl-wrap{display:inline-flex;align-items:center;gap:.4em;min-width:0}
.pr-fontctl{
  display:inline-flex;align-items:center;gap:2px;padding:2px;border-radius:7px;
  border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);
}
.pr-fontctl-label{font-size:.82em;color:var(--dsw-alias-label-secondary);white-space:nowrap;margin-right:.15em}
.pr-fontctl-btn{
  width:1.7em;height:1.7em;min-width:22px;min-height:22px;padding:0;border:none;border-radius:5px;background:transparent;
  color:var(--dsw-alias-label-secondary);font:inherit;font-size:.9em;line-height:1;cursor:pointer;
}
.pr-fontctl-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.pr-fontctl-btn:disabled{opacity:.4;cursor:default}
.pr-fontctl-value{
  height:1.7em;min-width:3.2em;padding:0 .3em;border:none;border-radius:5px;background:transparent;
  color:var(--dsw-alias-label-primary);font:inherit;font-family:var(--pr-mono);font-size:.82em;
  font-variant-numeric:tabular-nums;cursor:pointer;
}
.pr-fontctl-value:hover{background:var(--dsw-alias-bg-layer-2)}
.pr-ibtn{
  display:inline-flex;align-items:center;justify-content:center;position:relative;flex:none;
  min-width:32px;min-height:32px;padding:0;border:1px solid transparent;border-radius:6px;
  background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;
}
.pr-ibtn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.pr-ibtn.pr-active{color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2)}
.pr-ibtn:disabled{opacity:.45;cursor:default}
.pr-ibtn-badge{
  position:absolute;top:-3px;right:-3px;min-width:14px;height:14px;padding:0 3px;border-radius:7px;
  background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary-foreground,#fff);
  font-family:var(--pr-mono);font-size:9.5px;line-height:14px;text-align:center;
}
.pr-spinner{
  display:inline-block;flex:none;border-radius:50%;box-sizing:border-box;
  border:2px solid var(--dsw-alias-border-l2);border-top-color:var(--dsw-alias-brand-primary);
  animation:pr-spin .8s linear infinite;
}
.pr-select{
  height:1.9em;min-height:26px;padding:0 .4em;border:1px solid var(--dsw-alias-border-l2);border-radius:5px;
  background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:.88em;
}
.pr-select-sm{min-height:24px;font-size:.85em}
.pr-toggle-wrap{display:inline-flex;align-items:center;gap:.4em;font-size:.88em;color:var(--dsw-alias-label-secondary)}
.pr-toggle{
  position:relative;flex:none;width:32px;height:19px;padding:0;border:none;border-radius:10px;
  background:var(--dsw-alias-border-l2);cursor:pointer;transition:background .15s ease;
}
.pr-toggle-on{background:var(--dsw-alias-brand-primary)}
.pr-toggle-knob{
  position:absolute;top:2px;left:2px;width:15px;height:15px;border-radius:50%;
  background:var(--dsw-alias-bg-layer-1);transition:transform .15s ease;
}
.pr-toggle-on .pr-toggle-knob{transform:translateX(13px);background:var(--dsw-alias-label-primary-foreground,#fff)}
.pr-toggle-label{white-space:nowrap}
.pr-checkbox{display:inline-flex;align-items:center;gap:.4em;font-size:.88em;color:var(--dsw-alias-label-primary);cursor:pointer}
.pr-checkbox input{accent-color:var(--dsw-alias-brand-primary);margin:0}
.pr-field{display:flex;flex-direction:column;gap:.28em;margin-bottom:.7em}
.pr-field-inline{flex-direction:row;align-items:center;gap:.55em}
.pr-field-label{font-size:.88em;font-weight:600;color:var(--dsw-alias-label-primary)}
.pr-field-control{display:flex;align-items:center;gap:.45em;min-width:0}
.pr-field-hint{font-size:.8em;color:var(--dsw-alias-label-secondary)}
.pr-pill{
  display:inline-flex;align-items:center;gap:.28em;height:1.4em;padding:0 .5em;border-radius:.45em;
  font-family:var(--pr-mono);font-size:.74em;line-height:1.4em;white-space:nowrap;
}
.pr-pill-muted{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary)}
.pr-pill-brand{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-brand-primary)}
.pr-pill-error{background:var(--pr-diff-del-bg);color:var(--dsw-alias-state-error-primary)}
.pr-pill-success{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-state-success-primary)}
.pr-pill-warn{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-state-warn-primary)}

/* modal + toast (font sizes follow the UI tier in em) */
.pr-modal-mask{
  position:fixed;inset:0;z-index:80;display:flex;align-items:center;justify-content:center;
  padding:24px;background:rgba(0,0,0,.38);
}
.pr-modal{
  display:flex;flex-direction:column;max-width:calc(100vw - 48px);max-height:calc(100vh - 96px);
  border:1px solid var(--dsw-alias-border-l1);border-radius:10px;overflow:hidden;
  background:var(--dsw-alias-bg-overlay);box-shadow:0 14px 44px rgba(0,0,0,.28);
}
.pr-modal-head{flex:none;display:flex;align-items:center;justify-content:space-between;gap:.75em;padding:.75em 1em;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1)}
.pr-modal-title{font-size:.98em;font-weight:600}
.pr-modal-body{flex:1 1 auto;min-height:0;overflow:auto;padding:1.1em;font-size:.92em;line-height:1.6}
.pr-modal-foot{flex:none;display:flex;align-items:center;justify-content:flex-end;gap:.55em;padding:.7em 1em;border-top:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1)}
.pr-toast{
  position:absolute;right:16px;bottom:16px;z-index:90;display:flex;align-items:flex-start;gap:.5em;
  max-width:min(460px,calc(100% - 32px));padding:.6em .75em;border-radius:8px;
  border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-overlay);
  color:var(--dsw-alias-label-primary);box-shadow:0 8px 28px rgba(0,0,0,.2);
  font-size:.88em;line-height:1.5;animation:pr-fade .16s ease;
}
.pr-toast > .pr-icon{margin-top:1px;flex:none}
.pr-toast-msg{flex:1 1 auto;min-width:0;word-break:break-word}
.pr-toast-close{
  flex:none;display:inline-flex;align-items:center;justify-content:center;width:1.4em;height:1.4em;min-width:18px;min-height:18px;
  border:none;border-radius:4px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;padding:0;margin-top:1px;
}
.pr-toast-close:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.pr-toast-error{border-color:var(--dsw-alias-state-error-primary)}
.pr-toast-error > .pr-icon{color:var(--dsw-alias-state-error-primary)}
.pr-toast-success > .pr-icon{color:var(--dsw-alias-state-success-primary)}
.pr-toast-info > .pr-icon{color:var(--dsw-alias-brand-primary)}

/* crash fallback */
.pr-crash{display:flex;align-items:center;justify-content:center;padding:32px;overflow:auto}
.pr-crash-card{
  max-width:620px;width:100%;display:flex;flex-direction:column;align-items:flex-start;gap:10px;
  padding:24px;border:1px solid var(--dsw-alias-state-error-primary);border-radius:10px;
  background:var(--dsw-alias-bg-layer-1);
}
.pr-crash-card > .pr-icon{color:var(--dsw-alias-state-error-primary)}
.pr-crash-title{margin:0;font-size:1.3em}
.pr-crash-msg{width:100%;max-height:160px;overflow:auto;margin:0;padding:8px;border-radius:6px;background:var(--dsw-alias-bg-layer-2);font-family:var(--pr-mono);font-size:.82em;white-space:pre-wrap;word-break:break-word}
`);

  /* -------------------------------------------------------------- landing --- */
  PR.cssParts.push(`
.pr-onboarding{overflow:auto}
.pr-landing{min-height:100%;display:flex;align-items:flex-start;justify-content:center;padding:32px 24px 64px}
.pr-landing-card{
  width:100%;max-width:800px;padding:22px 34px 34px;border:1px solid var(--dsw-alias-border-l1);
  border-radius:18px;background:var(--dsw-alias-bg-layer-1);box-shadow:0 12px 40px rgba(15,23,42,.06);
  display:flex;flex-direction:column;
}
.pr-landing-top{display:flex;align-items:center;justify-content:space-between;gap:12px}
.pr-landing-brand{display:inline-flex;align-items:center;gap:10px;min-width:0}
.pr-logo{
  flex:none;width:36px;height:36px;border-radius:10px;display:flex;align-items:center;justify-content:center;
  background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary-foreground,#fff);
  box-shadow:0 4px 12px rgba(47,111,235,.22);
}
.pr-landing-brand-name{font-size:1.15em;font-weight:700;letter-spacing:-.01em;color:var(--dsw-alias-label-primary)}
.pr-landing-top-actions{display:inline-flex;align-items:center;gap:4px;flex:none}
.pr-guide-btn{color:var(--dsw-alias-label-secondary)}
.pr-guide-btn:hover{color:var(--dsw-alias-label-primary)}
.pr-landing-hero{padding:46px 12px 32px;text-align:center}
.pr-landing-greeting{
  margin:0;font-size:2em;font-weight:600;line-height:1.35;letter-spacing:-.015em;
  color:var(--dsw-alias-label-primary);
}
.pr-landing-openbar{
  display:flex;align-items:center;gap:8px;padding:7px 8px;border-radius:13px;
  border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);
  box-shadow:0 2px 10px rgba(15,23,42,.04);transition:border-color .14s ease,box-shadow .14s ease;
}
.pr-landing-openbar:focus-within{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 3px rgba(47,111,235,.12)}
.pr-path-input{
  flex:1 1 auto;min-width:0;height:2.4em;padding:0 .65em;border:none;border-radius:8px;
  background:transparent;color:var(--dsw-alias-label-primary);font-family:var(--pr-mono);font-size:.86em;outline:none;
}
.pr-path-input::placeholder{color:var(--dsw-alias-label-secondary);opacity:.72}
.pr-landing .pr-inline-warn{margin-top:1.1em}
.pr-landing .pr-errorbanner{margin:0 0 14px}
.pr-recent{margin-top:22px;display:flex;flex-direction:column;gap:9px}
.pr-recent-label{font-size:.78em;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--dsw-alias-label-secondary);padding-left:2px}
.pr-recent-list{display:flex;flex-direction:column;gap:8px}
.pr-recent-card{
  display:flex;align-items:center;gap:13px;width:100%;padding:12px 15px;text-align:left;
  border:1px solid var(--dsw-alias-border-l1);border-radius:12px;
  background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;cursor:pointer;
  transition:border-color .14s ease,background .14s ease,transform .14s ease,box-shadow .14s ease;
}
.pr-recent-card:hover:not(.pr-recent-card-disabled):not(.pr-recent-card-editing){
  border-color:rgba(47,111,235,.45);background:var(--dsw-alias-bg-base);
  box-shadow:0 4px 16px rgba(47,111,235,.08);transform:translateY(-1px);
}
.pr-recent-card-disabled{opacity:.55;cursor:default}
.pr-recent-card-editing{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 2px rgba(47,111,235,.14);cursor:default}
.pr-recent-rename-input{
  width:100%;box-sizing:border-box;height:2em;padding:0 .5em;border-radius:6px;
  border:1px solid var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-primary);font:inherit;font-size:.94em;font-weight:600;outline:none;
}
.pr-ctxmenu{
  position:fixed;z-index:1200;min-width:172px;padding:5px;border-radius:11px;
  border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-overlay);
  box-shadow:0 14px 36px rgba(15,23,42,.18),0 2px 6px rgba(15,23,42,.06);
  display:flex;flex-direction:column;gap:2px;user-select:none;animation:pr-fade .1s ease;
}
.pr-ctxmenu-item{
  display:flex;align-items:center;gap:9px;width:100%;padding:7px 10px;border:none;border-radius:7px;
  background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:.88em;
  cursor:pointer;text-align:left;line-height:1.35;
}
.pr-ctxmenu-item:hover{background:var(--dsw-alias-bg-layer-2)}
.pr-ctxmenu-item-danger{color:var(--dsw-alias-state-error-primary)}
.pr-ctxmenu-item-danger:hover{background:rgba(217,48,38,.09)}
.pr-ctxmenu-sep{height:1px;background:var(--dsw-alias-border-l1);margin:3px 6px}
.pr-recent-icon{
  flex:none;width:36px;height:36px;border-radius:10px;display:flex;align-items:center;justify-content:center;
  background:rgba(47,111,235,.09);color:var(--dsw-alias-brand-primary);transition:background .14s ease;
}
.pr-recent-card:hover:not(:disabled) .pr-recent-icon{background:rgba(47,111,235,.15)}
.pr-recent-meta{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px}
.pr-recent-name{font-size:.96em;font-weight:600;color:var(--dsw-alias-label-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pr-recent-dir{font-family:var(--pr-mono);font-size:.78em;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pr-recent-cta{
  flex:none;display:inline-flex;align-items:center;gap:4px;font-size:.84em;font-weight:500;
  color:var(--dsw-alias-label-secondary);padding:4px 8px;border-radius:7px;transition:color .14s ease,transform .14s ease;
}
.pr-recent-card:hover:not(:disabled) .pr-recent-cta{color:var(--dsw-alias-brand-primary);transform:translateX(2px)}
.pr-landing-divider{height:1px;background:var(--dsw-alias-border-l1);margin:26px 0 22px}
/* user guide modal */
.pr-guide-body{display:flex;flex-direction:column;gap:14px}
.pr-guide-intro{margin:0;font-size:.95em;line-height:1.7;color:var(--dsw-alias-label-secondary)}
.pr-guide-list{display:flex;flex-direction:column;gap:12px}
.pr-guide-sec{
  padding:12px 15px;border-radius:10px;border:1px solid var(--dsw-alias-border-l1);
  background:var(--dsw-alias-bg-layer-1);display:flex;flex-direction:column;gap:5px;
}
.pr-guide-sec-title{margin:0;font-size:.98em;font-weight:600;color:var(--dsw-alias-label-primary)}
.pr-guide-sec-text{margin:0;font-size:.9em;line-height:1.72;color:var(--dsw-alias-label-secondary)}
@media (max-width:820px){
  .pr-landing-card{padding:20px 18px 26px}
  .pr-landing{padding:22px 14px 44px}
  .pr-landing-hero{padding:32px 6px 24px}
  .pr-landing-greeting{font-size:1.55em}
  .pr-landing-openbar{flex-wrap:wrap}
}
`);
})();

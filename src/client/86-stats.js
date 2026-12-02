/**
 * PaperRead feature — foreground-only writing/reviewing time statistics +
 * minimalist 52-week blue activity heatmap (modeled on the user's clean stats card).
 *
 * - Exposes `PR.StatsCard` for direct display on the Landing Home Page.
 * - Registers `PR.features.stats` (order 95):
 *     toolbarRight(fctx)  compact "今日 Xm" pill button to view stats inside a paper
 *     overlays(fctx)      strict foreground-only UsageTracker + StatsModal
 */
(function () {
  'use strict';

  var fx = PR.fx;
  PR.features = PR.features || {};

  var FLUSH_INTERVAL_SECONDS = 30;
  var IDLE_LIMIT_MS = 5 * 60 * 1000; /* 5 min without interaction pauses counting */
  var SPLIT_SCREEN_GRACE_MS = 2 * 60 * 1000; /* allow split-screen reading while visible & recently active */

  var state = {
    data: null,
    loaded: false,
    pendingSeconds: 0,
    modalOpen: false,
  };

  function emitStats() {
    fx.emit('usage-stats', null);
  }

  function localDateKey(date) {
    var d = date || new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function fetchStats() {
    if (!PR.api || typeof PR.api.call !== 'function') return Promise.resolve(null);
    return PR.api
      .call('getUsageStats', {})
      .then(function (data) {
        if (data && typeof data === 'object') {
          state.data = data;
          state.loaded = true;
          emitStats();
        }
        return data;
      })
      .catch(function () {
        state.loaded = true;
        return null;
      });
  }

  function flushPending(projectRoot, useKeepalive) {
    var delta = state.pendingSeconds;
    if (!delta || delta <= 0) return Promise.resolve(null);
    state.pendingSeconds = 0;
    var payload = { seconds: delta, hour: new Date().getHours(), projectRoot: projectRoot || '' };
    if (useKeepalive && typeof fetch === 'function') {
      try {
        var headers = { 'content-type': 'application/json' };
        if (typeof window !== 'undefined' && window.__PAPERREAD_TOKEN__) {
          headers['x-paperread-token'] = window.__PAPERREAD_TOKEN__;
        }
        fetch('/paperread/rpc', {
          method: 'POST',
          headers: headers,
          keepalive: true,
          body: JSON.stringify({ method: 'recordUsage', params: payload }),
        }).catch(function () {});
        return Promise.resolve(null);
      } catch (error) {
        /* fall through */
      }
    }
    if (!PR.api || typeof PR.api.call !== 'function') return Promise.resolve(null);
    return PR.api
      .call('recordUsage', payload, { timeout: 6000 })
      .then(function (data) {
        if (data && typeof data === 'object') {
          state.data = data;
          state.loaded = true;
          emitStats();
        }
        return data;
      })
      .catch(function () {
        /* restore unsent seconds on transient failure */
        state.pendingSeconds += delta;
        return null;
      });
  }

  function openStatsModal() {
    state.modalOpen = true;
    emitStats();
    fetchStats();
  }

  function closeStatsModal() {
    state.modalOpen = false;
    emitStats();
  }

  PR.stats = {
    open: openStatsModal,
    close: closeStatsModal,
    refresh: fetchStats,
  };

  /* ------------------------------------------------------------------ */
  /* duration formatting & heatmap grid helpers                          */
  /* ------------------------------------------------------------------ */

  function formatCompactDuration(totalSeconds) {
    var sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
    if (sec <= 0) return '';
    var hours = Math.floor(sec / 3600);
    var mins = Math.floor((sec % 3600) / 60);
    if (hours > 0) return hours + 'h ' + mins + 'm';
    if (mins > 0) return mins + 'm';
    return '<1m';
  }

  function formatTooltipDuration(totalSeconds) {
    var sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
    if (sec <= 0) return PR.tf('fx.statsNoActivity');
    var hours = Math.floor(sec / 3600);
    var mins = Math.floor((sec % 3600) / 60);
    if (hours > 0) {
      return hours + ' ' + PR.tf('fx.statsHour') + ' ' + mins + ' ' + PR.tf('fx.statsMin');
    }
    if (mins > 0) {
      return mins + ' ' + PR.tf('fx.statsMin');
    }
    return sec + ' ' + PR.tf('fx.statsSec');
  }

  function heatmapLevel(seconds) {
    var sec = Math.max(0, Number(seconds) || 0);
    if (sec <= 0) return 0;
    if (sec < 15 * 60) return 1;
    if (sec < 45 * 60) return 2;
    if (sec < 120 * 60) return 3;
    return 4;
  }

  function formatDateHeading(dateKey) {
    var parts = String(dateKey || '').split('-');
    if (parts.length !== 3) return String(dateKey || '');
    return PR.tf('fx.statsDateFmt', {
      y: parts[0],
      m: String(parseInt(parts[1], 10) || parts[1]),
      d: String(parseInt(parts[2], 10) || parts[2]),
    });
  }

  function buildHeatmapModel(daysMap, todayKey, pendingSeconds) {
    var now = new Date();
    var end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 364);
    var leadPad = start.getDay(); /* 0 = Sunday .. 6 = Saturday */
    var cells = [];
    for (var p = 0; p < leadPad; p++) {
      cells.push({ empty: true, key: 'pad-' + p });
    }
    var monthMarkers = [];
    var lastMonth = -1;
    for (var offset = 0; offset < 365; offset++) {
      var d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset);
      var key = localDateKey(d);
      var col = Math.floor((leadPad + offset) / 7);
      var row = (leadPad + offset) % 7;
      var month = d.getMonth() + 1;
      if (month !== lastMonth) {
        if (monthMarkers.length === 0 || col - monthMarkers[monthMarkers.length - 1].col >= 3) {
          monthMarkers.push({ col: col, month: month });
        }
        lastMonth = month;
      }
      var rec = (daysMap && daysMap[key]) || null;
      var sec = (rec && rec.seconds) || 0;
      if (key === todayKey && pendingSeconds > 0) sec += pendingSeconds;
      var patches = (rec && rec.patchesApplied) || 0;
      var notes = (rec && rec.annotationsCreated) || 0;
      var level = heatmapLevel(sec);
      if (level === 0 && (patches > 0 || notes > 0)) level = 1;
      cells.push({
        empty: false,
        key: key,
        col: col,
        row: row,
        seconds: sec,
        patches: patches,
        notes: notes,
        level: level,
      });
    }
    var totalCols = Math.ceil(cells.length / 7);
    return { cells: cells, monthMarkers: monthMarkers, totalCols: totalCols };
  }

  function cloneHoursWithPending(rawHours, pending, curHour) {
    var out = [];
    for (var i = 0; i < 24; i++) {
      var v = Array.isArray(rawHours) ? Number(rawHours[i]) || 0 : 0;
      out.push(v > 0 ? v : 0);
    }
    if (pending > 0 && curHour >= 0 && curHour < 24) {
      out[curHour] += pending;
    }
    return out;
  }

  function mergeLiveSummary() {
    var base = state.data || {};
    var pending = state.pendingSeconds || 0;
    var curHour = new Date().getHours();
    var todayKey = base.todayKey || localDateKey(new Date());
    var baseToday = base.today || { seconds: 0, annotationsCreated: 0, patchesApplied: 0, manualEdits: 0, hourly: [] };
    var baseMonth = base.month || { seconds: 0, annotationsCreated: 0, patchesApplied: 0, manualEdits: 0, activeDays: 0, hourly: [] };
    var baseAll = base.all || { seconds: 0, annotationsCreated: 0, patchesApplied: 0, manualEdits: 0, activeDays: 0, hourly: [] };
    var baseAct = base.activity || { activeDays: 0, currentStreak: 0, longestStreak: 0, days: {} };

    var todayHadActivity =
      baseToday.seconds > 0 || baseToday.annotationsCreated > 0 || baseToday.patchesApplied > 0 || baseToday.manualEdits > 0;
    var todayNowActive = todayHadActivity || pending > 0;
    var extraDay = !todayHadActivity && todayNowActive ? 1 : 0;

    return {
      todayKey: todayKey,
      pending: pending,
      today: {
        seconds: (baseToday.seconds || 0) + pending,
        annotationsCreated: baseToday.annotationsCreated || 0,
        patchesApplied: baseToday.patchesApplied || 0,
        manualEdits: baseToday.manualEdits || 0,
        hourly: cloneHoursWithPending(baseToday.hourly, pending, curHour),
      },
      month: {
        seconds: (baseMonth.seconds || 0) + pending,
        annotationsCreated: baseMonth.annotationsCreated || 0,
        patchesApplied: baseMonth.patchesApplied || 0,
        manualEdits: baseMonth.manualEdits || 0,
        activeDays: (baseMonth.activeDays || 0) + extraDay,
        hourly: cloneHoursWithPending(baseMonth.hourly, pending, curHour),
      },
      all: {
        seconds: (baseAll.seconds || 0) + pending,
        annotationsCreated: baseAll.annotationsCreated || 0,
        patchesApplied: baseAll.patchesApplied || 0,
        manualEdits: baseAll.manualEdits || 0,
        activeDays: (baseAll.activeDays || 0) + extraDay,
        hourly: cloneHoursWithPending(baseAll.hourly, pending, curHour),
      },
      activity: {
        activeDays: (baseAct.activeDays || 0) + extraDay,
        currentStreak: (baseAct.currentStreak || 0) + extraDay,
        longestStreak: Math.max(baseAct.longestStreak || 0, (baseAct.currentStreak || 0) + extraDay),
        days: baseAct.days || {},
      },
    };
  }

  /* ------------------------------------------------------------------ */
  /* smooth 24-hour monotone cubic spline area chart                     */
  /* ------------------------------------------------------------------ */

  function formatHourRange(hIndex) {
    var h0 = String(hIndex).padStart(2, '0');
    var h1 = String((hIndex + 1) % 24).padStart(2, '0');
    return h0 + ':00–' + (hIndex === 23 ? '24:00' : h1 + ':00');
  }

  /** Monotone cubic Hermite spline (Fritsch-Carlson): smooth transitions, zero dip below baseline. */
  function buildMonotoneSpline(points, baseY) {
    var n = points.length;
    if (n === 0) return { line: '', area: '' };
    if (n === 1) {
      var p0 = points[0];
      return { line: 'M ' + p0.x.toFixed(1) + ' ' + p0.y.toFixed(1), area: '' };
    }
    var d = [];
    for (var i = 0; i < n - 1; i++) {
      var dx = points[i + 1].x - points[i].x;
      d.push(dx !== 0 ? (points[i + 1].y - points[i].y) / dx : 0);
    }
    var m = new Array(n);
    m[0] = d[0];
    m[n - 1] = d[n - 2];
    for (var j = 1; j < n - 1; j++) {
      if (d[j - 1] * d[j] <= 0) m[j] = 0;
      else m[j] = (d[j - 1] + d[j]) / 2;
    }
    for (var k = 0; k < n - 1; k++) {
      if (d[k] === 0) {
        m[k] = 0;
        m[k + 1] = 0;
      } else {
        var a = m[k] / d[k];
        var b = m[k + 1] / d[k];
        var sq = a * a + b * b;
        if (sq > 9) {
          var tau = 3 / Math.sqrt(sq);
          m[k] = tau * a * d[k];
          m[k + 1] = tau * b * d[k];
        }
      }
    }
    var lineParts = ['M ' + points[0].x.toFixed(1) + ' ' + points[0].y.toFixed(1)];
    for (var s = 0; s < n - 1; s++) {
      var pA = points[s];
      var pB = points[s + 1];
      var step = (pB.x - pA.x) / 3;
      var c1x = pA.x + step;
      var c1y = Math.min(baseY, pA.y + m[s] * step);
      var c2x = pB.x - step;
      var c2y = Math.min(baseY, pB.y - m[s + 1] * step);
      lineParts.push(
        'C ' +
          c1x.toFixed(1) +
          ' ' +
          c1y.toFixed(1) +
          ', ' +
          c2x.toFixed(1) +
          ' ' +
          c2y.toFixed(1) +
          ', ' +
          pB.x.toFixed(1) +
          ' ' +
          pB.y.toFixed(1),
      );
    }
    var line = lineParts.join(' ');
    var first = points[0];
    var last = points[n - 1];
    var area = line + ' L ' + last.x.toFixed(1) + ' ' + baseY.toFixed(1) + ' L ' + first.x.toFixed(1) + ' ' + baseY.toFixed(1) + ' Z';
    return { line: line, area: area };
  }

  function HourlyCurveChart(props) {
    var hourly = Array.isArray(props.hourly) && props.hourly.length === 24 ? props.hourly : new Array(24).fill(0);
    var hoverPair = React.useState(-1);
    var hoverHour = hoverPair[0];
    var setHoverHour = hoverPair[1];

    var maxSec = 0;
    var peakHour = -1;
    for (var i = 0; i < 24; i++) {
      var val = Number(hourly[i]) || 0;
      if (val > maxSec) {
        maxSec = val;
        peakHour = i;
      }
    }

    var W = 680;
    var H = 112;
    var padL = 14;
    var padR = 14;
    var padT = 14;
    var baseY = 88;
    var plotW = W - padL - padR;
    var plotH = baseY - padT;
    var denom = maxSec > 0 ? maxSec : 1;

    var points = [];
    for (var hr = 0; hr < 24; hr++) {
      var sec = Number(hourly[hr]) || 0;
      var x = padL + (hr / 23) * plotW;
      var y = maxSec > 0 ? baseY - (sec / denom) * plotH : baseY;
      points.push({ x: x, y: y, sec: sec, hour: hr });
    }
    var paths = buildMonotoneSpline(points, baseY);
    var stepW = plotW / 23;
    var activeHour = hoverHour >= 0 ? hoverHour : peakHour;
    var activePt = activeHour >= 0 ? points[activeHour] : null;
    var xTicks = [0, 6, 12, 18, 23];

    var rightMeta;
    if (hoverHour >= 0) {
      rightMeta = h(
        'span',
        { className: 'prfx-hourly-hover' },
        formatHourRange(hoverHour) + ' · ' + formatTooltipDuration(hourly[hoverHour] || 0),
      );
    } else if (peakHour >= 0 && maxSec > 0) {
      rightMeta = h(
        'span',
        null,
        PR.tf('fx.statsHourlyPeak', { range: formatHourRange(peakHour), time: formatTooltipDuration(maxSec) }),
      );
    } else {
      rightMeta = h('span', null, PR.tf('fx.statsHourlyEmpty'));
    }

    var hoverPt = hoverHour >= 0 ? points[hoverHour] : null;
    var hoverLeftPct = hoverPt ? Math.min(84, Math.max(16, (hoverPt.x / W) * 100)) : 50;
    var hoverSec = hoverPt ? hoverPt.sec : 0;

    return h(
      'div',
      {
        className: 'prfx-hourly',
        onMouseLeave: function () {
          setHoverHour(-1);
        },
      },
      h(
        'div',
        { className: 'prfx-hourly-head' },
        h('span', null, PR.tf('fx.statsHourlyTitle')),
        rightMeta,
      ),
      h(
        'div',
        { className: 'prfx-hourly-stage' },
        h(
          'svg',
          {
            className: 'prfx-hourly-svg',
            viewBox: '0 0 ' + W + ' ' + H,
            preserveAspectRatio: 'none',
            role: 'img',
            'aria-label': PR.tf('fx.statsHourlyTitle'),
          },
          h(
            'defs',
            null,
            h(
              'linearGradient',
              { id: 'prfxHourlyGrad', x1: '0', y1: '0', x2: '0', y2: '1' },
              h('stop', { offset: '0%', stopColor: '#2f6feb', stopOpacity: '0.24' }),
              h('stop', { offset: '100%', stopColor: '#2f6feb', stopOpacity: '0.01' }),
            ),
          ),
          h('line', { className: 'prfx-hourly-gridline', x1: padL, y1: Math.round((padT + baseY) / 2), x2: W - padR, y2: Math.round((padT + baseY) / 2) }),
          h('line', { className: 'prfx-hourly-axis', x1: padL, y1: baseY, x2: W - padR, y2: baseY }),
          maxSec > 0 ? h('path', { d: paths.area, fill: 'url(#prfxHourlyGrad)' }) : null,
          h('path', { className: 'prfx-hourly-stroke', d: paths.line }),
          hoverPt
            ? h('line', {
                className: 'prfx-hourly-crosshair',
                x1: hoverPt.x.toFixed(1),
                y1: padT,
                x2: hoverPt.x.toFixed(1),
                y2: baseY,
              })
            : null,
          activePt && (maxSec > 0 || hoverHour >= 0)
            ? h(
                React.Fragment,
                null,
                hoverHour >= 0
                  ? h('circle', { className: 'prfx-hourly-dot-halo', cx: activePt.x.toFixed(1), cy: activePt.y.toFixed(1), r: 8 })
                  : null,
                h('circle', { className: 'prfx-hourly-dot', cx: activePt.x.toFixed(1), cy: activePt.y.toFixed(1), r: hoverHour >= 0 ? 4.5 : 4 }),
              )
            : null,
          xTicks.map(function (hrIdx) {
            var tx = padL + (hrIdx / 23) * plotW;
            var anchor = hrIdx === 0 ? 'start' : hrIdx === 23 ? 'end' : 'middle';
            return h(
              'text',
              { key: 'xt-' + hrIdx, className: 'prfx-hourly-xlabel', x: tx.toFixed(1), y: H - 4, textAnchor: anchor },
              String(hrIdx).padStart(2, '0') + ':00',
            );
          }),
          points.map(function (pt) {
            var hx = Math.max(0, pt.x - stepW / 2);
            return h('rect', {
              key: 'hit-' + pt.hour,
              className: 'prfx-hourly-hit',
              'data-hour': String(pt.hour),
              x: hx.toFixed(1),
              y: 0,
              width: stepW.toFixed(1),
              height: baseY,
              onMouseEnter: function () {
                setHoverHour(pt.hour);
              },
            });
          }),
        ),
        hoverPt
          ? h(
              'div',
              {
                className: 'prfx-stats-pop prfx-stats-pop-hourly',
                role: 'tooltip',
                style: {
                  left: hoverLeftPct.toFixed(1) + '%',
                  top: Math.max(4, Math.round(hoverPt.y) - 12) + 'px',
                },
              },
              h('div', { className: 'prfx-stats-pop-head' }, formatHourRange(hoverPt.hour)),
              h(
                'div',
                { className: 'prfx-stats-pop-row' },
                h(
                  'span',
                  { className: 'prfx-stats-pop-left' },
                  h('span', { className: fx.cls('prfx-stats-pop-dot', hoverSec <= 0 ? 'prfx-stats-pop-dot-muted' : '') }),
                  h('span', null, PR.tf('fx.statsPopHourlyDuration')),
                ),
                h(
                  'span',
                  { className: fx.cls('prfx-stats-pop-val', hoverSec <= 0 ? 'prfx-stats-pop-val-muted' : '') },
                  formatTooltipDuration(hoverSec),
                ),
              ),
            )
          : null,
      ),
    );
  }

  /* ------------------------------------------------------------------ */
  /* minimalist StatsCard (used on Landing Home Page & in StatsModal)    */
  /* ------------------------------------------------------------------ */

  function renderBigDuration(totalSeconds) {
    var sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
    var hours = Math.floor(sec / 3600);
    var mins = Math.floor((sec % 3600) / 60);
    var remSec = sec % 60;
    if (hours > 0) {
      return h(
        'div',
        { className: 'prfx-stats-bignum' },
        h('span', { className: 'prfx-stats-num' }, String(hours)),
        h('span', { className: 'prfx-stats-unit' }, PR.tf('fx.statsHour')),
        h('span', { className: 'prfx-stats-num' }, String(mins)),
        h('span', { className: 'prfx-stats-unit' }, PR.tf('fx.statsMin')),
      );
    }
    if (mins > 0) {
      return h(
        'div',
        { className: 'prfx-stats-bignum' },
        h('span', { className: 'prfx-stats-num' }, String(mins)),
        h('span', { className: 'prfx-stats-unit' }, PR.tf('fx.statsMin')),
      );
    }
    if (remSec > 0) {
      return h(
        'div',
        { className: 'prfx-stats-bignum' },
        h('span', { className: 'prfx-stats-num' }, String(remSec)),
        h('span', { className: 'prfx-stats-unit' }, PR.tf('fx.statsSec')),
      );
    }
    return h(
      'div',
      { className: 'prfx-stats-bignum' },
      h('span', { className: 'prfx-stats-num' }, '0'),
      h('span', { className: 'prfx-stats-unit' }, PR.tf('fx.statsMin')),
    );
  }

  PR.StatsCard = function StatsCard(props) {
    var inModal = !!(props && props.inModal);
    var embedded = !!(props && props.embedded);
    fx.useSignal('usage-stats');
    var tabPair = React.useState('today'); /* 'today' | 'month' | 'all' */
    var tab = tabPair[0];
    var setTab = tabPair[1];
    var hoverDayPair = React.useState(null); /* { cell, x, y } */
    var hoverDay = hoverDayPair[0];
    var setHoverDay = hoverDayPair[1];
    var heatmapStageRef = React.useRef(null);

    React.useEffect(function () {
      fetchStats();
    }, []);

    var summary = mergeLiveSummary();
    var metric = tab === 'today' ? summary.today : tab === 'month' ? summary.month : summary.all;
    var heroLabel =
      tab === 'today'
        ? PR.tf('fx.statsTodayLabel')
        : tab === 'month'
          ? PR.tf('fx.statsMonthLabel')
          : PR.tf('fx.statsAllLabel');
    var subLine =
      tab === 'today'
        ? PR.tf('fx.statsSubToday', { patches: metric.patchesApplied, notes: metric.annotationsCreated })
        : PR.tf('fx.statsSubPeriod', {
            days: metric.activeDays || 0,
            patches: metric.patchesApplied,
            notes: metric.annotationsCreated,
          });

    var heatmap = buildHeatmapModel(summary.activity.days, summary.todayKey, summary.pending);
    var gridWidthPx = heatmap.totalCols * 13 - 3;

    return h(
      'section',
      {
        className: fx.cls('prfx-stats-card', inModal ? 'prfx-stats-card-modal' : '', embedded ? 'prfx-stats-card-embedded' : ''),
        'aria-label': PR.tf('fx.statsTitle'),
      },
      h(
        'div',
        { className: 'prfx-stats-head' },
        h('h2', { className: 'prfx-stats-title' }, PR.tf('fx.statsTitle')),
        h(
          'div',
          { className: 'prfx-stats-seg', role: 'tablist' },
          [
            ['today', PR.tf('fx.statsTabToday')],
            ['month', PR.tf('fx.statsTabMonth')],
            ['all', PR.tf('fx.statsTabAll')],
          ].map(function (entry) {
            return h(
              'button',
              {
                key: entry[0],
                type: 'button',
                role: 'tab',
                'aria-selected': tab === entry[0] ? 'true' : 'false',
                className: fx.cls('prfx-stats-seg-btn', tab === entry[0] ? 'prfx-stats-seg-on' : ''),
                onClick: function () {
                  setTab(entry[0]);
                },
              },
              entry[1],
            );
          }),
        ),
      ),
      h(
        'div',
        { className: 'prfx-stats-hero' },
        h(
          'div',
          { className: 'prfx-stats-labelrow' },
          h('span', null, heroLabel),
          h(
            'span',
            { className: 'prfx-tipwrap' },
            h('i', { className: 'prfx-stats-info', 'aria-label': PR.tf('fx.statsRuleTip') }, 'i'),
            h('span', { className: 'prfx-tooltip', role: 'tooltip' }, h('span', null, PR.tf('fx.statsRuleTip'))),
          ),
        ),
        renderBigDuration(metric.seconds),
        h('div', { className: 'prfx-stats-sub' }, subLine),
        h(HourlyCurveChart, { hourly: metric.hourly }),
      ),
      h('div', { className: 'prfx-stats-divider' }),
      h(
        'div',
        { className: 'prfx-stats-activity' },
        h('div', { className: 'prfx-stats-act-title' }, PR.tf('fx.statsActivityTitle')),
        h(
          'div',
          { className: 'prfx-stats-act-sub' },
          PR.tf('fx.statsActivitySummary', {
            active: summary.activity.activeDays,
            cur: summary.activity.currentStreak,
            max: summary.activity.longestStreak,
          }),
        ),
        h(
          'div',
          {
            ref: heatmapStageRef,
            className: 'prfx-heatmap-stage',
            onMouseLeave: function () {
              setHoverDay(null);
            },
          },
          h(
            'div',
            { className: 'prfx-heatmap-wrap' },
            h(
              'div',
              { className: 'prfx-heatmap-inner', style: { width: gridWidthPx + 'px' } },
              h(
                'div',
                { className: 'prfx-heatmap-months' },
                heatmap.monthMarkers.map(function (m) {
                  return h(
                    'span',
                    {
                      key: 'm-' + m.col + '-' + m.month,
                      className: 'prfx-heatmap-month',
                      style: { left: m.col * 13 + 'px' },
                    },
                    String(m.month) + PR.tf('fx.statsMonthSuffix'),
                  );
                }),
              ),
              h(
                'div',
                { className: 'prfx-heatmap-grid' },
                heatmap.cells.map(function (cell) {
                  if (cell.empty) {
                    return h('span', { key: cell.key, className: 'prfx-hm-cell prfx-hm-empty', 'aria-hidden': 'true' });
                  }
                  var isActive = !!(hoverDay && hoverDay.cell && hoverDay.cell.key === cell.key);
                  return h('span', {
                    key: cell.key,
                    'data-day': cell.key,
                    className: fx.cls(
                      'prfx-hm-cell',
                      cell.level > 0 ? 'prfx-hm-l' + cell.level : '',
                      isActive ? 'prfx-hm-cell-active' : '',
                    ),
                    onMouseEnter: function (event) {
                      var stageEl = heatmapStageRef.current;
                      var cellEl = event.currentTarget;
                      var x = cell.col * 13 + 7;
                      var y = 22 + cell.row * 13;
                      if (stageEl && cellEl && typeof stageEl.getBoundingClientRect === 'function') {
                        var sr = stageEl.getBoundingClientRect();
                        var cr = cellEl.getBoundingClientRect();
                        if (sr.width > 0) {
                          x = cr.left - sr.left + cr.width / 2;
                          y = cr.top - sr.top - 10;
                          var halfPop = 112;
                          x = Math.min(Math.max(halfPop, x), Math.max(halfPop, sr.width - halfPop));
                        }
                      }
                      setHoverDay({ cell: cell, x: Math.round(x), y: Math.round(y) });
                    },
                  });
                }),
              ),
            ),
          ),
          hoverDay && hoverDay.cell
            ? h(
                'div',
                {
                  className: 'prfx-stats-pop prfx-stats-pop-day',
                  role: 'tooltip',
                  style: {
                    left: hoverDay.x + 'px',
                    top: hoverDay.y + 'px',
                  },
                },
                h('div', { className: 'prfx-stats-pop-head' }, formatDateHeading(hoverDay.cell.key)),
                h(
                  'div',
                  { className: 'prfx-stats-pop-row' },
                  h(
                    'span',
                    { className: 'prfx-stats-pop-left' },
                    h('span', { className: fx.cls('prfx-stats-pop-dot', hoverDay.cell.seconds <= 0 ? 'prfx-stats-pop-dot-muted' : '') }),
                    h('span', null, PR.tf('fx.statsPopDuration')),
                  ),
                  h(
                    'span',
                    { className: fx.cls('prfx-stats-pop-val', hoverDay.cell.seconds <= 0 ? 'prfx-stats-pop-val-muted' : '') },
                    formatTooltipDuration(hoverDay.cell.seconds),
                  ),
                ),
                hoverDay.cell.patches > 0 || hoverDay.cell.notes > 0
                  ? h(
                      React.Fragment,
                      null,
                      h('div', { className: 'prfx-stats-pop-sep' }),
                      h(
                        'div',
                        { className: 'prfx-stats-pop-foot' },
                        PR.tf('fx.statsSubToday', { patches: hoverDay.cell.patches, notes: hoverDay.cell.notes }),
                      ),
                    )
                  : null,
              )
            : null,
        ),
      ),
    );
  };

  /* ------------------------------------------------------------------ */
  /* foreground-only live tracker + toolbar pill + modal                 */
  /* ------------------------------------------------------------------ */

  function UsageTracker(props) {
    var fctx = props.fctx;
    var projectRoot = fx.projectRoot(fctx);
    var rootRef = fx.useLatest(projectRoot);
    var lastActivityRef = React.useRef(Date.now());
    var tickCountRef = React.useRef(0);

    React.useEffect(function () {
      fetchStats();

      function markActive() {
        lastActivityRef.current = Date.now();
      }

      function isForegroundVisible() {
        if (typeof document === 'undefined') return false;
        if (document.visibilityState !== 'visible') return false;
        var idleMs = Date.now() - lastActivityRef.current;
        if (idleMs >= IDLE_LIMIT_MS) return false;
        var hasFocus = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
        return hasFocus || idleMs < SPLIT_SCREEN_GRACE_MS;
      }

      function onVisibilityChange() {
        if (document.visibilityState === 'visible') {
          markActive();
        } else {
          flushPending(rootRef.current, true);
        }
      }

      function onPageHide() {
        flushPending(rootRef.current, true);
      }

      var activityEvents = ['mousemove', 'mousedown', 'keydown', 'wheel', 'scroll', 'touchstart'];
      for (var i = 0; i < activityEvents.length; i++) {
        window.addEventListener(activityEvents[i], markActive, { passive: true, capture: true });
      }
      window.addEventListener('focus', markActive);
      document.addEventListener('visibilitychange', onVisibilityChange);
      window.addEventListener('pagehide', onPageHide);
      window.addEventListener('beforeunload', onPageHide);

      var interval = window.setInterval(function () {
        if (!isForegroundVisible()) return;
        state.pendingSeconds += 1;
        tickCountRef.current += 1;
        if (state.pendingSeconds >= FLUSH_INTERVAL_SECONDS) {
          flushPending(rootRef.current, false);
        } else if (state.modalOpen || !rootRef.current || tickCountRef.current % 5 === 0) {
          emitStats();
        }
      }, 1000);

      return function () {
        window.clearInterval(interval);
        for (var j = 0; j < activityEvents.length; j++) {
          window.removeEventListener(activityEvents[j], markActive, { capture: true });
        }
        window.removeEventListener('focus', markActive);
        document.removeEventListener('visibilitychange', onVisibilityChange);
        window.removeEventListener('pagehide', onPageHide);
        window.removeEventListener('beforeunload', onPageHide);
        flushPending(rootRef.current, true);
      };
    }, []);

    return null;
  }

  fx.registerFeature('stats', {
    id: 'stats',
    order: 95,
    overlays: function (fctx) {
      return fx.guard(
        'stats.overlays',
        h(UsageTracker, { fctx: fctx, key: 'prfx-usage-tracker' }),
      );
    },
  });
})();

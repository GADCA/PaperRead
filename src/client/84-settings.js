/**
 * PaperRead feature — clean, minimalist settings dialog.
 *
 * Registers PR.features.settings (order 40):
 *   toolbarRight(fctx)  gear icon button that opens the modal
 *   overlays(fctx)      settings modal with:
 *                       - two font-size steppers (正文 / 界面)
 *                       - 4 reading & translation switches (中英对照 / 逐句对照 / 划词翻译 / 自动翻译)
 *                       - model / apiBase / concurrency (faded placeholders for defaults)
 *                       - password-masked API Key input with eye toggle + env fallback
 *                       - glossary
 */
(function () {
  'use strict';

  var fx = PR.fx;
  PR.hooks = PR.hooks || {};
  PR.features = PR.features || {};

  var DEFAULT_MODEL = 'deepseek-flash';
  var DEFAULT_API_BASE = 'https://api.deepseek.com';
  var DEFAULT_CONCURRENCY = 3;

  var settingsUi = {
    open: false,
    loading: false,
    saving: false,
    data: null,
    error: '',
    notice: '',
  };

  function emitUi() {
    fx.emit('settings-ui', null);
  }

  function openSettings() {
    settingsUi.open = true;
    settingsUi.error = '';
    settingsUi.notice = '';
    settingsUi.data = null;
    emitUi();
  }

  function closeSettings() {
    settingsUi.open = false;
    settingsUi.error = '';
    settingsUi.notice = '';
    emitUi();
  }

  function defaultForm() {
    return {
      model: '',
      apiBase: '',
      concurrency: '',
      glossary: '',
      hasApiKey: false,
      hasStoredApiKey: false,
      keySource: '',
    };
  }

  function normalizeData(raw) {
    var src = raw || {};
    var model = typeof src.model === 'string' ? src.model.trim() : '';
    var apiBase = typeof src.apiBase === 'string' ? src.apiBase.trim() : '';
    var concNum = Number(src.concurrency);
    var concStr = '';
    if (Number.isInteger(concNum) && concNum >= 1 && concNum <= 8 && concNum !== DEFAULT_CONCURRENCY) {
      concStr = String(concNum);
    }
    return {
      model: model && model !== DEFAULT_MODEL ? model : '',
      apiBase: apiBase && apiBase !== DEFAULT_API_BASE ? apiBase : '',
      concurrency: concStr,
      glossary: src.glossary == null ? '' : String(src.glossary),
      hasApiKey: !!src.hasApiKey,
      hasStoredApiKey: !!src.hasStoredApiKey,
      keySource: src.keySource || '',
    };
  }

  function fieldLabel(title, note, extra) {
    return h(
      'span',
      { className: 'prfx-key-head' },
      h('span', null, title, note ? h('span', { className: 'prfx-label-note' }, '（' + note + '）') : null),
      extra || null,
    );
  }

  /* ------------------------------------------------------------------ */
  /* toolbar                                                             */
  /* ------------------------------------------------------------------ */

  function SettingsToolbarButton(props) {
    var fctx = props.fctx;
    fx.useSignal('settings-ui');
    return fx.ui.iconButton({
      icon: 'settings',
      title: PR.tf('fx.settings'),
      active: settingsUi.open,
      onClick: openSettings,
    });
  }

  /* ------------------------------------------------------------------ */
  /* ROUND3 A: two font-size tiers (reader / UI)                         */
  /* ------------------------------------------------------------------ */

  var FONT_DEFAULTS = { readerFontSize: 16, uiFontSize: 14 };
  var FONT_RANGES = { readerFontSize: [12, 24], uiFontSize: [12, 18] };

  function clampFont(key, value) {
    var range = FONT_RANGES[key] || [12, 24];
    var number = Number(value);
    if (!isFinite(number)) return FONT_DEFAULTS[key];
    return Math.round(Math.min(range[1], Math.max(range[0], number)));
  }

  function setFontPref(fctx, key, value) {
    var clamped = clampFont(key, value);
    var actionName = key === 'uiFontSize' ? 'setUiFontSize' : 'setReaderFontSize';
    if (fx.has(fctx, actionName)) fx.act(fctx, actionName, clamped);
    else fx.setPref(fctx, key, clamped);
    emitUi();
    return clamped;
  }

  function FontStepper(props) {
    var value = clampFont(props.prefKey, props.value);
    var range = FONT_RANGES[props.prefKey];
    var dec = function () {
      props.onChange(clampFont(props.prefKey, value - 1));
    };
    var inc = function () {
      props.onChange(clampFont(props.prefKey, value + 1));
    };
    var reset = function () {
      props.onChange(FONT_DEFAULTS[props.prefKey]);
    };
    return h(
      'div',
      { className: 'prfx-fontctl' },
      fx.ui.button({ size: 'sm', disabled: value <= range[0], title: PR.tf('fx.fontDecrease'), onClick: dec }, '−'),
      h('span', { className: 'prfx-fontctl-value' }, PR.tf('fx.fontPx', { n: value })),
      fx.ui.button({ size: 'sm', disabled: value >= range[1], title: PR.tf('fx.fontIncrease'), onClick: inc }, '+'),
      fx.ui.button({ size: 'sm', title: PR.tf('fx.fontReset'), onClick: reset }, '↺ ' + PR.tf('fx.fontReset')),
    );
  }

  /* ------------------------------------------------------------------ */
  /* settings modal                                                      */
  /* ------------------------------------------------------------------ */

  function SettingsModal(props) {
    var fctx = props.fctx;
    fx.useSignal('settings-ui');
    var prefs = fx.usePrefs(fctx);
    var formPair = React.useState(null);
    var form = formPair[0];
    var setForm = formPair[1];
    var noticePair = React.useState('');
    var notice = noticePair[0];
    var setNotice = noticePair[1];
    var apiKeyPair = React.useState('');
    var apiKeyInput = apiKeyPair[0];
    var setApiKeyInput = apiKeyPair[1];
    var apiKeyDirtyPair = React.useState(false);
    var apiKeyDirty = apiKeyDirtyPair[0];
    var setApiKeyDirty = apiKeyDirtyPair[1];
    var showKeyPair = React.useState(false);
    var showKey = showKeyPair[0];
    var setShowKey = showKeyPair[1];

    React.useEffect(
      function () {
        if (!settingsUi.open) {
          setApiKeyInput('');
          setApiKeyDirty(false);
          setShowKey(false);
          setNotice('');
          return undefined;
        }
        var cancelled = false;
        settingsUi.loading = true;
        settingsUi.error = '';
        setApiKeyInput('');
        setApiKeyDirty(false);
        setShowKey(false);
        var state = fx.state(fctx);
        if (state && state.settings) setForm(normalizeData(state.settings));
        emitUi();
        PR.api
          .call('getSettings', {})
          .then(function (data) {
            if (cancelled) return;
            var normalized = normalizeData(data);
            settingsUi.loading = false;
            settingsUi.data = normalized;
            setForm(normalized);
            fx.act(fctx, 'setSettings', data || normalized);
            emitUi();
          })
          .catch(function (error) {
            if (cancelled) return;
            settingsUi.loading = false;
            settingsUi.error = PR.tf('fx.settingsLoadFailed', { message: fx.errorText(error) });
            var fallback = fx.state(fctx).settings;
            setForm(normalizeData(fallback));
            emitUi();
          });
        return function () {
          cancelled = true;
        };
      },
      [settingsUi.open],
    );

    if (!settingsUi.open) return null;

    var data = form || normalizeData(settingsUi.data || fx.state(fctx).settings);

    var setField = function (key, value) {
      var next = Object.assign({}, data);
      next[key] = value;
      setForm(next);
    };

    var save = function () {
      var model = String(data.model || '').trim() || DEFAULT_MODEL;
      var apiBase = String(data.apiBase || '').trim() || DEFAULT_API_BASE;
      var rawConc = String(data.concurrency == null ? '' : data.concurrency).trim();
      var concurrency = rawConc ? Math.round(Number(rawConc)) : DEFAULT_CONCURRENCY;
      if (!isFinite(concurrency) || concurrency < 1) concurrency = 1;
      if (concurrency > 8) concurrency = 8;

      settingsUi.saving = true;
      settingsUi.error = '';
      settingsUi.notice = '';
      emitUi();

      var patch = {
        model: model,
        apiBase: apiBase,
        concurrency: concurrency,
        glossary: String(data.glossary || ''),
      };
      if (apiKeyDirty) {
        patch.apiKey = String(apiKeyInput || '').trim();
      }

      PR.api.call('saveSettings', { patch: patch }).then(
        function (saved) {
          settingsUi.saving = false;
          var normalized = normalizeData(saved || Object.assign({}, data, patch));
          settingsUi.data = normalized;
          setForm(normalized);
          setApiKeyInput('');
          setApiKeyDirty(false);
          setShowKey(false);
          fx.act(fctx, 'setSettings', saved || normalized);
          setNotice(PR.tf('fx.settingsSaved'));
          emitUi();
          fx.toastFor(fctx, PR.tf('fx.settingsSaved'), 'success');
        },
        function (error) {
          settingsUi.saving = false;
          settingsUi.error = PR.tf('fx.settingsSaveFailed', { message: fx.errorText(error) });
          emitUi();
        },
      );
    };

    var clearManualKey = function () {
      if (settingsUi.saving) return;
      settingsUi.saving = true;
      settingsUi.error = '';
      emitUi();
      PR.api.call('saveSettings', { patch: { apiKey: '' } }).then(
        function (saved) {
          settingsUi.saving = false;
          var normalized = normalizeData(saved || data);
          settingsUi.data = normalized;
          setForm(normalized);
          setApiKeyInput('');
          setApiKeyDirty(false);
          fx.act(fctx, 'setSettings', saved || normalized);
          emitUi();
          fx.toastFor(fctx, PR.tf('fx.settingsSaved'), 'success');
        },
        function (error) {
          settingsUi.saving = false;
          settingsUi.error = PR.tf('fx.settingsSaveFailed', { message: fx.errorText(error) });
          emitUi();
        },
      );
    };

    var sourceLabel =
      data.keySource === 'settings'
        ? PR.tf('fx.settingsKeySourceSettings')
        : data.keySource === 'env' || data.keySource === 'windows-user-env'
          ? PR.tf('fx.settingsKeySourceEnv')
          : '';
    var keyBadge = data.hasApiKey
      ? h('span', { className: 'prfx-badge' }, '✓ ' + PR.tf('fx.settingsKeyPresent') + (sourceLabel ? ' · ' + sourceLabel : ''))
      : h('span', { className: 'prfx-badge prfx-badge-err' }, '✗ ' + PR.tf('fx.settingsKeyMissing'));

    var footer = h(
      React.Fragment,
      null,
      fx.ui.button({ onClick: closeSettings }, PR.tf('fx.settingsClose')),
      fx.ui.button(
        { variant: 'primary', disabled: settingsUi.saving || settingsUi.loading, onClick: save },
        settingsUi.saving ? PR.tf('fx.settingsSaving') : PR.tf('fx.settingsSave'),
      ),
    );

    return h(
      fx.Modal,
      { open: true, title: PR.tf('fx.settingsTitle'), onClose: closeSettings, footer: footer, width: '600px' },
      h(
        'div',
        { 'data-prfx-ignore-selection': '1' },
        settingsUi.loading
          ? h('div', { className: 'prfx-row' }, fx.ui.spinner(), h('span', { className: 'prfx-muted' }, PR.tf('fx.loading')))
          : null,
        h('div', { className: 'prfx-label prfx-settings-section' }, PR.tf('fx.settingsFonts')),
        fx.ui.field({
          label: fieldLabel(PR.tf('fx.settingsReaderFont'), PR.tf('fx.settingsReaderFontHint')),
          children: h(FontStepper, {
            prefKey: 'readerFontSize',
            value: prefs.readerFontSize != null ? prefs.readerFontSize : FONT_DEFAULTS.readerFontSize,
            onChange: function (value) {
              setFontPref(fctx, 'readerFontSize', value);
            },
          }),
        }),
        fx.ui.field({
          label: fieldLabel(PR.tf('fx.settingsUiFont'), PR.tf('fx.settingsUiFontHint')),
          children: h(FontStepper, {
            prefKey: 'uiFontSize',
            value: prefs.uiFontSize != null ? prefs.uiFontSize : FONT_DEFAULTS.uiFontSize,
            onChange: function (value) {
              setFontPref(fctx, 'uiFontSize', value);
            },
          }),
        }),
        h('div', { className: 'prfx-sep' }),
        h('div', { className: 'prfx-label prfx-settings-section' }, PR.tf('fx.settingsReadingSwitches')),
        h(
          'div',
          { className: 'prfx-settings-switches' },
          fx.ui.toggle({
            checked: !!prefs.showZh,
            label: PR.tf('fx.showZh'),
            title: PR.tf('fx.showZhTip'),
            onChange: function (value) {
              fx.setPref(fctx, 'showZh', !!value);
              if (value && PR.translation && typeof PR.translation.start === 'function') {
                var snap = typeof PR.translation.snapshot === 'function' ? PR.translation.snapshot() : null;
                if (!snap || snap.state === 'cached') PR.translation.start(fctx, 'all');
              }
            },
          }),
          fx.ui.toggle({
            checked: prefs.showSentences !== false,
            label: PR.tf('fx.sentenceHover'),
            title: PR.tf('fx.sentenceHoverTip'),
            onChange: function (value) {
              fx.setPref(fctx, 'showSentences', !!value);
            },
          }),
          fx.ui.toggle({
            checked: prefs.selectionTranslate !== false,
            label: PR.tf('fx.selectionTranslate'),
            title: PR.tf('fx.selectionTranslateTip'),
            onChange: function (value) {
              fx.setPref(fctx, 'selectionTranslate', !!value);
            },
          }),
          fx.ui.toggle({
            checked: prefs.autoTranslate !== false,
            label: PR.tf('fx.autoTranslate'),
            title: PR.tf('fx.autoTranslateTip'),
            onChange: function (value) {
              fx.setPref(fctx, 'autoTranslate', !!value);
            },
          }),
        ),
        h('div', { className: 'prfx-sep' }),
        fx.ui.field({
          label: fieldLabel(PR.tf('fx.settingsModel'), PR.tf('fx.settingsModelNote')),
          children: h('input', {
            className: 'prfx-input',
            type: 'text',
            value: data.model,
            placeholder: DEFAULT_MODEL,
            onChange: function (event) {
              setField('model', event.target.value);
            },
          }),
        }),
        fx.ui.field({
          label: fieldLabel(PR.tf('fx.settingsApiBase'), PR.tf('fx.settingsApiBaseNote')),
          children: h('input', {
            className: 'prfx-input',
            type: 'text',
            value: data.apiBase,
            placeholder: DEFAULT_API_BASE,
            onChange: function (event) {
              setField('apiBase', event.target.value);
            },
          }),
        }),
        fx.ui.field({
          label: fieldLabel(PR.tf('fx.settingsConcurrency'), PR.tf('fx.settingsConcurrencyNote')),
          children: h('input', {
            className: 'prfx-input',
            type: 'number',
            min: 1,
            max: 8,
            step: 1,
            value: data.concurrency,
            placeholder: String(DEFAULT_CONCURRENCY),
            onChange: function (event) {
              setField('concurrency', event.target.value);
            },
          }),
        }),
        fx.ui.field({
          label: fieldLabel(PR.tf('fx.settingsApiKey'), PR.tf('fx.settingsApiKeyNote'), keyBadge),
          children: h(
            'div',
            { className: 'prfx-key-row' },
            h(
              'div',
              { className: 'prfx-key-wrap' },
              h('input', {
                className: 'prfx-input prfx-key-input',
                type: showKey ? 'text' : 'password',
                autoComplete: 'off',
                spellCheck: false,
                value: apiKeyInput,
                placeholder: data.hasStoredApiKey ? PR.tf('fx.settingsApiKeyStoredPh') : PR.tf('fx.settingsApiKeyPh'),
                onChange: function (event) {
                  setApiKeyInput(event.target.value);
                  setApiKeyDirty(true);
                },
              }),
              h(
                'button',
                {
                  type: 'button',
                  className: 'prfx-key-eye',
                  title: showKey ? PR.tf('fx.settingsApiKeyHide') : PR.tf('fx.settingsApiKeyShow'),
                  'aria-label': showKey ? PR.tf('fx.settingsApiKeyHide') : PR.tf('fx.settingsApiKeyShow'),
                  onClick: function () {
                    setShowKey(function (prev) {
                      return !prev;
                    });
                  },
                },
                fx.ui.icon(showKey ? 'eyeOff' : 'eye', showKey ? '🙈' : '👁'),
              ),
            ),
            data.hasStoredApiKey
              ? fx.ui.button({ size: 'sm', disabled: settingsUi.saving, onClick: clearManualKey }, PR.tf('fx.settingsApiKeyClear'))
              : null,
          ),
        }),
        fx.ui.field({
          label: fieldLabel(PR.tf('fx.settingsGlossary'), PR.tf('fx.settingsGlossaryNote')),
          children: h('textarea', {
            className: 'prfx-textarea',
            value: data.glossary || '',
            placeholder: PR.tf('fx.settingsGlossaryPh'),
            onChange: function (event) {
              setField('glossary', event.target.value);
            },
          }),
        }),
        h('div', { className: 'prfx-hint', style: { marginTop: '4px' } }, PR.tf('fx.settingsSaveHint')),
        settingsUi.error ? h('div', { className: 'prfx-err' }, settingsUi.error) : null,
        notice ? h('div', { className: 'prfx-ok' }, notice) : null,
      ),
    );
  }

  /* ------------------------------------------------------------------ */
  /* registration                                                        */
  /* ------------------------------------------------------------------ */

  PR.settingsFeature = {
    open: openSettings,
    close: closeSettings,
  };

  fx.registerFeature('settings', {
    id: 'settings',
    order: 40,
    toolbarRight: function (fctx) {
      if (fctx) fx._latest = fctx;
      return fx.guard('settings.toolbar', h(SettingsToolbarButton, { fctx: fctx, key: 'prfx-settings-button' }));
    },
    overlays: function (fctx) {
      if (fctx) fx._latest = fctx;
      return fx.guard('settings.overlays', h(SettingsModal, { fctx: fctx, key: 'prfx-settings-modal' }));
    },
  });
})();

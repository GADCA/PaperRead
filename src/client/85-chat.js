/**
 * PaperRead feature — 右侧 AI 对话面板 (VS Code Codex/Copilot style, ROUND4).
 *
 * Registers PR.features.chat (order 60):
 *   toolbarRight(fctx)  “对话” toggle button (open/close)
 *   rightPanel(fctx)    the chat column content when prefs.chatOpen is true, else null.
 *                       LayoutApp renders it inside the resizable right column added by
 *                       client-reader (prefs.rightWidth); rightPanelWidth = 380 is the
 *                       initial width suggestion (contract unchanged).
 *
 * ROUND4 visual structure (DOM mapping):
 *   .prfx-chat
 *     .prfx-chat-head (sticky 44px: .prfx-chat-head-title “论文对话”; .prfx-chat-head-actions
 *        = 新对话 icon (reload glyph) + 关闭 icon (×), 26px compact icon buttons)
 *     .prfx-chat-scroll (flex:1 scroll; empty state OR message list)
 *       .prfx-chat-empty (centered glyph + title + one subtitle + suggestion pills
 *          that fill the composer; one tiny memory-only line)
 *       .prfx-chat-timediv  “今天 HH:MM” (first message / gap > 5 min, before a user msg)
 *       .prfx-chat-msg-user → .prfx-chat-bubble (right-aligned soft bubble)
 *       .prfx-chat-msg-assistant → .prfx-chat-md (article-style markdown, no bubble)
 *          + .prfx-chat-status (“正在响应…” + square stop while streaming, or
 *            “已处理 N 秒” after completion, or compact error + retry)
 *     .prfx-chat-composer
 *       optional .prfx-chat-ctxrow chip “上下文：选中片段 · …” ×  (clears state.selection)
 *       .prfx-chat-inputwrap (rounded, focus ring)
 *         textarea.prfx-chat-textarea (auto-grow 56–160px)
 *         .prfx-chat-composerbar: .prfx-chat-modelbtn (name + chevron, opens
 *            .prfx-chat-modelmenu) and circular .prfx-chat-send (arrow / stop square)
 *
 * Behaviour kept from R2/R3: streaming /paperread/chat NDJSON, stop, clear, model from
 * chatConfig persisted via saveSettings({chatModel}), context from state.selection (chip remove
 * → clearSelection), markdown-lite + renderMath with display-math auto-fit (no scrollbars),
 * inline math baseline aligned, chat text em-sized under --pr-ui-font-size, conversation in
 * page memory only (no localStorage/sessionStorage/.paperread writes; chatModel is the only
 * persisted setting).
 */
(function () {
  'use strict';

  var fx = PR.fx;
  PR.hooks = PR.hooks || {};
  PR.features = PR.features || {};

  var MAX_HISTORY_MESSAGES = 12;
  var MAX_CONTENT_CHARS = 4000;
  var MAX_SECTION_TEXT = 6000;
  var MAX_OUTLINE = 1500;
  var MAX_MATH_ITEMS = 200;
  var EMIT_THROTTLE_MS = 70;

  /* ================================================================== */
  /* module state                                                        */
  /* ================================================================== */

  var chat = {
    config: null,
    configLoading: false,
    configError: '',
    model: '',
    /** ROUND3 G: the ONLY conversation storage — page memory, never persisted. */
    messages: [],
    currentKey: '',
    streaming: false,
    abort: null,
    error: '',
    notice: '',
    mathCache: {}, /* "display|tex" -> {html, ok} */
    mathRequested: {},
    mathPending: false,
    mathVersion: 0, /* bumped when new KaTeX HTML arrives (triggers display-math fit) */
    emitTimer: 0,
    seq: 0,
  };

  function emit() {
    if (chat.emitTimer) {
      window.clearTimeout(chat.emitTimer);
      chat.emitTimer = 0;
    }
    fx.emit('chat-ui', null);
  }

  function scheduleEmit() {
    if (chat.emitTimer) return;
    chat.emitTimer = window.setTimeout(function () {
      chat.emitTimer = 0;
      fx.emit('chat-ui', null);
    }, EMIT_THROTTLE_MS);
  }

  function docKeyOf(fctx) {
    var projectRoot = fx.projectRoot(fctx);
    var relPath = fx.relPath(fctx);
    if (!projectRoot || !relPath) return '';
    return projectRoot + '|' + relPath;
  }

  function newMessageId() {
    chat.seq += 1;
    return 'chat-' + Date.now().toString(36) + '-' + chat.seq;
  }

  function clampText(text, limit) {
    var value = String(text == null ? '' : text);
    if (!value) return '';
    if (!limit || value.length <= limit) return value;
    return value.slice(0, Math.max(0, limit - 1)) + '…';
  }

  /* ================================================================== */
  /* open / close                                                        */
  /* ================================================================== */

  function isOpen(fctx) {
    return !!fx.prefs(fctx).chatOpen;
  }

  function openChat(fctx) {
    ensureConfig(fctx, false);
    chat.currentKey = docKeyOf(fctx);
    fx.setPref(fctx, 'chatOpen', true);
  }

  /**
   * ROUND3 G: closing the panel drops the in-memory conversation and the chat context
   * (state.selection / its copy) — nothing was persisted, so there is nothing else to clear.
   */
  function closeChat(fctx) {
    abortStreaming();
    chat.messages = [];
    chat.error = '';
    chat.notice = '';
    chat.currentKey = '';
    clearChatSelection(fctx);
    fx.setPref(fctx, 'chatOpen', false);
    emit();
  }

  function clearChatSelection(fctx) {
    if (fctx && fx.has(fctx, 'clearSelection')) fx.act(fctx, 'clearSelection');
    if (PR.fx && typeof PR.fx.clearLastSelection === 'function') PR.fx.clearLastSelection();
  }

  function toggleChat(fctx) {
    if (isOpen(fctx)) closeChat(fctx);
    else openChat(fctx);
  }

  /* ================================================================== */
  /* models                                                              */
  /* ================================================================== */

  function ensureConfig(fctx, force) {
    if (chat.configLoading) return;
    if (chat.config && !force) return;
    chat.configLoading = true;
    chat.configError = '';
    emit();
    PR.api
      .call('chatConfig', {}, { timeout: 20000 })
      .then(
        function (data) {
          chat.configLoading = false;
          chat.config = data || { models: [], defaultModel: 'deepseek-v4-pro', hasApiKey: false };
          chat.configError = '';
          pickDefaultModel();
          emit();
        },
        function (error) {
          chat.configLoading = false;
          chat.configError = friendlyChatError(error);
          chat.config = chat.config || { models: [], defaultModel: '', hasApiKey: true };
          emit();
        },
      );
  }

  function pickDefaultModel() {
    var config = chat.config;
    if (!config) return;
    var models = Array.isArray(config.models) ? config.models : [];
    var ids = models.map(function (model) { return model && model.id; }).filter(Boolean);
    if (chat.model && ids.indexOf(chat.model) >= 0) return;
    if (config.defaultModel && (!ids.length || ids.indexOf(config.defaultModel) >= 0)) {
      chat.model = config.defaultModel;
      return;
    }
    if (ids.length) {
      chat.model = ids.indexOf('deepseek-v4-pro') >= 0 ? 'deepseek-v4-pro' : ids[0];
      return;
    }
    chat.model = config.defaultModel || chat.model || '';
  }

  function selectModel(fctx, modelId) {
    if (!modelId || chat.model === modelId) return;
    chat.model = modelId;
    emit();
    PR.api
      .call('saveSettings', { patch: { chatModel: modelId } })
      .then(function (settings) {
        if (settings) fx.act(fctx, 'setSettings', settings);
      })
      .catch(function (error) {
        fx.toastFor(fctx, PR.tf('fx.chatModelSaveFailed', { message: fx.errorText(error) }), 'error');
      });
  }

  function modelOptions() {
    var config = chat.config;
    var models = config && Array.isArray(config.models) ? config.models : [];
    var options = models
      .filter(function (model) { return model && model.id; })
      .map(function (model) {
        return { value: model.id, label: model.label || model.id };
      });
    if (!options.length) {
      var fallback = (config && config.defaultModel) || chat.model || 'deepseek-v4-pro';
      options.push({ value: fallback, label: fallback });
    }
    return options;
  }

  /* ================================================================== */
  /* context building                                                    */
  /* ================================================================== */

  function sectionLabel(section) {
    if (!section) return '';
    return fx.model.sectionLabel(section) || [section.number, section.title].filter(Boolean).join(' ');
  }

  function pathToSection(doc, sectionId) {
    var path = [];
    var found = false;
    function walk(sections, trail) {
      if (!Array.isArray(sections) || found) return;
      for (var i = 0; i < sections.length; i++) {
        var section = sections[i];
        if (!section) continue;
        var label = sectionLabel(section);
        var nextTrail = trail.concat([label]);
        if (section.id === sectionId) {
          path = nextTrail;
          found = true;
          return;
        }
        walk(section.children, nextTrail);
      }
    }
    walk(doc && doc.sections, []);
    return path;
  }

  function currentSectionInfo(fctx) {
    var state = fx.state(fctx);
    var doc = fx.doc(fctx);
    var sectionId = state.focusSectionId || state.activeSection || '';
    var section = doc && sectionId ? fx.model.findSection(doc, sectionId) : null;
    return {
      sectionId: sectionId,
      section: section,
      path: doc && sectionId ? pathToSection(doc, sectionId) : [],
      text: section ? sectionExcerpt(section, MAX_SECTION_TEXT) : '',
    };
  }

  /** Section excerpt: own blocks + descendant blocks until the char limit. */
  function sectionExcerpt(section, limit) {
    var parts = [];
    var size = 0;
    function addText(text) {
      var value = String(text || '').replace(/\s+/g, ' ').trim();
      if (!value || size >= limit) return;
      var room = limit - size;
      if (value.length > room) value = value.slice(0, Math.max(0, room - 1)) + '…';
      parts.push(value);
      size += value.length + 1;
    }
    function walkBlocks(blocks) {
      for (var i = 0; i < (blocks || []).length && size < limit; i++) {
        var block = blocks[i];
        if (!block) continue;
        addText(fx.model.blockPlainText(block));
        if (block.t === 'theorem' && Array.isArray(block.blocks)) walkBlocks(block.blocks);
      }
    }
    function walkSection(current) {
      if (!current || size >= limit) return;
      walkBlocks(current.blocks);
      var children = Array.isArray(current.children) ? current.children : [];
      for (var i = 0; i < children.length && size < limit; i++) walkSection(children[i]);
    }
    walkSection(section);
    return parts.join('\n');
  }

  function buildOutline(doc, limit) {
    var lines = [];
    var size = 0;
    function walk(sections, depth) {
      for (var i = 0; i < (sections || []).length && size < limit; i++) {
        var section = sections[i];
        if (!section) continue;
        var label = (section.number ? section.number + ' ' : '') + (section.title || '');
        var line = new Array(depth + 1).join('  ') + label;
        lines.push(line);
        size += line.length + 1;
        walk(section.children, depth + 1);
      }
    }
    walk(doc && doc.sections, 0);
    return lines.join('\n');
  }

  function docTitle(doc) {
    if (!doc) return '';
    var runs = doc.meta && doc.meta.title;
    if (runs && PR.util && typeof PR.util.plainText === 'function') {
      var title = PR.util.plainText(runs).replace(/\s+/g, ' ').trim();
      if (title) return title;
    }
    return doc.relPath || '';
  }

  /**
   * ROUND3 G: the chat context chip is the same selection as the persistent reader
   * highlight — state.selection (client-reader store, written by 80-selection.js).
   * PR.fx.lastSelection is only a transitional fallback for selections that could not be
   * represented in state.selection.
   */
  function activeSelectionFor(fctx) {
    var state = fx.state(fctx);
    var selected = state && state.selection ? state.selection : null;
    if (selected) {
      return {
        text: selected.text || selected.quote || '',
        raw: selected.quote || selected.text || '',
        sectionPath: Array.isArray(selected.sectionPath) ? selected.sectionPath : [],
        line: selected.line || 0,
        blockIds: selected.blockId ? [selected.blockId] : [],
        sentenceKeys: Array.isArray(selected.sentenceKeys) ? selected.sentenceKeys : [],
        fromState: true,
      };
    }
    var legacy = PR.fx && PR.fx.lastSelection ? PR.fx.lastSelection : null;
    if (!legacy) return null;
    var key = docKeyOf(fctx);
    if (legacy.docKey && key && legacy.docKey !== key) return null;
    return legacy;
  }

  function buildChatContext(fctx) {
    var doc = fx.doc(fctx);
    var sectionInfo = currentSectionInfo(fctx);
    var selection = activeSelectionFor(fctx);
    var context = {
      projectRoot: fx.projectRoot(fctx),
      relPath: fx.relPath(fctx),
      title: docTitle(doc),
      outline: buildOutline(doc, MAX_OUTLINE),
      sectionPath: sectionInfo.path,
      sectionText: sectionInfo.text,
    };
    if (selection) {
      context.selection = clampText(selection.text || selection.raw || '', 3000);
      context.selectionMeta = {
        sectionPath: Array.isArray(selection.sectionPath) ? selection.sectionPath : [],
        line: selection.line || 0,
        blockIds: Array.isArray(selection.blockIds) ? selection.blockIds.slice(0, 8) : [],
      };
    }
    return context;
  }

  function buildHistoryPayload(messages) {
    var done = (messages || []).filter(function (message) {
      return message && !message.streaming && message.content && (message.role === 'user' || message.role === 'assistant');
    });
    return done.slice(-MAX_HISTORY_MESSAGES).map(function (message) {
      return { role: message.role, content: clampText(message.content, MAX_CONTENT_CHARS) };
    });
  }

  /* ================================================================== */
  /* errors                                                              */
  /* ================================================================== */

  function friendlyChatError(error) {
    var message = fx.errorText(error);
    var code = String((error && error.code) || '');
    if (code === 'CHAT_NO_KEY' || /NO_API_KEY|DEEPSEEK_API_KEY|未检测到|未配置.*[Kk]ey/i.test(message)) {
      return PR.tf('fx.chatErrorNoKey');
    }
    if (code.indexOf('CHAT_HTTP') === 0 || /^HTTP\s+\d{3}/i.test(message) || /\b(429|500|502|503|504)\b/.test(message)) {
      return PR.tf('fx.chatErrorHttp', { message: message });
    }
    if (/abort/i.test(message)) return PR.tf('fx.chatStopped');
    if (!message) return PR.tf('fx.chatError', { message: PR.tf('fx.unknown') });
    return PR.tf('fx.chatError', { message: message });
  }

  /* ================================================================== */
  /* streaming request                                                   */
  /* ================================================================== */

  /**
   * POST /paperread/chat and feed NDJSON frames to onFrame.
   * Resolves after the stream ends; rejects on transport/HTTP errors.
   */
  function streamChatRequest(body, onFrame, signal) {
    var headers = { 'content-type': 'application/json' };
    try {
      var token = PR.api && typeof PR.api.token === 'function' ? PR.api.token() : '';
      if (token) headers['x-paperread-token'] = token;
    } catch (error) {
      /* token is optional for same-origin requests */
    }
    return fetch('/paperread/chat', {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(body),
      signal: signal,
    }).then(function (response) {
      if (!response || !response.ok) {
        var status = response ? response.status : 0;
        return response.text().then(
          function (text) {
            throw Object.assign(new Error('HTTP ' + status + (text ? ' ' + clampText(text, 240) : '')), { code: 'HTTP_' + status });
          },
          function () {
            throw Object.assign(new Error('HTTP ' + status), { code: 'HTTP_' + status });
          },
        );
      }
      var contentType = '';
      try {
        contentType = response.headers && typeof response.headers.get === 'function' ? String(response.headers.get('content-type') || '') : '';
      } catch (error) {
        contentType = '';
      }
      var reader = null;
      try {
        reader = response.body && typeof response.body.getReader === 'function' ? response.body.getReader() : null;
      } catch (error) {
        reader = null;
      }
      var decoder = typeof TextDecoder === 'function' ? new TextDecoder('utf-8') : null;
      function handleLine(line) {
        var text = String(line || '').trim();
        if (!text) return;
        var frame = null;
        try {
          frame = JSON.parse(text);
        } catch (error) {
          return; /* ignore malformed keep-alive lines */
        }
        if (frame && typeof frame === 'object') onFrame(frame);
      }
      function parseWholeText(text) {
        String(text || '')
          .split('\n')
          .forEach(handleLine);
      }
      if (contentType && contentType.indexOf('ndjson') < 0) {
        return response.text().then(function (text) {
          var payload = null;
          try {
            payload = JSON.parse(text);
          } catch (error) {
            payload = null;
          }
          if (payload && payload.ok === false && payload.error) {
            throw Object.assign(new Error(payload.error.message || 'chat failed'), { code: payload.error.code });
          }
          if (payload && typeof payload.content === 'string') onFrame({ type: 'content', text: payload.content });
          if (payload && payload.model) onFrame({ type: 'done', model: payload.model, usage: payload.usage || null });
          else if (!payload) parseWholeText(text);
        });
      }
      if (!reader || !decoder) {
        return response.text().then(parseWholeText);
      }
      var buffer = '';
      function pump() {
        return reader.read().then(function (next) {
          if (!next || next.done) {
            try {
              buffer += decoder.decode();
            } catch (error) {
              /* ignore */
            }
            if (buffer) parseWholeText(buffer);
            return undefined;
          }
          buffer += decoder.decode(next.value, { stream: true });
          var lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (var i = 0; i < lines.length; i++) handleLine(lines[i]);
          return pump();
        });
      }
      return pump();
    });
  }

  /* ================================================================== */
  /* math cache (renderMath RPC)                                         */
  /* ================================================================== */

  function mathKey(tex, display) {
    return (display ? 'd' : 'i') + '|' + String(tex == null ? '' : tex);
  }

  /** Extract math expressions from an assistant answer (code fences excluded). */
  function extractMathExpressions(content) {
    var text = String(content == null ? '' : content).replace(/```[\s\S]*?```/g, ' ');
    var out = [];
    var seen = {};
    function add(tex, display) {
      var value = String(tex || '').trim();
      if (!value) return;
      var key = mathKey(value, display);
      if (seen[key]) return;
      seen[key] = true;
      out.push({ tex: value, display: !!display, key: key });
    }
    var rest = text;
    var displayRe = /\$\$([\s\S]+?)\$\$/g;
    var match;
    while ((match = displayRe.exec(rest)) !== null) add(match[1], true);
    rest = rest.replace(displayRe, ' ');
    var bracketRe = /\\\[([\s\S]+?)\\\]/g;
    while ((match = bracketRe.exec(rest)) !== null) add(match[1], true);
    rest = rest.replace(bracketRe, ' ');
    var parenRe = /\\\(([\s\S]+?)\\\)/g;
    while ((match = parenRe.exec(rest)) !== null) add(match[1], false);
    rest = rest.replace(parenRe, ' ');
    var inlineRe = /\$([^$\n]+?)\$/g;
    while ((match = inlineRe.exec(rest)) !== null) add(match[1], false);
    return out;
  }

  /** Batch-render all not-yet-cached formulas of the given answers. */
  function ensureMathRendered(messages) {
    if (chat.mathPending) return;
    var todo = [];
    (messages || []).forEach(function (message) {
      if (!message || message.role !== 'assistant' || !message.content) return;
      extractMathExpressions(message.content).forEach(function (expression) {
        if (chat.mathCache[expression.key] || chat.mathRequested[expression.key]) return;
        chat.mathRequested[expression.key] = true;
        todo.push(expression);
      });
    });
    if (!todo.length) return;
    var batch = todo.slice(0, MAX_MATH_ITEMS);
    chat.mathPending = true;
    PR.api.call('renderMath', { items: batch.map(function (expression) { return { tex: expression.tex, display: expression.display }; }) }).then(
      function (result) {
        chat.mathPending = false;
        var items = (result && Array.isArray(result.items) && result.items) || [];
        for (var i = 0; i < batch.length; i++) {
          var rendered = items[i] || { html: '', ok: false };
          chat.mathCache[batch[i].key] = { html: rendered.html || '', ok: rendered.ok !== false };
        }
        chat.mathVersion += 1;
        emit();
        if (todo.length > batch.length) ensureMathRendered(messages);
      },
      function () {
        chat.mathPending = false;
        /* leave the fallback rendering; retry on a later answer */
        batch.forEach(function (expression) {
          delete chat.mathRequested[expression.key];
        });
      },
    );
  }

  /* ================================================================== */
  /* send / stop / clear                                                 */
  /* ================================================================== */

  /** Fresh assistant placeholder (timing fields drive the “已处理 N 秒” status line). */
  function createAssistantMessage() {
    var now = Date.now();
    return {
      id: newMessageId(),
      role: 'assistant',
      content: '',
      streaming: true,
      model: chat.model || (chat.config && chat.config.defaultModel) || '',
      at: now,
      startedAt: now,
      endedAt: 0,
      elapsedMs: 0,
    };
  }

  /** Run the streaming request for one assistant placeholder (also used by retry). */
  function startStream(fctx, assistantMessage) {
    var key = docKeyOf(fctx);
    if (key) chat.currentKey = key;
    chat.streaming = true;
    chat.error = '';
    chat.notice = '';
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    chat.abort = controller;
    emit();

    var priorMessages = buildHistoryPayload(
      chat.messages.filter(function (message) {
        return message !== assistantMessage;
      }),
    );
    var body = {
      stream: true,
      messages: priorMessages,
      context: buildChatContext(fctx),
    };
    if (chat.model) body.model = chat.model;

    var finished = false;
    function finalize(messagePatch) {
      if (finished) return;
      finished = true;
      /* the panel may have been closed / the document switched mid-stream: drop orphan updates */
      if (chat.messages.indexOf(assistantMessage) < 0) return;
      assistantMessage.streaming = false;
      assistantMessage.endedAt = Date.now();
      assistantMessage.elapsedMs = Math.max(0, assistantMessage.endedAt - (assistantMessage.startedAt || assistantMessage.at || assistantMessage.endedAt));
      chat.streaming = false;
      chat.abort = null;
      if (messagePatch) Object.assign(assistantMessage, messagePatch);
      ensureMathRendered([assistantMessage]);
      emit();
    }

    streamChatRequest(
      body,
      function (frame) {
        if (!frame || !frame.type) return;
        if (frame.type === 'delta' && frame.text != null) {
          assistantMessage.content += String(frame.text);
          scheduleEmit();
          return;
        }
        if (frame.type === 'content' && frame.text != null) {
          assistantMessage.content = String(frame.text);
          scheduleEmit();
          return;
        }
        if (frame.type === 'done') {
          finalize({ model: frame.model || assistantMessage.model, usage: frame.usage || null, mathReady: true });
          return;
        }
        if (frame.type === 'error') {
          finalize({ error: String(frame.message || PR.tf('fx.chatAssistantError')) });
          return;
        }
      },
      controller ? controller.signal : undefined,
    ).then(
      function () {
        finalize({ mathReady: true });
      },
      function (error) {
        var aborted = controller && controller.signal && controller.signal.aborted;
        if (aborted) {
          finalize({ stopped: true });
          chat.notice = PR.tf('fx.chatStopped');
          emit();
          return;
        }
        finalize({ error: friendlyChatError(error) });
      },
    );
  }

  function sendMessage(fctx, text) {
    var value = String(text == null ? '' : text).trim();
    if (!value || chat.streaming) return;
    var key = docKeyOf(fctx);
    if (!key) {
      chat.error = PR.tf('fx.chatNeedProject');
      emit();
      return;
    }
    ensureConfig(fctx, false);
    chat.messages.push({ id: newMessageId(), role: 'user', content: value, at: Date.now() });
    var assistantMessage = createAssistantMessage();
    chat.messages.push(assistantMessage);
    startStream(fctx, assistantMessage);
  }

  /** Compact retry for the newest failed answer — reuses the existing user bubble. */
  function retryLast(fctx) {
    if (chat.streaming) return;
    var messages = chat.messages;
    var last = messages.length ? messages[messages.length - 1] : null;
    if (!last || last.role !== 'assistant' || !last.error) return;
    messages.pop();
    var assistantMessage = createAssistantMessage();
    messages.push(assistantMessage);
    startStream(fctx, assistantMessage);
  }

  /** Abort the in-flight stream without touching messages (used by close/clear/switch). */
  function abortStreaming() {
    var controller = chat.abort;
    chat.abort = null;
    chat.streaming = false;
    if (!controller) return;
    try {
      controller.abort();
    } catch (error) {
      /* ignore */
    }
  }

  function stopStreaming() {
    if (!chat.abort) return;
    abortStreaming();
    chat.notice = PR.tf('fx.chatStopped');
    emit();
  }

  /** “新对话”: drop the in-memory conversation and its context (panel stays open). */
  function newChat(fctx) {
    abortStreaming();
    chat.messages = [];
    chat.error = '';
    chat.notice = '';
    clearChatSelection(fctx);
    emit();
  }

  function clearConversation(fctx) {
    newChat(fctx);
  }

  /* ================================================================== */
  /* markdown-lite + math rendering                                      */
  /* ================================================================== */

  /**
   * ROUND3 G: display formulas must be fully visible — no scrollbars. Measure each rendered
   * display formula and shrink its wrapper with CSS zoom when it is wider than the column.
   * Runs after every render with new KaTeX HTML, and on panel resize / UI-font changes.
   */
  function applyDisplayMathZoom(rootEl) {
    if (!rootEl || typeof rootEl.querySelectorAll !== 'function') return;
    var wrappers = rootEl.querySelectorAll('.prfx-chat-math-display');
    var available = (rootEl.clientWidth || 0) - 4;
    if (!available || available <= 0) return;
    for (var i = 0; i < wrappers.length; i++) {
      var wrapper = wrappers[i];
      if (!wrapper || !wrapper.style) continue;
      /* skip nested display wrappers (only the outer block wrapper gets the zoom) */
      try {
        if (wrapper.parentElement && wrapper.parentElement.classList && wrapper.parentElement.classList.contains('prfx-chat-math-display')) continue;
      } catch (error) {
        /* ignore */
      }
      wrapper.style.zoom = '';
      var formula = null;
      try {
        formula = wrapper.querySelector('.katex-display') || wrapper.firstElementChild;
      } catch (error) {
        formula = null;
      }
      if (!formula) continue;
      var width = 0;
      try {
        width = formula.scrollWidth || (formula.getBoundingClientRect && formula.getBoundingClientRect().width) || 0;
      } catch (error) {
        width = 0;
      }
      if (!width) continue;
      if (width > available) {
        /* shrink enough to fit fully (very long formulas become small but never clipped) */
        var zoom = Math.max(0.2, Math.min(1, available / width));
        wrapper.style.zoom = String(Math.round(zoom * 1000) / 1000);
      }
    }
  }

  function mathNode(expression, key) {
    var cached = chat.mathCache[expression.key];
    var className = 'prfx-chat-math prfx-chat-math-' + (expression.display ? 'display' : 'inline');
    if (cached && cached.html) {
      return h('span', { key: key, className: className, dangerouslySetInnerHTML: { __html: cached.html } });
    }
    var fallbackClass = 'prfx-chat-math-fallback' + (expression.display ? ' prfx-chat-math-display' : '');
    return h('span', { key: key, className: fallbackClass }, (expression.display ? '$$' : '$') + expression.tex + (expression.display ? '$$' : '$'));
  }

  /** Split one text line into text / bold / code / link / math parts. */
  function parseInlineParts(text) {
    var value = String(text == null ? '' : text);
    var parts = [];
    var re = /(\$[^$\n]+?\$)|(\\\([\s\S]+?\\\))|(\*\*[^*]+\*\*)|(`[^`\n]+`)|(\[[^\]]+\]\([^)]+\))/g;
    var lastIndex = 0;
    var match;
    while ((match = re.exec(value)) !== null) {
      if (match.index > lastIndex) parts.push({ type: 'text', text: value.slice(lastIndex, match.index) });
      if (match[1]) {
        parts.push({ type: 'math', tex: match[1].slice(1, -1), display: false, key: mathKey(match[1].slice(1, -1), false) });
      } else if (match[2]) {
        var tex = match[2].slice(2, -2);
        parts.push({ type: 'math', tex: tex, display: false, key: mathKey(tex, false) });
      } else if (match[3]) {
        parts.push({ type: 'strong', children: parseInlineParts(match[3].slice(2, -2)) });
      } else if (match[4]) {
        parts.push({ type: 'code', text: match[4].slice(1, -1) });
      } else if (match[5]) {
        var linkMatch = match[5].match(/^\[([^\]]+)\]\(([^)]+)\)$/);
        if (linkMatch) parts.push({ type: 'link', text: linkMatch[1], href: linkMatch[2] });
      }
      lastIndex = re.lastIndex;
    }
    if (lastIndex < value.length) parts.push({ type: 'text', text: value.slice(lastIndex) });
    return parts;
  }

  function renderInlineParts(parts) {
    return (parts || []).map(function (part, index) {
      if (!part) return null;
      if (part.type === 'text') return part.text;
      if (part.type === 'math') return mathNode(part, 'im' + index);
      if (part.type === 'strong') return h('strong', { key: 'is' + index }, renderInlineParts(part.children));
      if (part.type === 'code') return h('code', { key: 'ic' + index }, part.text);
      if (part.type === 'link') {
        return h('a', { key: 'ia' + index, href: part.href || '#', target: '_blank', rel: 'noreferrer noopener' }, part.text);
      }
      return null;
    });
  }

  /** Markdown-lite block parser: paragraphs/headings/lists/fences/display math/quotes. */
  function parseAnswerBlocks(content) {
    var lines = String(content == null ? '' : content).replace(/\r\n/g, '\n').split('\n');
    var blocks = [];
    var i = 0;
    while (i < lines.length) {
      var line = lines[i];
      var trimmed = line.trim();
      if (!trimmed) {
        i += 1;
        continue;
      }
      var fence = trimmed.match(/^```([\w-]*)\s*$/);
      if (fence) {
        var lang = fence[1] || '';
        var code = [];
        i += 1;
        while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
          code.push(lines[i]);
          i += 1;
        }
        i += 1;
        blocks.push({ type: 'pre', lang: lang, text: code.join('\n') });
        continue;
      }
      if (trimmed.indexOf('$$') === 0) {
        var rest = trimmed.slice(2);
        var closing = rest.indexOf('$$');
        if (closing >= 0) {
          blocks.push({ type: 'math', display: true, tex: rest.slice(0, closing).trim() });
          i += 1;
          continue;
        }
        var buffer = [rest];
        i += 1;
        while (i < lines.length && lines[i].indexOf('$$') < 0) {
          buffer.push(lines[i]);
          i += 1;
        }
        if (i < lines.length) {
          var lastLine = lines[i];
          buffer.push(lastLine.slice(0, lastLine.indexOf('$$')));
          i += 1;
        }
        blocks.push({ type: 'math', display: true, tex: buffer.join('\n').trim() });
        continue;
      }
      var heading = trimmed.match(/^(#{1,4})\s+(.*)$/);
      if (heading) {
        blocks.push({ type: 'heading', level: heading[1].length, parts: parseInlineParts(heading[2]) });
        i += 1;
        continue;
      }
      if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
        blocks.push({ type: 'hr' });
        i += 1;
        continue;
      }
      if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
        var ordered = /^\s*\d+[.)]\s+/.test(line);
        var items = [];
        while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) {
          var itemMatch = lines[i].match(/^\s*([-*+]|\d+[.)])\s+(.*)$/);
          items.push(parseInlineParts(itemMatch ? itemMatch[2] : ''));
          i += 1;
        }
        blocks.push({ type: 'list', ordered: ordered, items: items });
        continue;
      }
      if (trimmed.charAt(0) === '>') {
        var quoteLines = [];
        while (i < lines.length && lines[i].trim().charAt(0) === '>') {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i += 1;
        }
        blocks.push({ type: 'quote', parts: parseInlineParts(quoteLines.join(' ')) });
        continue;
      }
      var paragraph = [trimmed];
      i += 1;
      while (i < lines.length) {
        var next = lines[i];
        var nextTrimmed = next.trim();
        if (!nextTrimmed) break;
        if (
          /^\s*```/.test(next) ||
          /^#{1,4}\s+/.test(nextTrimmed) ||
          /^\s*([-*+]|\d+[.)])\s+/.test(next) ||
          nextTrimmed.charAt(0) === '>' ||
          nextTrimmed.indexOf('$$') === 0
        ) {
          break;
        }
        paragraph.push(nextTrimmed);
        i += 1;
      }
      blocks.push({ type: 'p', parts: parseInlineParts(paragraph.join(' ')) });
    }
    return blocks;
  }

  function renderAnswerBlocks(content) {
    var blocks = parseAnswerBlocks(content);
    return blocks.map(function (block, index) {
      var key = 'cb' + index;
      if (block.type === 'p') return h('p', { key: key }, renderInlineParts(block.parts));
      if (block.type === 'heading') {
        var tag = block.level <= 2 ? 'h3' : block.level === 3 ? 'h4' : 'h5';
        return h(tag, { key: key }, renderInlineParts(block.parts));
      }
      if (block.type === 'list') {
        return h(
          block.ordered ? 'ol' : 'ul',
          { key: key },
          (block.items || []).map(function (parts, itemIndex) {
            return h('li', { key: 'li' + itemIndex }, renderInlineParts(parts));
          }),
        );
      }
      if (block.type === 'pre') {
        return h('pre', { key: key }, h('code', null, block.text));
      }
      if (block.type === 'math') {
        /* single display wrapper so the auto-zoom measures exactly one element */
        return mathNode({ tex: block.tex, display: true, key: mathKey(block.tex, true) }, 'dm' + index);
      }
      if (block.type === 'quote') {
        return h('blockquote', { key: key }, renderInlineParts(block.parts));
      }
      return h('hr', { key: key });
    });
  }

  /* ================================================================== */
  /* UI components                                                       */
  /* ================================================================== */

  function ChatToggleButton(props) {
    var fctx = props.fctx;
    fx.useSignal('chat-ui');
    var prefs = fx.usePrefs(fctx);
    var open = !!prefs.chatOpen;
    return fx.ui.button(
      {
        size: 'sm',
        title: open ? PR.tf('fx.chatClose') : PR.tf('fx.chatOpen'),
        onClick: function () {
          if (open) closeChat(fctx);
          else {
            openChat(fctx);
            var key = docKeyOf(fctx);
            if (key) chat.currentKey = key;
            emit();
          }
        },
      },
      PR.tf('fx.chat'),
    );
  }

  /** “DeepSeek V4 Pro”-style label from a model id when the host supplies only ids. */
  function modelDisplayName(id) {
    var text = String(id || '');
    if (!text) return PR.tf('fx.chatModel');
    return text
      .split('-')
      .filter(Boolean)
      .map(function (part) {
        if (/^deepseek$/i.test(part)) return 'DeepSeek';
        if (/^v\d+$/i.test(part)) return part.toUpperCase();
        return part.charAt(0).toUpperCase() + part.slice(1);
      })
      .join(' ');
  }

  /** “今天 HH:MM” time-divider label (local clock). */
  function clockLabel(timestamp) {
    try {
      var date = new Date(timestamp || Date.now());
      var hh = String(date.getHours());
      var mm = String(date.getMinutes());
      if (hh.length < 2) hh = '0' + hh;
      if (mm.length < 2) mm = '0' + mm;
      return PR.tf('fx.chatTodayAt', { time: hh + ':' + mm });
    } catch (error) {
      return PR.tf('fx.chatTodayAt', { time: '' });
    }
  }

  function ChatPanel(props) {
    var fctx = props.fctx;
    fx.useSignal('chat-ui');
    fx.useSignal('selection-context');
    var prefs = fx.usePrefs(fctx); /* subscribes to preference changes (chatOpen / uiFontSize) */
    var inputPair = React.useState('');
    var input = inputPair[0];
    var setInput = inputPair[1];
    var menuPair = React.useState(false);
    var modelMenuOpen = menuPair[0];
    var setModelMenuOpen = menuPair[1];
    var msgsRef = React.useRef(null);
    var textareaRef = React.useRef(null);
    var modelMenuRef = React.useRef(null);
    var zoomRafRef = React.useRef(0);
    var atBottomRef = React.useRef(true);
    var ctxRef = fx.useLatest(fctx);
    var docKey = docKeyOf(fctx);
    var doc = fx.doc(fctx);
    var messages = chat.messages;
    var config = chat.config;
    var selection = activeSelectionFor(fctx);
    var models = modelOptions();

    /* load chatConfig when the panel is first shown */
    React.useEffect(
      function () {
        ensureConfig(ctxRef.current, false);
        return undefined;
      },
      [],
    );

    /* ROUND3 G: switching documents clears the in-memory conversation (nothing is persisted). */
    React.useEffect(
      function () {
        if (!docKey) {
          chat.currentKey = '';
          if (chat.messages.length) {
            abortStreaming();
            chat.messages = [];
            emit();
          }
          return;
        }
        if (chat.currentKey !== docKey) {
          var hadConversation = chat.messages.length > 0;
          abortStreaming();
          chat.messages = [];
          chat.error = '';
          chat.notice = hadConversation ? PR.tf('fx.chatClearedOnSwitch') : '';
          chat.currentKey = docKey;
          if (PR.fx && typeof PR.fx.clearLastSelection === 'function') PR.fx.clearLastSelection();
          setInput('');
          setModelMenuOpen(false);
          emit();
        }
        ensureMathRendered(chat.messages);
      },
      [docKey],
    );

    /* auto scroll on new content while the user is at the bottom */
    var last = messages.length ? messages[messages.length - 1] : null;
    var signature =
      messages.length + ':' + (last ? (last.content || '').length : 0) + ':' + (last && last.streaming ? '1' : '0') + ':' + chat.mathVersion;
    React.useEffect(
      function () {
        var el = msgsRef.current;
        if (!el) return;
        if (atBottomRef.current) {
          try {
            el.scrollTop = el.scrollHeight;
          } catch (error) {
            /* ignore */
          }
        }
      },
      [signature],
    );

    /* auto-grow the composer textarea (56–160px) */
    React.useEffect(
      function () {
        var el = textareaRef.current;
        if (!el) return;
        try {
          el.style.height = 'auto';
          var next = Math.max(56, Math.min(160, el.scrollHeight));
          el.style.height = next + 'px';
        } catch (error) {
          /* ignore measurement errors */
        }
      },
      [input],
    );

    /* close the model dropdown on outside click / Escape */
    React.useEffect(
      function () {
        if (!modelMenuOpen) return undefined;
        function onMouseDown(event) {
          var menu = modelMenuRef.current;
          if (menu && event && event.target && menu.contains(event.target)) return;
          setModelMenuOpen(false);
        }
        function onKeyDown(event) {
          if (event && event.key === 'Escape') setModelMenuOpen(false);
        }
        document.addEventListener('mousedown', onMouseDown, true);
        document.addEventListener('keydown', onKeyDown, true);
        return function () {
          document.removeEventListener('mousedown', onMouseDown, true);
          document.removeEventListener('keydown', onKeyDown, true);
        };
      },
      [modelMenuOpen],
    );

    /* ROUND3 G: display formulas must fit the column without scrollbars — measure and zoom. */
    React.useEffect(
      function () {
        var el = msgsRef.current;
        if (!el) return undefined;
        var schedule = function () {
          if (zoomRafRef.current) return;
          if (typeof requestAnimationFrame === 'function') {
            zoomRafRef.current = requestAnimationFrame(function () {
              zoomRafRef.current = 0;
              applyDisplayMathZoom(msgsRef.current);
            });
          } else {
            zoomRafRef.current = window.setTimeout(function () {
              zoomRafRef.current = 0;
              applyDisplayMathZoom(msgsRef.current);
            }, 60);
          }
        };
        schedule();
        window.addEventListener('resize', schedule);
        var observer = null;
        try {
          if (typeof ResizeObserver === 'function') {
            observer = new ResizeObserver(schedule);
            observer.observe(el);
          }
        } catch (error) {
          observer = null;
        }
        return function () {
          window.removeEventListener('resize', schedule);
          if (observer) observer.disconnect();
          if (zoomRafRef.current) {
            if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(zoomRafRef.current);
            else window.clearTimeout(zoomRafRef.current);
            zoomRafRef.current = 0;
          }
        };
      },
      [signature, prefs.uiFontSize],
    );

    var focusComposer = function () {
      window.setTimeout(function () {
        if (textareaRef.current && typeof textareaRef.current.focus === 'function') textareaRef.current.focus();
      }, 0);
    };

    var useSuggestion = function (text) {
      setInput(text);
      focusComposer();
    };

    var send = function () {
      var value = input;
      if (!value.trim() || chat.streaming) return;
      setInput('');
      sendMessage(ctxRef.current || fctx, value);
    };

    var onInputKeyDown = function (event) {
      if (!event) return;
      if (event.key !== 'Enter') return;
      if (event.shiftKey) return;
      if (event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      send();
    };

    var onMessagesScroll = function (event) {
      var el = event && event.target;
      if (!el) return;
      var distance = el.scrollHeight - el.scrollTop - el.clientHeight;
      atBottomRef.current = distance < 70;
    };

    var removeSelection = function () {
      clearChatSelection(ctxRef.current || fctx);
      emit();
    };

    var onNewChat = function () {
      setInput('');
      setModelMenuOpen(false);
      newChat(ctxRef.current || fctx);
    };

    var onModelPick = function (modelId) {
      setModelMenuOpen(false);
      selectModel(ctxRef.current || fctx, modelId);
    };

    var streaming = chat.streaming;
    var canSend = !!doc && !streaming && !!String(input || '').trim();
    var keyMissing = config && config.hasApiKey === false;
    var currentModel = chat.model || (models[0] && models[0].value) || '';

    /* ----- header: title + 新对话 + 关闭 (sticky 44px) ----- */
    var head = h(
      'div',
      { className: 'prfx-chat-head' },
      h('div', { className: 'prfx-chat-head-title' }, PR.tf('fx.chatTitle')),
      h(
        'div',
        { className: 'prfx-chat-head-actions' },
        h(
          'button',
          {
            type: 'button',
            className: 'prfx-chat-iconbtn',
            title: PR.tf('fx.chatNew'),
            'aria-label': PR.tf('fx.chatNew'),
            onClick: onNewChat,
          },
          fx.ui.icon('reload', '⟳'),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'prfx-chat-iconbtn',
            title: PR.tf('fx.chatClose'),
            'aria-label': PR.tf('fx.chatClose'),
            onClick: function () {
              closeChat(ctxRef.current || fctx);
            },
          },
          fx.ui.icon('close', '×'),
        ),
      ),
    );

    /* ----- empty state: compact centered glyph + title + subtitle + suggestion pills ----- */
    var emptyNode = !messages.length
      ? h(
          'div',
          { className: 'prfx-chat-empty' },
          h('div', { className: 'prfx-chat-empty-glyph' }, fx.ui.icon('bookOpen', '✦')),
          h('div', { className: 'prfx-chat-empty-title' }, PR.tf('fx.chatTitle')),
          h('div', { className: 'prfx-chat-empty-sub' }, PR.tf('fx.chatEmptySubtitle')),
          h(
            'div',
            { className: 'prfx-chat-suggestions' },
            [PR.tf('fx.chatSuggestion1'), PR.tf('fx.chatSuggestion2'), PR.tf('fx.chatSuggestion3')].map(function (text, index) {
              return h(
                'button',
                {
                  key: 'suggestion-' + index,
                  type: 'button',
                  className: 'prfx-chat-suggestion',
                  onClick: function () {
                    useSuggestion(text);
                  },
                },
                text,
              );
            }),
          ),
          h('div', { className: 'prfx-chat-memory' }, PR.tf('fx.chatNoPersist')),
        )
      : null;

    /* ----- message list: bubbled user turns, article-style assistant turns ----- */
    var messageNodes = [];
    messages.forEach(function (message, index) {
      if (message.role === 'user') {
        var previous = index > 0 ? messages[index - 1] : null;
        var gap = message.at && previous && previous.at ? message.at - previous.at : Infinity;
        if (!previous || !isFinite(gap) || gap > 5 * 60 * 1000) {
          messageNodes.push(h('div', { key: 'time-' + (message.id || index), className: 'prfx-chat-timediv' }, clockLabel(message.at)));
        }
        messageNodes.push(
          h(
            'div',
            { key: message.id || 'user-' + index, className: 'prfx-chat-msg prfx-chat-msg-user' },
            h('div', { className: 'prfx-chat-bubble' }, message.content),
          ),
        );
        return;
      }
      var status = null;
      if (message.streaming) {
        status = h(
          'div',
          { className: 'prfx-chat-status prfx-chat-status-live' },
          h('span', { className: 'prfx-chat-status-text' }, PR.tf('fx.chatResponding')),
          h(
            'button',
            {
              type: 'button',
              className: 'prfx-chat-stopsq',
              title: PR.tf('fx.chatStop'),
              'aria-label': PR.tf('fx.chatStop'),
              onClick: function () {
                stopStreaming();
              },
            },
            h('span', { className: 'prfx-chat-stopsq-glyph', 'aria-hidden': 'true' }),
          ),
        );
      } else if (message.error) {
        status = h(
          'div',
          { className: 'prfx-chat-status prfx-chat-status-error' },
          h('span', { className: 'prfx-chat-status-text' }, message.error),
          index === messages.length - 1
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'prfx-chat-retrybtn',
                  onClick: function () {
                    retryLast(ctxRef.current || fctx);
                  },
                },
                PR.tf('fx.chatRetry'),
              )
            : null,
        );
      } else if (message.stopped) {
        status = h('div', { className: 'prfx-chat-status' }, PR.tf('fx.chatStopped'));
      } else {
        var seconds = Math.max(1, Math.round((message.elapsedMs || 0) / 1000));
        status = h('div', { className: 'prfx-chat-status' }, PR.tf('fx.chatProcessed', { n: seconds }));
      }
      var content = message.streaming
        ? h('span', { className: 'prfx-chat-streamtext' }, message.content || '')
        : message.content
          ? h('div', { className: 'prfx-chat-md' }, renderAnswerBlocks(message.content))
          : h('div', { className: 'prfx-chat-md prfx-chat-mutedtext' }, PR.tf('fx.chatWaiting'));
      messageNodes.push(
        h('div', { key: message.id || 'assistant-' + index, className: 'prfx-chat-msg prfx-chat-msg-assistant' }, content, status),
      );
    });

    var scrollNode = h(
      'div',
      { className: 'prfx-chat-scroll', ref: msgsRef, onScroll: onMessagesScroll },
      emptyNode,
      messageNodes,
    );

    /* ----- composer: context chip, rounded input, model menu, send/stop ----- */
    var contextChip = selection
      ? h(
          'div',
          { className: 'prfx-chat-ctxrow' },
          h(
            'span',
            { className: 'prfx-chat-ctxchip', title: selection.text || selection.raw || '' },
            h(
              'span',
              { className: 'prfx-chat-ctxchip-text' },
              PR.tf('fx.chatContextChip', { text: clampText(selection.raw || selection.text || '', 42) }),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'prfx-chat-ctxremove',
                title: PR.tf('fx.chatContextRemove'),
                'aria-label': PR.tf('fx.chatContextRemove'),
                onClick: removeSelection,
              },
              '×',
            ),
          ),
        )
      : null;

    var errorLine =
      chat.error || chat.configError || keyMissing
        ? h(
            'div',
            { className: 'prfx-chat-errorline', role: 'alert' },
            keyMissing ? PR.tf('fx.chatKeyMissingBanner') : chat.error || chat.configError,
          )
        : null;
    var noticeLine = chat.notice ? h('div', { className: 'prfx-chat-noticeline' }, chat.notice) : null;

    var modelButton = h(
      'button',
      {
        type: 'button',
        className: 'prfx-chat-modelbtn',
        title: PR.tf('fx.chatSelectModel'),
        'aria-label': PR.tf('fx.chatSelectModel'),
        'aria-expanded': modelMenuOpen ? 'true' : 'false',
        onClick: function () {
          setModelMenuOpen(!modelMenuOpen);
        },
      },
      h(
        'span',
        { className: 'prfx-chat-modelname' },
        chat.configLoading && !config ? PR.tf('fx.chatModelLoading') : modelDisplayName(currentModel),
      ),
      h('span', { className: 'prfx-chat-modeltoggle', 'aria-hidden': 'true' }, '⌄'),
    );

    var modelMenu = modelMenuOpen
      ? h(
          'div',
          { className: 'prfx-chat-modelmenu', ref: modelMenuRef, role: 'menu' },
          models.map(function (option) {
            return h(
              'button',
              {
                key: 'model-' + option.value,
                type: 'button',
                className: 'prfx-chat-modelopt' + (option.value === currentModel ? ' prfx-chat-modelopt-active' : ''),
                role: 'menuitem',
                onClick: function () {
                  onModelPick(option.value);
                },
              },
              modelDisplayName(option.value),
            );
          }),
        )
      : null;

    var sendButton = h(
      'button',
      {
        type: 'button',
        className: 'prfx-chat-send' + (streaming ? ' prfx-chat-send-stop' : ''),
        disabled: !streaming && !canSend,
        title: streaming ? PR.tf('fx.chatStop') : PR.tf('fx.chatSend'),
        'aria-label': streaming ? PR.tf('fx.chatStop') : PR.tf('fx.chatSend'),
        onClick: streaming ? stopStreaming : send,
      },
      h('span', { className: streaming ? 'prfx-chat-stopglyph' : 'prfx-chat-sendglyph', 'aria-hidden': 'true' }, streaming ? '■' : '↑'),
    );

    var composer = h(
      'div',
      { className: 'prfx-chat-composer' },
      errorLine,
      noticeLine,
      contextChip,
      h(
        'div',
        { className: 'prfx-chat-inputwrap' },
        h('textarea', {
          ref: textareaRef,
          className: 'prfx-chat-textarea',
          value: input,
          placeholder: PR.tf('fx.chatInputPh'),
          rows: 1,
          disabled: !doc,
          onChange: function (event) {
            setInput(event.target.value);
          },
          onKeyDown: onInputKeyDown,
        }),
        h(
          'div',
          { className: 'prfx-chat-composerbar' },
          h('div', { className: 'prfx-chat-modelwrap' }, modelButton, modelMenu),
          h('div', { className: 'prfx-chat-sendwrap' }, sendButton),
        ),
      ),
    );

    return h('div', { className: 'prfx-chat' }, head, scrollNode, composer);
  }

  /* ================================================================== */
  /* public API + registration                                           */
  /* ================================================================== */

  PR.chat = {
    toggle: function (fctx) {
      toggleChat(fctx || fx._latest);
    },
    open: function (fctx) {
      openChat(fctx || fx._latest);
    },
    close: function (fctx) {
      closeChat(fctx || fx._latest);
    },
    clear: function (fctx) {
      clearConversation(fctx || fx._latest);
    },
    send: function (fctx, text) {
      sendMessage(fctx || fx._latest, text);
    },
    retry: function (fctx) {
      retryLast(fctx || fx._latest);
    },
    stop: stopStreaming,
    state: function () {
      return chat;
    },
    buildContext: buildChatContext,
    extractMath: extractMathExpressions,
    parseAnswerBlocks: parseAnswerBlocks,
    applyDisplayMathZoom: applyDisplayMathZoom,
  };

  fx.registerFeature('chat', {
    id: 'chat',
    order: 60,
    /** initial right-column width suggestion (client-reader falls back to prefs.rightWidth) */
    rightPanelWidth: 380,
    toolbarRight: function (fctx) {
      if (fctx) fx._latest = fctx;
      return fx.guard('chat.toggle', h(ChatToggleButton, { fctx: fctx, key: 'prfx-chat-toggle' }));
    },
    rightPanel: function (fctx) {
      if (!fctx) return null;
      fx._latest = fctx;
      if (!fx.prefs(fctx).chatOpen) return null;
      return fx.guard('chat.panel', h(ChatPanel, { fctx: fctx, key: 'prfx-chat-panel' }));
    },
  });
})();

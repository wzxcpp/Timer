/* ============================================================
   专注计时 · 逻辑
   - 计时以时间戳为准（不依赖 setInterval 累加），切后台、锁屏都准确
   - 刷新页面后：计时中会继续计时；刚结束待填备忘会恢复弹层和草稿
   - 数据只保存在本机 localStorage，不联网
   ============================================================ */

(() => {
  'use strict';

  const KEY_RECORDS = 'focus-timer:records:v1';
  const KEY_RUNNING = 'focus-timer:running:v1';
  const KEY_PENDING = 'focus-timer:pending:v1';
  const MAX_MEMO = 300;

  const $ = (id) => document.getElementById(id);

  const el = {
    startBtn: $('startBtn'),
    startBtnLabel: $('startBtnLabel'),
    abandonBtn: $('abandonBtn'),
    timerDisplay: $('timerDisplay'),
    statusText: $('statusText'),
    timeSub: $('timeSub'),
    statCount: $('statCount'),
    statDuration: $('statDuration'),
    recordsCount: $('recordsCount'),
    recordsEmpty: $('recordsEmpty'),
    recordsList: $('recordsList'),
    dayTemplate: $('dayTemplate'),
    recordTemplate: $('recordTemplate'),
    installBtn: $('installBtn'),
    dialog: $('memoDialog'),
    sheetTitle: $('sheetTitle'),
    sheetDuration: $('sheetDuration'),
    sheetRange: $('sheetRange'),
    memoInput: $('memoInput'),
    sheetSaveBtn: $('sheetSaveBtn'),
    sheetCancelBtn: $('sheetCancelBtn'),
    toast: $('toast'),
  };

  /* ---------------- 状态 ---------------- */

  let records = loadRecords();
  let running = loadRunning();
  let pending = loadPending();
  let sheetMode = null; // 'create' | 'edit'
  let editingId = null;
  let ticker = null;
  let installPrompt = null;
  let toastTimer = null;

  // 同一时间只可能处于“计时中”或“待填备忘”之一
  if (pending) {
    running = null;
    safeRemove(KEY_RUNNING);
  }

  /* ---------------- 存储 ---------------- */

  function safeGet(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function writeJson(key, value) {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  }

  function safeRemove(key) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* 忽略：存储不可用时本来也没有可清理的数据 */
    }
  }

  function loadRecords() {
    try {
      const raw = JSON.parse(safeGet(KEY_RECORDS) || '[]');
      if (!Array.isArray(raw)) return [];
      return raw
        .filter(
          (r) =>
            r &&
            Number.isFinite(r.startAt) &&
            Number.isFinite(r.endAt) &&
            typeof r.memo === 'string'
        )
        .map((r) => {
          const startAt = r.startAt;
          const endAt = Math.max(r.endAt, startAt);
          return {
            id: typeof r.id === 'string' && r.id ? r.id : newId(),
            startAt,
            endAt,
            durationMs: endAt - startAt,
            memo: r.memo.slice(0, MAX_MEMO),
            createdAt: Number.isFinite(r.createdAt) ? r.createdAt : endAt,
          };
        })
        .sort((a, b) => b.startAt - a.startAt);
    } catch {
      return [];
    }
  }

  function loadRunning() {
    try {
      const r = JSON.parse(safeGet(KEY_RUNNING) || 'null');
      if (r && Number.isFinite(r.startAt)) return { startAt: r.startAt };
    } catch {
      /* 忽略损坏的数据 */
    }
    return null;
  }

  function loadPending() {
    try {
      const p = JSON.parse(safeGet(KEY_PENDING) || 'null');
      if (p && Number.isFinite(p.startAt) && Number.isFinite(p.endAt)) {
        const startAt = p.startAt;
        const endAt = Math.max(p.endAt, startAt);
        return {
          startAt,
          endAt,
          memoDraft:
            typeof p.memoDraft === 'string' ? p.memoDraft.slice(0, MAX_MEMO) : '',
        };
      }
    } catch {
      /* 忽略损坏的数据 */
    }
    return null;
  }

  /* ---------------- 工具函数 ---------------- */

  function newId() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === 'function') {
        return window.crypto.randomUUID();
      }
    } catch {
      /* 非安全上下文等情况下回退 */
    }
    return 'r-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  const pad2 = (n) => String(n).padStart(2, '0');

  function formatClock(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
  }

  function formatDuration(ms) {
    const total = Math.max(0, Math.round(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const parts = [];
    if (h > 0) parts.push(`${h} 小时`);
    if (m > 0) parts.push(`${m} 分`);
    if (s > 0) parts.push(`${s} 秒`);
    return parts.length ? parts.join(' ') : '0 秒';
  }

  function formatTime(ts, withSeconds = false) {
    const d = new Date(ts);
    const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    return withSeconds ? `${hm}:${pad2(d.getSeconds())}` : hm;
  }

  function formatDate(ts) {
    const d = new Date(ts);
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  }

  function dayKey(ts) {
    const d = new Date(ts);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function startOfDay(ts) {
    const d = new Date(ts);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  function dayLabel(ts) {
    const d = new Date(ts);
    const now = new Date();
    const day = startOfDay(ts);
    const today = startOfDay(now.getTime());
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    if (day === today) return '今天';
    if (day === yesterday.getTime()) return '昨天';
    if (d.getFullYear() === now.getFullYear()) {
      return `${d.getMonth() + 1}月${d.getDate()}日`;
    }
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
  }

  function formatRange(startAt, endAt) {
    if (dayKey(startAt) === dayKey(endAt)) {
      return `${formatTime(startAt, true)} – ${formatTime(endAt, true)}`;
    }
    return `${formatDate(startAt)} ${formatTime(startAt, true)} – ${formatDate(endAt)} ${formatTime(endAt, true)}`;
  }

  function formatSheetRange(startAt, endAt) {
    if (dayKey(startAt) === dayKey(endAt)) {
      return `${dayLabel(startAt)} ${formatTime(startAt, true)} – ${formatTime(endAt, true)}`;
    }
    return `${dayLabel(startAt)} ${formatTime(startAt, true)} – ${dayLabel(endAt)} ${formatTime(endAt, true)}`;
  }

  function elapsedMs() {
    return running ? Math.max(0, Date.now() - running.startAt) : 0;
  }

  /* ---------------- 计时 ---------------- */

  function startTicker() {
    if (ticker) clearInterval(ticker);
    ticker = setInterval(updateRunningDisplay, 250);
    updateRunningDisplay();
  }

  function stopTicker() {
    if (ticker) {
      clearInterval(ticker);
      ticker = null;
    }
  }

  function updateRunningDisplay() {
    if (!running) return;
    const clock = formatClock(elapsedMs());
    el.timerDisplay.textContent = clock;
    document.title = `${clock} · 专注中`;
  }

  /* ---------------- 渲染 ---------------- */

  function renderTimer() {
    const isRunning = !!running;
    document.body.classList.toggle('is-running', isRunning);

    el.abandonBtn.hidden = !isRunning;
    el.startBtnLabel.textContent = isRunning ? '结束并记录' : '开始专注';

    if (isRunning) {
      el.statusText.textContent = '专注中';
      el.timeSub.textContent = `开始于 ${formatTime(running.startAt)}`;
      updateRunningDisplay();
    } else if (pending) {
      el.statusText.textContent = '已结束';
      el.timeSub.textContent = `结束于 ${formatTime(pending.endAt)}`;
      el.timerDisplay.textContent = formatClock(pending.endAt - pending.startAt);
      document.title = '专注计时';
      stopTicker();
    } else {
      el.statusText.textContent = '准备开始';
      el.timeSub.textContent = '点一下，开始一段专注';
      el.timerDisplay.textContent = '00:00:00';
      document.title = '专注计时';
      stopTicker();
    }
  }

  function renderStats() {
    const todayKey = dayKey(Date.now());
    const todays = records.filter((r) => dayKey(r.startAt) === todayKey);
    const total = todays.reduce((sum, r) => sum + r.durationMs, 0);

    el.statCount.textContent = String(todays.length);
    el.statDuration.textContent = formatDuration(total);
    el.recordsCount.textContent = records.length ? `共 ${records.length} 条` : '';
  }

  function buildRecord(record) {
    const node = el.recordTemplate.content.firstElementChild.cloneNode(true);
    node.dataset.id = record.id;
    node.classList.toggle('no-memo', !record.memo);
    node.querySelector('.record-memo').textContent = record.memo || '未填写备忘';
    node.querySelector('.record-duration').textContent = formatDuration(record.durationMs);
    node.querySelector('.record-range').textContent = formatRange(record.startAt, record.endAt);
    return node;
  }

  function renderRecords() {
    el.recordsList.replaceChildren();

    if (!records.length) {
      el.recordsEmpty.hidden = false;
      el.recordsList.hidden = true;
      return;
    }

    el.recordsEmpty.hidden = true;
    el.recordsList.hidden = false;

    // 记录已按开始时间倒序，同一天的会连续出现
    const groups = new Map();
    for (const r of records) {
      const key = dayKey(r.startAt);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(r);
    }

    for (const list of groups.values()) {
      const group = el.dayTemplate.content.firstElementChild.cloneNode(true);
      group.querySelector('.day-label').textContent = dayLabel(list[0].startAt);
      const total = list.reduce((sum, r) => sum + r.durationMs, 0);
      group.querySelector('.day-total').textContent = `${list.length} 次 · ${formatDuration(total)}`;

      const ul = group.querySelector('.record-list');
      for (const r of list) ul.append(buildRecord(r));
      el.recordsList.append(group);
    }
  }

  function renderAll() {
    renderTimer();
    renderStats();
    renderRecords();
  }

  /* ---------------- 操作：开始 / 结束 / 放弃 ---------------- */

  function startFocus() {
    if (running || pending) return;

    running = { startAt: Date.now() };
    if (!writeJson(KEY_RUNNING, JSON.stringify(running))) {
      showToast('计时状态保存失败，请检查浏览器设置');
    }
    startTicker();
    renderTimer();
    vibrate(8);
  }

  function stopFocus() {
    if (!running || pending) return;

    const endAt = Math.max(Date.now(), running.startAt);
    pending = { startAt: running.startAt, endAt, memoDraft: '' };
    running = null;

    safeRemove(KEY_RUNNING);
    writeJson(KEY_PENDING, JSON.stringify(pending));

    stopTicker();
    renderTimer();
    openSheet('create');
    vibrate(12);
  }

  function abandonFocus() {
    if (!running) return;
    if (!window.confirm(`放弃本次计时？已进行 ${formatDuration(elapsedMs())}，不会保存为记录。`)) {
      return;
    }

    running = null;
    safeRemove(KEY_RUNNING);
    stopTicker();
    renderTimer();
    vibrate(8);
  }

  /* ---------------- 备忘弹层 ---------------- */

  function closeDialog() {
    if (el.dialog && el.dialog.open) el.dialog.close();
  }

  function openSheet(mode, record) {
    sheetMode = mode;

    if (mode === 'create' && pending) {
      editingId = null;
      el.sheetTitle.textContent = '记录这一段专注';
      el.sheetDuration.textContent = formatDuration(pending.endAt - pending.startAt);
      el.sheetRange.textContent = formatSheetRange(pending.startAt, pending.endAt);
      el.memoInput.value = pending.memoDraft || '';
      el.memoInput.placeholder = '例如：整理周报、复习第三章、写代码……';
      el.sheetCancelBtn.textContent = '继续计时';
      el.sheetSaveBtn.textContent = '保存记录';
    } else if (mode === 'edit' && record) {
      editingId = record.id;
      el.sheetTitle.textContent = '编辑备忘';
      el.sheetDuration.textContent = formatDuration(record.durationMs);
      el.sheetRange.textContent = formatSheetRange(record.startAt, record.endAt);
      el.memoInput.value = record.memo;
      el.memoInput.placeholder = '给这段专注写一句备忘…';
      el.sheetCancelBtn.textContent = '取消';
      el.sheetSaveBtn.textContent = '保存修改';
    } else {
      sheetMode = null;
      return;
    }

    // 极旧的浏览器不支持 <dialog>：退化为系统输入框
    if (!el.dialog || typeof el.dialog.showModal !== 'function') {
      const draft = mode === 'create' ? pending.memoDraft || '' : record.memo;
      const title = mode === 'create' ? '这段时间做了什么？（可留空）' : '编辑备忘';
      const input = window.prompt(title, draft);
      if (input === null) {
        cancelSheet();
      } else {
        el.memoInput.value = input;
        saveSheet();
      }
      return;
    }

    el.dialog.showModal();
    requestAnimationFrame(() => {
      el.memoInput.focus();
      try {
        const len = el.memoInput.value.length;
        el.memoInput.setSelectionRange(len, len);
      } catch {
        /* 某些浏览器不允许在未聚焦时设置光标，忽略 */
      }
    });
  }

  function cancelSheet() {
    const mode = sheetMode;
    sheetMode = null;
    editingId = null;
    closeDialog();

    if (mode === 'create' && pending) {
      // 继续计时：把刚才停下的那一段接着计时
      running = { startAt: pending.startAt };
      pending = null;
      safeRemove(KEY_PENDING);
      writeJson(KEY_RUNNING, JSON.stringify(running));
      startTicker();
      renderTimer();
    }
    // 编辑模式下取消：什么都不用改
  }

  function saveSheet() {
    if (sheetMode === 'create') {
      if (!pending) return;

      const memo = el.memoInput.value.trim().slice(0, MAX_MEMO);
      const record = {
        id: newId(),
        startAt: pending.startAt,
        endAt: pending.endAt,
        durationMs: Math.max(0, pending.endAt - pending.startAt),
        memo,
        createdAt: Date.now(),
      };

      records.unshift(record);
      records.sort((a, b) => b.startAt - a.startAt);
      const ok = writeJson(KEY_RECORDS, JSON.stringify(records));

      running = null;
      pending = null;
      sheetMode = null;
      editingId = null;
      safeRemove(KEY_PENDING);
      safeRemove(KEY_RUNNING);
      stopTicker();
      closeDialog();
      renderAll();
      showToast(ok ? '已保存' : '保存失败：浏览器存储空间不可用');
      vibrate(10);
    } else if (sheetMode === 'edit' && editingId) {
      const record = records.find((r) => r.id === editingId);
      if (record) {
        record.memo = el.memoInput.value.trim().slice(0, MAX_MEMO);
        const ok = writeJson(KEY_RECORDS, JSON.stringify(records));
        if (!ok) showToast('保存失败：浏览器存储空间不可用');
      }

      sheetMode = null;
      editingId = null;
      closeDialog();
      renderAll();
      if (record) showToast('备忘已更新');
    }
  }

  /* ---------------- 记录列表操作 ---------------- */

  function deleteRecord(id) {
    const index = records.findIndex((r) => r.id === id);
    if (index < 0) return;

    const record = records[index];
    const snippet = record.memo
      ? `「${record.memo.slice(0, 24)}${record.memo.length > 24 ? '…' : ''}」`
      : '这条记录';
    if (!window.confirm(`删除${snippet}？删除后无法恢复。`)) return;

    records.splice(index, 1);
    writeJson(KEY_RECORDS, JSON.stringify(records));
    renderStats();
    renderRecords();
    showToast('已删除');
  }

  /* ---------------- 提示 / 震动 ---------------- */

  function showToast(message) {
    el.toast.textContent = message;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), 1900);
  }

  function vibrate(ms) {
    try {
      if (navigator.vibrate) navigator.vibrate(ms);
    } catch {
      /* 忽略：部分浏览器不允许无手势调用 */
    }
  }

  /* ---------------- 事件绑定 ---------------- */

  el.startBtn.addEventListener('click', () => {
    if (running) stopFocus();
    else startFocus();
  });

  el.abandonBtn.addEventListener('click', abandonFocus);

  el.recordsList.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('button[data-action]') : null;
    if (!target) return;

    const item = target.closest('.record');
    if (!item) return;
    const record = records.find((r) => r.id === item.dataset.id);
    if (!record) return;

    if (target.dataset.action === 'delete') {
      deleteRecord(record.id);
    } else if (target.dataset.action === 'edit') {
      openSheet('edit', record);
    }
  });

  el.dialog.addEventListener('cancel', (event) => {
    // 按 Esc 不直接关闭：走统一的取消逻辑（继续计时 / 放弃编辑）
    event.preventDefault();
    cancelSheet();
  });

  el.dialog.addEventListener('click', (event) => {
    // 点击遮罩关闭
    if (event.target === el.dialog) cancelSheet();
  });

  el.sheetCancelBtn.addEventListener('click', cancelSheet);
  el.sheetSaveBtn.addEventListener('click', saveSheet);

  el.memoInput.addEventListener('input', () => {
    if (sheetMode === 'create' && pending) {
      pending.memoDraft = el.memoInput.value;
      writeJson(KEY_PENDING, JSON.stringify(pending));
    }
  });

  el.memoInput.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      saveSheet();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && running) updateRunningDisplay();
  });

  /* ---------------- 安装（PWA） ---------------- */

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
    el.installBtn.hidden = false;
  });

  el.installBtn.addEventListener('click', async () => {
    if (!installPrompt) return;
    el.installBtn.hidden = true;
    installPrompt.prompt();
    try {
      await installPrompt.userChoice;
    } catch {
      /* 忽略 */
    }
    installPrompt = null;
  });

  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    el.installBtn.hidden = true;
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('./sw.js')
        .catch((error) => console.warn('Service Worker 注册失败：', error));
    });
  }

  /* ---------------- 启动 ---------------- */

  function init() {
    renderAll();

    if (running) {
      startTicker();
    }

    if (pending) {
      // 上次已经点了“结束”，但还没保存备忘：恢复弹层和草稿
      stopTicker();
      openSheet('create');
    }
  }

  init();
})();

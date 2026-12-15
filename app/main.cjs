const { app, BrowserWindow, Tray, Menu, Notification, screen, ipcMain, dialog, clipboard, nativeImage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { randomBytes, randomUUID, timingSafeEqual } = require('node:crypto');
const { parseLrc, trackKey } = require('./core.cjs');
const { readMedia, fetchLyrics } = require('./media.cjs');
const { positionForDrag } = require('./drag.cjs');
const { uninstallDeskPet } = require('./uninstall.cjs');
const { isNetEase, netEaseLyrics } = require('./netease.cjs');
const { watchCodexChoices } = require('./codex-choices.cjs');
const { makeIntegration } = require('./setup.cjs');

const windows = process.platform === 'win32';
const port = 49371;
const eventUrl = 'http://127.0.0.1:' + port + '/event';
const resources = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..');
const iconPath = path.join(__dirname, 'pet.png');
const defaults = { overlay: true, lyrics: true, online: true, notifications: true, locked: false, avatar: '', offset: 0, lyricOffsets: {}, localLyrics: {}, bounds: null };
let overlay;
let petDrag;
let dragTimer;
let overlayShape;
let shapeApplied = false;
let shapeReady = false;
let panel;
let tray;
let server;
let stopCodexWatch;
let config;
let userDir;
let token;
let serverError = '';
let quitting = false;
let events = [];
let notice = null;
let track = null;
let lyrics = [];
let musicStatus = '正在读取系统播放信息…';
let lyricStatus = '';
let activeKey = '';
let lyricsRequest;
let mediaTimer;
let demoTimer;
let demoUntil = 0;
let demoOffset = 0;
let demoRestore;
const approvals = new Map();
let generating = false;

function persist() {
  const file = path.join(userDir, 'settings.json');
  fs.writeFileSync(file + '.tmp', JSON.stringify(config), { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
}

function currentOffset() {
  if (demoUntil) return demoOffset;
  return config.lyricOffsets[activeKey] ?? config.offset;
}

function setSongOffset(value) {
  if (demoUntil) { demoOffset = value; return; }
  if (!activeKey) return;
  const remaining = Object.entries(config.lyricOffsets).filter(([key]) => key !== activeKey);
  config.lyricOffsets = Object.fromEntries([[activeKey, value], ...remaining].slice(0, 256));
  persist();
}

function publish() {
  const { localLyrics, lyricOffsets, ...preferences } = config;
  preferences.offset = currentOffset();
  const state = { preferences, track, lyrics, musicStatus, lyricStatus, events, notice,
    pendingApproval: [...approvals.values()].at(-1) || null, serverError, generating };
  for (const window of [panel, overlay]) {
    if (window && !window.isDestroyed()) window.webContents.send('state', state);
  }
  return state;
}

function movePet() {
  if (!petDrag) return;
  const cursor = screen.getCursorScreenPoint();
  const area = screen.getDisplayNearestPoint(cursor).workArea;
  const position = positionForDrag(petDrag, cursor, area);
  if (!position) return;
  petDrag.moved = true;
  if (position.x === petDrag.last.x && position.y === petDrag.last.y) return;
  petDrag.last = position;
  overlay.setPosition(position.x, position.y);
}

function applyOverlayShape() {
  if (!windows || petDrag || !overlayShape || shapeApplied) return;
  // Applying a new input region while dragging can interrupt Windows mouse capture.
  overlay.setShape(overlayShape);
  if (!shapeReady && config.overlay && !config.locked) overlay.setIgnoreMouseEvents(false);
  shapeReady = true;
  shapeApplied = true;
}

function finishPetDrag(commit) {
  if (commit && windows) movePet();
  clearInterval(dragTimer);
  const moved = petDrag?.moved;
  petDrag = null;
  if (moved) { config.bounds = overlay.getBounds(); persist(); }
  applyOverlayShape();
}

function setOverlay() {
  finishPetDrag(false);
  if (windows) overlay.setIgnoreMouseEvents(config.locked || !config.overlay || !shapeReady);
  else overlay.setIgnoreMouseEvents(true, { forward: true });
  if (config.overlay) overlay.showInactive();
  else overlay.hide();
  buildTray();
}

function showPanel() {
  if (!panel) panel = createWindow(false);
  if (app.dock && !app.dock.isVisible()) {
    void app.dock.show().then(() => {
      if (!panel.isVisible() && !panel.isMinimized()) app.dock.hide();
    }).catch(() => {});
  }
  if (panel.isMinimized()) panel.restore();
  panel.show();
  panel.focus();
}

function buildTray() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '打开 DeskPet', click: showPanel },
    { label: config.overlay ? '隐藏桌宠' : '显示桌宠', click: () => {
      config.overlay = !config.overlay;
      persist();
      setOverlay();
      publish();
    } },
    { label: config.locked ? '解锁桌宠' : '锁定桌宠并穿透鼠标', click: () => {
      config.locked = !config.locked;
      persist();
      setOverlay();
      publish();
    } },
    { type: 'separator' },
    { label: '退出 DeskPet', click: () => app.quit() },
    { label: '卸载 DeskPet…', click: () => {
      uninstallDeskPet().catch(error => dialog.showErrorBox('DeskPet', error.message));
    } }
  ]));
}

function createWindow(floating) {
  const options = floating
    ? { width: 368, height: 285, show: false, frame: false, transparent: true,
        resizable: false, hasShadow: false, alwaysOnTop: true, skipTaskbar: true, fullscreenable: false }
    : { width: 840, height: 810, minWidth: 640, minHeight: 540, show: false, backgroundColor: '#191519',
        title: 'DeskPet', icon: iconPath };
  const window = new BrowserWindow({
    ...options,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true,
      sandbox: true, nodeIntegration: false }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.loadFile(path.join(__dirname, 'index.html'), { query: { view: floating ? 'bar' : 'panel' } });
  if (floating) {
    window.webContents.on('context-menu', () => {
      if (config.locked) return;
      Menu.buildFromTemplate([
        { label: '打开设置', click: showPanel },
        { type: 'separator' },
        { label: '退出 DeskPet', click: () => app.quit() }
      ]).popup({ window });
    });
    const work = screen.getDisplayMatching(config.bounds || screen.getPrimaryDisplay().workArea).workArea;
    const { width, height } = window.getBounds();
    const x = config.bounds?.x ?? work.x + work.width - width - 10;
    const saved = config.bounds;
    const y = saved ? saved.y + saved.height - height : work.y + work.height - height - 18;
    window.setPosition(Math.max(work.x, Math.min(x, work.x + work.width - width)),
      Math.max(work.y, Math.min(y, work.y + work.height - height)));
    window.setAlwaysOnTop(true, 'floating');
    if (process.platform === 'darwin') window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    window.once('ready-to-show', setOverlay);
  } else {
    window.on('close', event => {
      if (!quitting) {
        event.preventDefault();
        window.hide();
        app.dock?.hide();
      }
    });
  }
  return window;
}

function addEvent(event, demo = false) {
  const item = { ...event, at: Date.now(), id: randomUUID(), demo };
  events = [item, ...events].slice(0, 30);
  const approvalKey = JSON.stringify([item.source, item.session || '', demo, item.request || '']);
  approvals.delete(approvalKey);
  if (item.kind === 'approval') approvals.set(approvalKey, item);
  if (approvals.size > 30) approvals.delete(approvals.keys().next().value);
  if (item.kind === 'resolved') {
    if (item.request && notice?.request === item.request && notice.session === item.session) notice = null;
    publish();
    return;
  }
  notice = { ...item, until: Date.now() + 6500 };
  if (config.notifications && Notification.isSupported()) {
    const n = new Notification({ title: item.source + (item.kind === 'done' ? ' · 回合已结束' : item.request ? ' · 等待你选择' : ' · 等待你确认'),
      body: [item.project, item.detail].filter(Boolean).join(' · ') || '可回到原应用查看详情', icon: iconPath });
    n.show();
  }
  publish();
}

function startServer() {
  server = http.createServer({ maxHeaderSize: 4096, requestTimeout: 3000 }, (req, res) => {
    if (req.method !== 'POST' || req.url !== '/event') { res.writeHead(404).end(); return; }
    const auth = Buffer.from(req.headers.authorization || '');
    const expected = Buffer.from('Bearer ' + token);
    if (auth.length !== expected.length || !timingSafeEqual(auth, expected)) { res.writeHead(401).end(); return; }
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 8192) req.destroy();
    });
    req.on('end', () => {
      try {
        const event = JSON.parse(raw);
        if (!['done', 'approval', 'resolved'].includes(event.kind) ||
            !['Codex', 'WorkBuddy', 'DeepSeek', '自定义'].includes(event.source)) throw new Error();
        const clean = key => typeof event[key] === 'string' ? event[key].slice(0, 150) : '';
        addEvent({ source: event.source, kind: event.kind, detail: clean('detail'), project: clean('project'), session: clean('session') });
        res.writeHead(204).end();
      } catch { res.writeHead(400).end(); }
    });
  });
  server.on('error', () => { serverError = '本地事件端口 ' + port + ' 无法监听，请检查端口占用后重启'; publish(); });
  server.listen(port, '127.0.0.1');
}

async function loadLyrics() {
  lyricsRequest?.abort();
  lyrics = [];
  lyricStatus = '';
  if (!track || !config.lyrics) return publish();
  const local = config.localLyrics[activeKey];
  if (local) {
    lyrics = parseLrc(local);
    lyricStatus = '本地 LRC';
    return publish();
  }
  const snapshot = track;
  const request = lyricsRequest = new AbortController();
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(11000)]);
  lyricStatus = '正在匹配歌词…';
  publish();
  try {
    let result;
    let providerError;
    const lookupNetEase = async () => {
      try {
        return await netEaseLyrics(snapshot, signal, path.join(userDir, 'netease-lyrics.json'), config.online);
      } catch (error) { providerError = error; signal.throwIfAborted(); }
    };
    const nativeNetEase = isNetEase(snapshot);
    if (nativeNetEase) result = await lookupNetEase();
    if (!result && config.online && (snapshot.artist || snapshot.duration > 0)) {
      try {
        const lines = await fetchLyrics(snapshot, signal);
        if (lines.some(([, line]) => line)) result = { lines, source: 'LRCLIB · 同步歌词' };
      } catch (error) { providerError = error; signal.throwIfAborted(); }
    }
    if (!result && !nativeNetEase && /\p{Script=Han}/u.test(snapshot.title)) result = await lookupNetEase();
    if (!result && providerError) throw providerError;
    if (request.signal.aborted) return;
    lyrics = result?.lines || [];
    if (lyrics.length) lyricStatus = result.source;
    else if (!config.online) lyricStatus = '可导入当前歌曲的 LRC';
    else if (!snapshot.artist && !(snapshot.duration > 0)) lyricStatus = '曲目信息不足，可导入 LRC';
    else lyricStatus = '未匹配到时间轴歌词，可导入 LRC';
  } catch {
    if (request.signal.aborted) return;
    lyricStatus = '在线歌词暂不可用，可导入 LRC';
  }
  publish();
}

async function pollMedia() {
  try {
    if (!demoUntil) {
      const snapshot = await readMedia(resources, app.isPackaged);
      if (demoUntil) return;
      const previous = track;
      track = snapshot ? { ...snapshot, measured: snapshot.measured ?? Date.now() } : null;
      if (track && !track.timeline && previous && track.source === previous.source && trackKey(track) === trackKey(previous)) {
        // ponytail: Without an OS timeline, start counting at detection and allow manual alignment.
        track.position = previous.position + (track.measured - previous.measured) / 1000 * previous.rate;
      }
      musicStatus = track ? (track.timeline ? '已连接系统媒体会话' : '播放器未报告进度，歌词时间为估算') : '未检测到正在播放的歌曲';
      const nextKey = track ? trackKey(track) : '';
      if (nextKey !== activeKey || track?.source !== previous?.source) {
        activeKey = nextKey;
        void loadLyrics();
      } else publish();
    }
  } catch (error) {
    if (!demoUntil) {
      track = null;
      lyricsRequest?.abort();
      activeKey = '';
      lyrics = [];
      lyricStatus = '';
      musicStatus = error.code === 'DESKPET_MEDIA_MISSING' ? error.message : '系统播放读取失败，下一次将重试';
      publish();
    }
  } finally {
    const delay = track && process.platform === 'darwin' ? 750 : 1800;
    if (!quitting) mediaTimer = setTimeout(pollMedia, delay);
  }
}

function demoMusic() {
  if (!demoUntil) demoRestore = { track, musicStatus, activeKey };
  clearTimeout(demoTimer);
  lyricsRequest?.abort();
  demoUntil = Date.now() + 24000;
  demoOffset = 0;
  track = { title: '晚风向你吹来', artist: 'DeskPet 试听', source: '演示', position: 0, duration: 24, rate: 1, measured: Date.now(), timeline: true };
  musicStatus = '正在播放桌宠歌词演示';
  lyricStatus = '内置演示歌词';
  lyrics = parseLrc('[00:00]晚风轻轻路过窗沿\n[00:05]屏幕边的星点眨了眼\n[00:10]等你忙完这一回合\n[00:15]把今天叠成一张便笺\n[00:20]明天见');
  demoTimer = setTimeout(() => {
    demoUntil = 0;
    ({ track, musicStatus, activeKey } = demoRestore);
    demoRestore = null;
    void loadLyrics();
  }, 24000);
  publish();
}

async function pickImage() {
  const result = await dialog.showOpenDialog(panel, { properties: ['openFile'],
    filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
  if (result.canceled) return null;
  const file = result.filePaths[0];
  if (fs.statSync(file).size > 12_000_000) throw new Error('请选择 12 MB 以内的图片');
  const image = nativeImage.createFromPath(file);
  if (image.isEmpty()) throw new Error('无法读取该图片');
  return image;
}

function saveAvatar(image) {
  const { width, height } = image.getSize();
  const axis = width >= height ? 'width' : 'height';
  config.avatar = image.resize({ [axis]: Math.min(512, Math.max(width, height)), quality: 'best' }).toDataURL();
  persist();
  publish();
}

async function generateAvatar(image, key) {
  const form = new FormData();
  form.append('model', 'gpt-image-1');
  form.append('image', new Blob([image.resize({ width: Math.min(1024, image.getSize().width), quality: 'best' }).toPNG()], { type: 'image/png' }), 'reference.png');
  form.append('prompt', 'Create one original expressive cute desktop companion sticker inspired by the reference subject. Preserve its most recognizable visual traits. Center a large face and upper body, generous margins, crisp thick sticker outline, no text, isolated on a transparent background.');
  form.append('background', 'transparent');
  form.append('size', '1024x1024');
  const response = await fetch('https://api.openai.com/v1/images/edits', {
    method: 'POST', headers: { Authorization: 'Bearer ' + key }, body: form, signal: AbortSignal.timeout(180000)
  });
  if (!response.ok) throw new Error('形象生成失败（HTTP ' + response.status + '）');
  const output = nativeImage.createFromBuffer(Buffer.from((await response.json()).data?.[0]?.b64_json || '', 'base64'));
  if (output.isEmpty()) throw new Error('生成服务返回了无效图片');
  saveAvatar(output);
}

async function handleAction(name, data) {
  switch (name) {
    case 'quit': app.quit(); return;
    case 'uninstall': await uninstallDeskPet(); break;
    case 'open': showPanel(); break;
    case 'toggle':
      if (!['overlay', 'lyrics', 'online', 'notifications', 'locked'].includes(data)) return;
      config[data] = !config[data];
      persist();
      setOverlay();
      if (!demoUntil && (data === 'lyrics' || (data === 'online' && config.lyrics))) void loadLyrics();
      break;
    case 'offset':
      if (typeof data !== 'number' || !Number.isFinite(data)) return;
      setSongOffset(Math.min(120, Math.max(-120, Math.round((currentOffset() + data) * 100) / 100)));
      break;
    case 'resetOffset': setSongOffset(0); break;
    case 'doneDemo': addEvent({ source: 'Codex', kind: 'done', detail: '示例任务' }, true); break;
    case 'approvalDemo': addEvent({ source: 'DeepSeek', kind: 'approval', detail: '示例授权请求' }, true); break;
    case 'dismiss': approvals.delete([...approvals.keys()].at(-1)); notice = null; break;
    case 'musicDemo':
      if (!config.lyrics) { config.lyrics = true; persist(); }
      demoMusic();
      break;
    case 'refreshLyrics': if (!demoUntil) void loadLyrics(); break;
    case 'localAvatar': {
      if (generating) return;
      const image = await pickImage();
      if (image) saveAvatar(image);
      break;
    }
    case 'generateAvatar': {
      if (generating || typeof data !== 'string' || !data.trim() || data.length > 512) throw new Error('请输入有效的 API Key');
      generating = true;
      publish();
      try {
        const image = await pickImage();
        if (image) await generateAvatar(image, data.trim());
      } finally { generating = false; publish(); }
      break;
    }
    case 'resetAvatar': if (!generating) { config.avatar = ''; persist(); } break;
    case 'importLyrics': {
      if (!activeKey || demoUntil) throw new Error('请先播放要关联歌词的歌曲');
      const key = activeKey;
      const result = await dialog.showOpenDialog(panel, { properties: ['openFile'], filters: [{ name: '同步歌词', extensions: ['lrc'] }] });
      if (result.canceled) break;
      const file = result.filePaths[0];
      if (fs.statSync(file).size > 512_000) throw new Error('LRC 文件超过 512 KB');
      const text = fs.readFileSync(file, 'utf8');
      if (!parseLrc(text).some(([, line]) => line)) throw new Error('LRC 中没有可用的时间戳歌词');
      config.localLyrics[key] = text;
      persist();
      if (key === activeKey && !demoUntil) void loadLyrics();
      break;
    }
    case 'copySetup': {
      const contents = makeIntegration(data, userDir, eventUrl, token);
      clipboard.writeText(contents);
      break;
    }
    default: throw new Error('未知操作');
  }
  return publish();
}

app.setName('DeskPet');
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (tray) showPanel(); });
  app.on('activate', () => { if (panel?.isMinimized()) showPanel(); });

  app.whenReady().then(() => {
    if (process.platform === 'win32') app.setAppUserModelId('local.deskpet.desktop');
    if (process.platform === 'darwin') app.dock.hide();
    userDir = app.getPath('userData');
    fs.mkdirSync(userDir, { recursive: true, mode: 0o700 });
    try { config = { ...defaults, ...JSON.parse(fs.readFileSync(path.join(userDir, 'settings.json'), 'utf8')) }; }
    catch { config = { ...defaults }; }
    const tokenFile = path.join(userDir, 'event-token');
    try { token = fs.readFileSync(tokenFile, 'utf8').trim(); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      token = randomBytes(32).toString('hex');
      fs.writeFileSync(tokenFile, token, { mode: 0o600 });
    }
    ipcMain.handle('state', publish);
    ipcMain.on('pet-hit', ({ sender }, interactive) => {
      if (!windows && overlay && sender === overlay.webContents && !petDrag && typeof interactive === 'boolean') {
        overlay.setIgnoreMouseEvents(config.locked || !interactive, { forward: true });
      }
    });
    ipcMain.on('pet-regions', ({ sender }, rects) => {
      if (!windows || !overlay || sender !== overlay.webContents || !Array.isArray(rects)) return;
      const valid = rects.length > 0 && rects.length <= 3 && rects.every(rect =>
        rect && [rect.x, rect.y, rect.width, rect.height].every(value =>
          Number.isInteger(value) && value >= 0 && value <= 4096));
      if (!valid) return;
      overlayShape = rects;
      shapeApplied = false;
      applyOverlayShape();
    });
    ipcMain.on('pet-drag', ({ sender }, phase) => {
      if (!overlay || sender !== overlay.webContents || config.locked || !config.overlay) return;
      if (phase === 'start' && !petDrag) {
        const bounds = overlay.getBounds();
        petDrag = { cursor: screen.getCursorScreenPoint(), bounds, last: bounds, moved: false };
        if (windows) dragTimer = setInterval(movePet, 16);
        else overlay.setIgnoreMouseEvents(false);
      } else if (phase === 'move' && !windows) {
        movePet();
      } else if (phase === 'end' || phase === 'cancel') {
        finishPetDrag(phase === 'end');
      }
    });
    ipcMain.handle('action', (_, name, data) => handleAction(name, data));
    overlay = createWindow(true);
    tray = new Tray(nativeImage.createFromPath(iconPath).resize({ width: 20, height: 20 }));
    tray.setToolTip('DeskPet');
    tray.on('double-click', showPanel);
    buildTray();
    startServer();
    const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
    stopCodexWatch = watchCodexChoices(path.join(codexHome, 'sessions'), addEvent);
    void pollMedia();
  });
  app.on('before-quit', () => {
    quitting = true;
    clearInterval(dragTimer);
    clearTimeout(mediaTimer);
    clearTimeout(demoTimer);
    lyricsRequest?.abort();
    stopCodexWatch?.();
    server?.close();
  });
}

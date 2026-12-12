const byId = id => document.getElementById(id);
const api = window.deskPet;
const floating = new URLSearchParams(location.search).get('view') === 'bar';
byId(floating ? 'bar' : 'panel').hidden = false;
let current;
let feedbackTimer;
let skipOpen = false;
let heldPointer;
let landedUntil = 0;
let lyricTimer;
let regionKey = '';

function syncPetRegions() {
  if (!api.windows) return;
  const rects = ['petStage', 'songBubble', 'bubble'].map(byId).filter(node => !node.hidden).map(node => {
    const rect = node.getBoundingClientRect();
    const padding = node.id === 'petStage' ? 15 : 8;
    const x = Math.max(0, Math.floor(rect.left - padding));
    const y = Math.max(0, Math.floor(rect.top - padding));
    return { x, y, width: Math.min(innerWidth, Math.ceil(rect.right + padding)) - x,
      height: Math.min(innerHeight, Math.ceil(rect.bottom + padding)) - y };
  });
  const key = JSON.stringify(rects);
  if (key === regionKey) return;
  regionKey = key;
  api.petRegions(rects);
}

function renderAvatar() {
  const src = current.preferences.avatar || 'default-pet.png';
  for (const image of document.querySelectorAll('[data-avatar]')) {
    if (image.getAttribute('src') !== src) image.src = src;
  }
}
const eventLabel = event => event.kind === 'approval' && event.request ? '等待选择' : eventLabels[event.kind];
const eventLabels = { approval: '等待确认', done: '回合结束', resolved: '确认已处理' };

function render(state) {
  current = state;
  renderAvatar();
  if (floating) return updateBar();
  for (const button of document.querySelectorAll('[data-toggle]')) {
    button.setAttribute('aria-checked', String(state.preferences[button.dataset.toggle]));
  }
  byId('trackTitle').textContent = state.track ? [state.track.title, state.track.artist].filter(Boolean).join(' · ') : '等待歌曲播放';
  byId('musicStatus').textContent = state.musicStatus;
  byId('lyricStatus').textContent = state.lyricStatus;
  byId('offset').textContent = (state.preferences.offset > 0 ? '+' : '') + state.preferences.offset.toFixed(2) + ' 秒';
  for (const control of document.querySelectorAll('.offset button')) control.disabled = !state.track;
  byId('listener').textContent = state.serverError || '本地事件监听 · 127.0.0.1:49371';
  byId('dismiss').hidden = !state.pendingApproval;
  document.querySelector('[data-action="importLyrics"]').disabled = !state.track || state.track.source === '演示';
  const generate = document.querySelector('[data-action="generateAvatar"]');
  generate.disabled = state.generating;
  generate.textContent = state.generating ? '正在生成…' : '选择图片并生成';
  document.querySelector('[data-action="localAvatar"]').disabled = state.generating;
  const list = byId('events');
  list.replaceChildren();
  for (const event of state.events) {
    const row = document.createElement('li');
    const label = document.createElement('span');
    const time = document.createElement('time');
    label.className = event.kind;
    label.textContent = [event.demo && '演示', event.source, eventLabel(event), event.project, event.detail].filter(Boolean).join(' · ');
    time.dateTime = new Date(event.at).toISOString();
    time.textContent = new Date(event.at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    row.append(label, time);
    list.append(row);
  }
  if (!state.events.length) {
    const empty = document.createElement('li');
    empty.textContent = '暂无任务提醒';
    list.append(empty);
  }
}

function updateBar() {
  if (!current) return;
  const { track, preferences, lyrics, pendingApproval, notice } = current;
  const now = Date.now();
  const banner = pendingApproval || (notice?.until > now ? notice : null);
  const bubble = byId('bubble');
  bubble.hidden = !banner;
  if (banner) {
    bubble.className = banner.kind;
    bubble.textContent = [banner.demo && '演示', banner.source, eventLabel(banner), banner.detail].filter(Boolean).join(' · ');
  }
  clearTimeout(lyricTimer);
  const { singing, text, isTitle, untilNext } = musicFrame(track, lyrics, preferences, now);
  if (untilNext > 0 && untilNext < 100) lyricTimer = setTimeout(updateBar, Math.ceil(untilNext));
  const songBubble = byId('songBubble');
  songBubble.hidden = !text;
  songBubble.classList.toggle('track-title', isTitle);
  if (byId('barLine').textContent !== text) byId('barLine').textContent = text;
  const stage = byId('petStage');
  const moving = Boolean(heldPointer?.moved) && now - heldPointer.lastMove < 170;
  const motion = petMotion({
    held: Boolean(heldPointer), moving, direction: heldPointer?.direction,
    landing: now < landedUntil, alert: banner?.kind, singing
  });
  if (stage.dataset.motion !== motion) stage.dataset.motion = motion;
  stage.classList.toggle('singing', singing && !heldPointer);
  const cue = stage.querySelector('.cue-mark');
  const symbol = motion === 'approval' ? '!' : motion === 'celebrate' ? '✓' : '';
  if (cue.textContent !== symbol) cue.textContent = symbol;
  syncPetRegions();
}

function feedback(message) {
  const target = byId('feedback');
  target.textContent = message;
  target.hidden = false;
  clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => { target.hidden = true; }, 5000);
}

document.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button || (skipOpen && button.id === 'petButton' && event.detail !== 0)) return;
  const { action, toggle, setup, offset, tab } = button.dataset;
  if (tab) {
    for (const page of document.querySelectorAll('[data-page]')) page.hidden = page.dataset.page !== tab;
    for (const item of document.querySelectorAll('[data-tab]')) item.setAttribute('aria-pressed', String(item === button));
    return;
  }
  try {
    if (toggle) await api.action('toggle', toggle);
    if (setup) {
      await api.action('copySetup', setup);
      feedback('已复制 ' + setup + ' 接入配置');
    }
    if (offset !== undefined) await api.action('offset', Number(offset));
    if (action === 'generateAvatar') {
      const input = byId('apiKey');
      const key = input.value;
      input.value = '';
      await api.action(action, key);
    } else if (action) await api.action(action);
  } catch (error) {
    feedback(error.message.replace(/^Error invoking remote method '[^']+': Error: /, ''));
  }
});

api.subscribe(render);
api.state().then(render);
if (floating) {
  setInterval(updateBar, 100);
  const stage = byId('petStage');
  stage.addEventListener('pointerdown', event => {
    if (event.button !== 0 || heldPointer) return;
    heldPointer = {
      id: event.pointerId, x: event.screenX, y: event.screenY, lastX: event.screenX,
      lastMove: 0, direction: 1, moved: false
    };
    landedUntil = 0;
    // Keep the original button as the click target when the pointer never moves.
    event.target.setPointerCapture(event.pointerId);
    skipOpen = false;
    api.petDrag('start');
    updateBar();
  });
  stage.addEventListener('pointermove', event => {
    const pointer = heldPointer;
    if (pointer?.id !== event.pointerId) return;
    if (api.windows && event.buttons === 0) { finishPointer(event); return; }
    if (Math.hypot(event.screenX - pointer.x, event.screenY - pointer.y) < 5 && !pointer.moved) return;
    const dx = event.screenX - pointer.lastX;
    if (Math.abs(dx) >= 2) pointer.direction = Math.sign(dx);
    pointer.moved = true;
    pointer.lastX = event.screenX;
    pointer.lastMove = Date.now();
    if (!api.windows) api.petDrag('move');
    updateBar();
  });
  function finishPointer(event) {
    if (heldPointer?.id !== event.pointerId) return;
    skipOpen = heldPointer.moved || event.type !== 'pointerup';
    if (heldPointer.moved) landedUntil = Date.now() + 360;
    heldPointer = null;
    api.petDrag(event.type === 'pointerup' ? 'end' : 'cancel');
    updateBar();
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    stage.addEventListener(name, finishPointer);
  }
  let overPet;
  function hitTest(interactive) {
    if (api.windows || overPet === interactive) return;
    overPet = interactive;
    api.petHit(interactive);
  }
  document.addEventListener('mousemove', event => {
    if (!heldPointer && !event.buttons) hitTest(Boolean(event.target.closest('#petStage')));
  });
  document.documentElement.addEventListener('mouseleave', () => { if (!heldPointer) hitTest(false); });
}

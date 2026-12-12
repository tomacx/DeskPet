const path = require('node:path');

function parseLrc(text) {
  const offset = Number(text.match(/^\s*\[offset:\s*([+-]?\d+)\s*\]/im)?.[1] ?? 0);
  const entries = new Map();
  const timecode = /\[(\d{1,4}):([0-5]?\d)(?:[.:](\d{1,3}))?\]/g;
  for (const line of text.split(/\r?\n/)) {
    const tags = [...line.matchAll(timecode)];
    const lyric = line.replace(timecode, '').trim();
    for (const [, mins, secs, fraction] of tags) {
      const time = (Number(mins) * 60_000 + Number(secs) * 1000 + Number((fraction ?? '').padEnd(3, '0')) - offset) / 1000;
      const previous = entries.get(time);
      if (!entries.has(time) || (lyric && lyric !== previous)) {
        entries.set(time, previous && lyric ? previous + ' / ' + lyric : lyric);
      }
    }
  }
  return [...entries].sort(([a], [b]) => a - b);
}

function normalizeHook(source, hookName, data = {}) {
  const kind = {
    Stop: 'done', PermissionRequest: 'approval', AskUserQuestion: 'approval',
    'turn/end': 'done', 'approval/asked': 'approval', 'user-question/asked': 'approval'
  }[hookName];
  if (!['Codex', 'WorkBuddy', 'DeepSeek', '自定义'].includes(source) || !['done', 'approval'].includes(kind)) return null;
  const detail = [data.tool_name, data.toolName, data.name].find(v => typeof v === 'string') || '';
  const cwd = typeof data.cwd === 'string' ? path.basename(data.cwd).slice(0, 80) : '';
  return { source, kind, detail: detail.slice(0, 120), project: cwd,
    session: typeof data.session_id === 'string' ? data.session_id.slice(0, 150) : '' };
}

const trackKey = ({ title, artist, album, duration }) => JSON.stringify([title, artist, album, Math.round(duration || 0)]);
module.exports = { parseLrc, normalizeHook, trackKey };

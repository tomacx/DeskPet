const fs = require('node:fs');
const path = require('node:path');
const { StringDecoder } = require('node:string_decoder');
const tailLimit = 256 * 1024;
const recoveryMs = 5 * 60_000;
const terminal = new Set(['task_started', 'turn_started', 'task_complete', 'turn_completed', 'turn_aborted']);

function readChoiceRecord(line, pending, minTime) {
  if (!/request_user_input|function_call_output|verified_answer|task_started|turn_started|task_complete|turn_completed|turn_aborted/.test(line)) return;
  let row;
  try { row = JSON.parse(line); } catch { return; }
  const p = row?.payload;
  if (row?.type === 'event_msg' && terminal.has(p?.type)) {
    pending.clear();
    return;
  }
  if (typeof p?.call_id !== 'string' || !p.call_id) return;
  if ((row.type === 'response_item' && p.type === 'function_call_output') ||
      (row.type === 'retained_context' && p.type === 'verified_answer')) {
    pending.delete(p.call_id);
    return;
  }
  const isChoice = row.type === 'response_item' && p.type === 'function_call' && p.name === 'request_user_input';
  if (isChoice && Date.parse(row.timestamp) >= minTime) pending.add(p.call_id);
}

function watchCodexChoices(root, emit) {
  const started = Date.now();
  const tracked = new Map();
  let watcher;
  let queued = new Set();
  const filename = /^rollout-[\w.-]+\.jsonl$/i;

  function readFile(file) {
    let fd;
    try {
      if (!fs.lstatSync(file).isFile()) return;
      fd = fs.openSync(file, 'r');
      const stat = fs.fstatSync(fd);
      if (stat.mtimeMs < started - recoveryMs && !tracked.has(file)) return;
      let state = tracked.get(file);
      if (!state || state.ino !== stat.ino || state.offset > stat.size) {
        const offset = Math.max(0, stat.size - tailLimit);
        state = { ino: stat.ino, offset, pending: new Set(), carry: '', skip: offset > 0, decoder: new StringDecoder('utf8') };
        tracked.set(file, state);
      }
      if (stat.size <= state.offset) return;
      const old = new Set(state.pending);
      const bytes = Buffer.allocUnsafe(Math.min(tailLimit, stat.size - state.offset));
      const size = fs.readSync(fd, bytes, 0, bytes.length, state.offset);
      state.offset += size;
      const lines = (state.carry + state.decoder.write(bytes.subarray(0, size))).split('\n');
      state.carry = lines.pop();
      for (const line of lines) {
        if (state.skip) { state.skip = false; continue; }
        readChoiceRecord(line, state.pending, started - recoveryMs);
      }
      if (state.carry.length > tailLimit) { state.skip = true; state.carry = ''; }
      if (state.offset < stat.size) queued.add(file);
      // Commit only after reaching the end, so replaying an already answered request does not alert.
      if (state.offset < stat.size) { state.beforeReplay ??= old; return; }
      const before = state.beforeReplay ?? old;
      delete state.beforeReplay;
      const session = path.basename(file, '.jsonl');
      const send = (kind, request) => emit({ source: 'Codex', kind, session, request, detail: '请回到 Codex 选择' });
      for (const request of before) if (!state.pending.has(request)) send('resolved', request);
      for (const request of state.pending) if (!before.has(request)) send('approval', request);
    } catch {
      // Codex can rotate files while they are being read.
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
  }

  function scan() {
    if (!watcher) {
      try {
        watcher = fs.watch(root, { recursive: true }, (_, relative) => {
          if (relative && filename.test(path.basename(relative))) queued.add(path.join(root, relative));
        });
        watcher.on('error', () => { watcher?.close(); watcher = undefined; });
      } catch {}
    }
    const batch = queued;
    queued = new Set();
    const day = new Date();
    for (let i = 0; i < 2; i++, day.setDate(day.getDate() - 1)) {
      const dir = path.join(root, String(day.getFullYear()), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0'));
      try {
        for (const name of fs.readdirSync(dir)) if (filename.test(name)) batch.add(path.join(dir, name));
      } catch {}
    }
    for (const file of batch) readFile(file);
  }
  scan();
  const timer = setInterval(scan, 1000);
  return () => { clearInterval(timer); watcher?.close(); };
}

module.exports = { readChoiceRecord, watchCodexChoices };

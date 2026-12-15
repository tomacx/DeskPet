const path = require('node:path');
const { promisify } = require('node:util');
const exec = promisify(require('node:child_process').execFile);
const fs = require('node:fs');
const { parseLrc } = require('./core.cjs');

async function readMedia(resources, packaged) {
  const options = { timeout: 6000, windowsHide: true };
  if (process.platform === 'darwin') {
    const dir = path.join(resources, packaged ? 'mac' : 'native/mac');
    const script = path.join(dir, 'mediaremote-adapter.pl');
    const framework = path.join(dir, 'MediaRemoteAdapter.framework');
    if (!fs.existsSync(script) || !fs.existsSync(path.join(framework, 'MediaRemoteAdapter'))) {
      const error = new Error(packaged ? '此安装包缺少播放组件，请更新 DeskPet' : '请运行 npm run prepare:mac 安装播放适配器');
      error.code = 'DESKPET_MEDIA_MISSING';
      throw error;
    }
    const { stdout } = await exec('/usr/bin/perl', [
      script, framework, 'get', '--now', '--micros', '--no-artwork'
    ], options);
    const raw = JSON.parse(stdout);
    return macSnapshot(raw);
  }
  if (process.platform === 'win32') {
    const system = process.env.SystemRoot || 'C:\\Windows';
    const script = path.join(resources, packaged ? 'windows.ps1' : 'native/windows.ps1');
    const { stdout } = await exec(path.join(system, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], options);
    const raw = JSON.parse(stdout.trim());
    return raw?.title ? raw : null;
  }
  throw new Error('系统播放读取适用于 macOS 和 Windows');
}

function macSnapshot(raw) {
  if (!raw?.title) return null;
  const rate = raw.playing ? Number(raw.playbackRate) || 1 : 0;
  const elapsed = Number.isFinite(raw.elapsedTimeMicros) ? raw.elapsedTimeMicros / 1_000_000 : null;
  const observed = Number.isFinite(raw.elapsedTimeNowMicros) ? raw.elapsedTimeNowMicros / 1_000_000 : null;
  const anchored = elapsed !== null && Number.isFinite(raw.timestampEpochMicros) && raw.timestampEpochMicros > 0;
  return {
    title: raw.title, artist: raw.artist || '', album: raw.album || '',
    source: /netease|cloudmusic/i.test(raw.bundleIdentifier || '') ? raw.bundleIdentifier
      : raw.parentApplicationBundleIdentifier || raw.bundleIdentifier || '',
    position: Math.max(0, anchored ? elapsed : (observed ?? elapsed ?? 0)),
    duration: (Number(raw.durationMicros) || 0) / 1_000_000,
    timeline: elapsed !== null || observed !== null,
    measured: anchored ? raw.timestampEpochMicros / 1000 : Date.now(),
    rate
  };
}

async function fetchLyrics(track, signal) {
  if (!track.artist && !(track.duration > 0)) return [];
  const params = new URLSearchParams({ track_name: track.title });
  if (track.artist) params.set('artist_name', track.artist);
  if (track.album) params.set('album_name', track.album);
  if (track.duration > 0) params.set('duration', Math.round(track.duration));
  const options = { signal, headers: { 'User-Agent': 'DeskPet/1.0.1' } };
  if (track.artist && track.album && track.duration > 0) {
    const exact = await fetch('https://lrclib.net/api/get?' + params, options);
    if (exact.ok) {
      const lyrics = parseLrc((await exact.json()).syncedLyrics || '');
      if (lyrics.some(([, line]) => line)) return lyrics;
    }
  }
  params.delete('album_name');
  params.delete('duration');
  const search = await fetch('https://lrclib.net/api/search?' + params, options);
  if (!search.ok) throw new Error('歌词搜索暂时不可用');
  const results = await search.json();
  const canonical = text => String(text || '').normalize('NFKC').toLowerCase().replace(/[\p{P}\s]/gu, '');
  const title = canonical(track.title);
  const artist = canonical(track.artist);
  const matches = results.filter(row => row.syncedLyrics && canonical(row.trackName) === title
    && (!artist || canonical(row.artistName) === artist)
    && (!(track.duration > 0) || Math.abs(row.duration - track.duration) <= 2));
  const album = canonical(track.album);
  const albumMatch = row => Number(Boolean(album) && canonical(row.albumName) === album);
  matches.sort((a, b) => albumMatch(b) - albumMatch(a)
    || Math.abs(a.duration - track.duration) - Math.abs(b.duration - track.duration));
  if (!artist && matches.length > 1 && albumMatch(matches[0]) === albumMatch(matches[1])) return [];
  return parseLrc(matches[0]?.syncedLyrics || '');
}

module.exports = { readMedia, fetchLyrics, macSnapshot };

const fs = require('node:fs');
const { parseLrc, trackKey } = require('./core.cjs');

const canonical = text => String(text ?? '').normalize('NFKC').toLowerCase().replace(/[\p{P}\s]/gu, '');
const isNetEase = track => /netease|cloudmusic/i.test(track.source || '');

const catalogTitle = value => canonical(String(value ?? '').normalize('NFKC')
  .replace(/\s*\((?:翻自|原唱|cover\b)\s*[:：]?[^()]*\)\s*$/i, ''));
const artistAliases = name => new Set([name, ...name.normalize('NFKC').split(/[()]/)]
  .map(value => canonical(value.replace(/official\s*$/i, ''))).filter(Boolean));

function selectNetEaseTrack(songs, track) {
  const title = catalogTitle(track.title);
  const album = canonical(track.album);
  const duration = Number(track.duration);
  const artist = canonical(track.artist);
  const requested = String(track.artist ?? '').normalize('NFKC').split(/[、,，/;&]+/).filter(part => canonical(part));
  if (!title || (!artist && !(duration > 0))) return null;
  const matches = [];
  for (const song of songs) {
    if (catalogTitle(song.name) !== title) continue;
    const artists = (song.artists ?? song.ar ?? []).map(item => item.name).filter(name => typeof name === 'string');
    const aliases = artists.map(artistAliases);
    const id = String(song.id ?? '');
    if (!/^\d{1,20}$/.test(id)) continue;
    const seconds = (song.duration ?? song.dt ?? 0) / 1000;
    const distance = duration > 0 && seconds > 0 ? Math.abs(seconds - duration) : Infinity;
    if (Number.isFinite(distance) && distance > 5) continue;
    const albumMatch = Boolean(album) && canonical((song.album ?? song.al)?.name) === album;
    const fullArtists = requested.length === artists.length && requested.every(name =>
      aliases.some(available => [...artistAliases(name)].some(alias => available.has(alias))));
    const partialArtists = requested.length === 1 && aliases.some(available =>
      [...artistAliases(requested[0])].some(alias => available.has(alias)));
    const credit = artist && (canonical(artists.join('')) === artist || fullArtists) ? 2 :
      artist && partialArtists && distance <= 2 ? 1 : 0;
    if (artist ? !credit : distance > 2) continue;
    matches.push({ id, albumMatch, credit, distance });
  }
  matches.sort((a, b) => b.credit - a.credit || Number(b.albumMatch) - Number(a.albumMatch) || a.distance - b.distance);
  const [first, second] = matches;
  if (!first) return null;
  if (second && first.credit === second.credit && first.albumMatch === second.albumMatch &&
      (!artist || first.distance === Infinity ||
        (first.credit === 1 && Math.abs(first.distance - second.distance) < 0.75))) return null;
  return first.id;
}

async function fetchNetEaseLyrics(track, signal) {
  const options = { signal, redirect: 'error' };
  const queries = new Set([[track.title, track.artist].filter(Boolean).join(' '), track.title]);
  let id;
  for (const s of queries) {
    const params = new URLSearchParams({ s, type: '1', limit: '25' });
    const response = await fetch('https://music.163.com/api/search/get/web?' + params, options);
    if (!response.ok) continue;
    const { result } = await response.json();
    id = selectNetEaseTrack(Array.isArray(result?.songs) ? result.songs : [], track);
    if (id) break;
  }
  if (!id) return '';
  const query = new URLSearchParams({ id, lv: '-1' });
  const lyric = await fetch('https://music.163.com/api/song/lyric?' + query, options);
  if (!lyric.ok) return '';
  const text = (await lyric.json()).lrc?.lyric;
  return typeof text === 'string' && text.length <= 32_000 ? text : '';
}

async function netEaseLyrics(track, signal, file, online) {
  const key = trackKey(track);
  let cache = [];
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Array.isArray(data)) cache = data;
  } catch {}
  const cached = cache.find(entry => entry?.key === key && typeof entry.text === 'string');
  if (cached) return { lines: parseLrc(cached.text), source: '网易云音乐 · 本机缓存' };
  if (!online || (!track.artist && !(track.duration > 0))) return null;
  const text = await fetchNetEaseLyrics(track, AbortSignal.any([signal, AbortSignal.timeout(4200)]));
  signal.throwIfAborted();
  const lines = parseLrc(text);
  if (!lines.some(([, line]) => line)) return null;
  try {
    const contents = JSON.stringify([{ key, text }, ...cache].slice(0, 64));
    fs.writeFileSync(file + '.tmp', contents, { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
  } catch {}
  return { lines, source: '网易云音乐 · 同步歌词' };
}

module.exports = { isNetEase, selectNetEaseTrack, fetchNetEaseLyrics, netEaseLyrics };

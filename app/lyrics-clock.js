'use strict';

function lyricFrame(track, lines, offset, now) {
  if (!track || !lines.length) return { line: '', untilNext: Infinity };
  const seconds = track.position + Math.max(0, now - track.measured) * track.rate / 1000;
  if (!Number.isFinite(seconds) || (track.duration > 0 && seconds >= track.duration + 0.25)) return { line: '', untilNext: Infinity };
  const position = Math.max(0, seconds) + offset;
  let low = 0;
  let high = lines.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (lines[mid][0] <= position) low = mid + 1;
    else high = mid;
  }
  const nextLine = lines[low]?.[0] - position;
  const endOfTrack = track.duration > 0 ? track.duration + 0.25 - seconds : Infinity;
  const nextChange = Number.isFinite(nextLine) ? Math.min(nextLine, endOfTrack) : endOfTrack;
  const untilNext = track.rate > 0 ? nextChange / track.rate * 1000 : Infinity;
  return { line: low ? lines[low - 1][1] : '', untilNext };
}

function currentLyric(track, lines, offset, now) {
  return lyricFrame(track, lines, offset, now).line;
}

function musicFrame(track, lines, preferences, now) {
  const singing = (track?.rate ?? 0) > 0;
  if (!preferences.lyrics) return { singing, text: '', isTitle: false, untilNext: Infinity };
  const { line, untilNext } = lyricFrame(track, lines, preferences.offset, now);
  const title = track?.title?.trim() || '';
  return { singing, text: line || title, isTitle: !line && Boolean(title), untilNext };
}

if (typeof module === 'object') module.exports = Object.assign(currentLyric, { lyricFrame, musicFrame });

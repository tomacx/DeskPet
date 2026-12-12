const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { parseLrc, normalizeHook, trackKey } = require('../app/core.cjs');
const { makeIntegration } = require('../app/setup.cjs');

assert.deepEqual(parseLrc('[offset:+500]\n[00:06][00:02.25]歌词\n[00:03.001]下一句\n[00:06]翻译'), [
  [1.75, '歌词'], [2.501, '下一句'], [5.5, '歌词 / 翻译']
]);
assert.equal(normalizeHook('Codex', 'PermissionRequest', { tool_name: 'Bash' }).kind, 'approval');
assert.equal(normalizeHook('Codex', '__proto__'), null);
assert.notEqual(trackKey({ title: '同名曲', duration: 200 }), trackKey({ title: '同名曲', duration: 221 }));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'deskpet-check-'));
try {
  const snippets = ['Codex', 'WorkBuddy'].map(source => JSON.parse(makeIntegration(source, temp, 'http://127.0.0.1:49371/event', 'test-key')));
  assert(snippets[0].hooks.PermissionRequest);
  assert(snippets[1].hooks.PreToolUse);
  assert(snippets[1].hooks.PermissionRequest);
  assert(!JSON.parse(makeIntegration('WorkBuddy Legacy', temp, 'http://127.0.0.1:49371/event', 'test-key')).hooks.PermissionRequest);
  assert.match(makeIntegration('DeepSeek', temp, 'http://127.0.0.1:49371/event', 'test-key'), /deepseek-deskpet.mjs/);
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

const currentLyric = require('../app/lyrics-clock.js');
const timecoded = parseLrc('[00:01.00]第一句\n[00:03.00]第二句\n[00:05.00]\n[00:07.00]最后一句');
const playback = { position: 1, measured: 1000, rate: 1, duration: 8 };
assert.equal(currentLyric(playback, timecoded, 0, 2999), '第一句');
assert.equal(currentLyric(playback, timecoded, 0, 3000), '第二句');
assert.equal(currentLyric(playback, timecoded, 0, 5000), '');
assert.equal(currentLyric({ ...playback, rate: 0 }, timecoded, 0, 9000), '第一句');
assert.equal(currentLyric({ ...playback, position: 0 }, timecoded, 0, 1000), '');
assert.equal(currentLyric(playback, timecoded, 0.5, 2500), '第二句');
assert.equal(currentLyric(playback, timecoded, 0, 9500), '');
assert.deepEqual(parseLrc('[offset:-1500]\n[00:00.10]较早\n[00:00.20]较晚'), [[1.6, '较早'], [1.7, '较晚']]);

const { lyricFrame } = currentLyric;
const english = parseLrc('[offset:+250]\n[00:02.000]First\n[00:04.000]Second');
assert.deepEqual(lyricFrame({ position: 1.7, measured: 1000, rate: 1 }, english, 0, 1000), {
  line: '', untilNext: (1.75 - 1.7) * 1000
});
assert.equal(lyricFrame({ position: 1.7, measured: 1000, rate: 1 }, english, 0.25, 1000).line, 'First');
assert.equal(lyricFrame({ position: 3.74, measured: 1000, rate: 0 }, english, 0, 9000).untilNext, Infinity);

const { isNetEase, selectNetEaseTrack } = require('../app/netease.cjs');
const { macSnapshot } = require('../app/media.cjs');
const netEase = { source: 'com.netease.163music', title: '起风了', artist: '买辣椒也用券', album: '起风了', duration: 325.868 };
const hit = { id: 1330348068, name: '起风了', artists: [{ name: '冯沁苑(买辣椒也用券)' }], duration: 325868, album: { name: '起风了' } };
assert(isNetEase(netEase));
assert(!isNetEase({ source: 'QQMusic' }));
assert.equal(selectNetEaseTrack([ {...hit, id: 1, name: '起风了 (Live)'}, {...hit, id: 2, duration: 321000, album: {name:'现场'}}, hit ], netEase), '1330348068');
assert.equal(selectNetEaseTrack([{...hit, artists: [{name:'翻唱'}]}], netEase), null);
assert.equal(selectNetEaseTrack([{...hit, duration: 250_000}], netEase), null);
const sample = macSnapshot({ title: 'track', playing: true, elapsedTimeMicros: 2_012_345, elapsedTimeNowMicros: 3_000_000, durationMicros: 300_000_000, timestampEpochMicros: 1_750_000_000_000_000 });
assert.equal(sample.position, 2.012345);
assert.equal(sample.measured, 1_750_000_000_000);
assert.equal(macSnapshot({ title: 'track', elapsedTimeMicros: 2_000_000, elapsedTimeNowMicros: 3_000_000 }).position, 3);

const petMotion = require('../app/pet-motion.js');
assert.equal(petMotion({}), 'idle');
assert.equal(petMotion({ held: true, singing: true }), 'lifted');
assert.equal(petMotion({ held: true, moving: true, direction: -1 }), 'moving-left');
assert.equal(petMotion({ held: true, moving: true, direction: 1 }), 'moving-right');
assert.equal(petMotion({ landing: true, alert: 'done' }), 'landing');
assert.equal(petMotion({ alert: 'approval', singing: true }), 'approval');
assert.equal(petMotion({ alert: 'done' }), 'celebrate');
assert.equal(petMotion({ singing: true }), 'singing');
const { positionForDrag } = require('../app/drag.cjs');
const drag = { cursor: {x: 800, y: 680}, bounds: {x: 600, y: 480, width: 368, height: 285}, moved: false };
const monitor = {x: 0, y: 0, width: 1200, height: 780};
assert.equal(positionForDrag(drag, {x: 802, y: 681}, monitor), null);
assert.deepEqual(positionForDrag(drag, {x: 800, y: 810}, monitor), {x: 600, y: 495});
drag.moved = true;
assert.deepEqual(positionForDrag(drag, {x: 740, y: 590}, monitor), {x: 540, y: 390});
assert.deepEqual(positionForDrag(drag, {x: -300, y: 590}, {x: -1600, y: 0, width: 1600, height: 860}),
  {x: -500, y: 390});

const { readChoiceRecord } = require('../app/codex-choices.cjs');
const pendingChoice = new Set();
const timestamp = new Date().toISOString();
const record = (type, payload) => JSON.stringify({ type, timestamp, payload });
const request = (id, name = 'request_user_input') => record('response_item',
  { type: 'function_call', name, call_id: id, arguments: 'private' });
readChoiceRecord(request('ordinary', 'shell'), pendingChoice, 0);
readChoiceRecord(request('choice'), pendingChoice, 0);
readChoiceRecord(request('choice'), pendingChoice, 0);
assert.deepEqual([...pendingChoice], ['choice']);
readChoiceRecord(record('response_item', { type: 'function_call_output', call_id: 'choice', output: 'private' }), pendingChoice, 0);
assert.equal(pendingChoice.size, 0);
readChoiceRecord(request('second'), pendingChoice, Date.now() + 1000);
assert.equal(pendingChoice.size, 0);
readChoiceRecord(request('second'), pendingChoice, 0);
readChoiceRecord(record('event_msg', {type: 'turn_aborted'}), pendingChoice, 0);
assert.equal(pendingChoice.size, 0);

const { musicFrame } = currentLyric;
const song = { title: 'Example Song', rate: 1, position: 0, measured: 0, duration: 20 };
const pref = { lyrics: true, offset: 0 };
const verses = [[2, 'First verse'], [4, ''], [6, 'Next verse']];
assert.deepEqual(musicFrame(song, [], pref, 0), { singing: true, text: 'Example Song', isTitle: true, untilNext: Infinity });
assert.equal(musicFrame(song, verses, pref, 1000).text, 'Example Song');
assert.equal(musicFrame(song, verses, pref, 2000).text, 'First verse');
assert.equal(musicFrame(song, verses, pref, 4500).text, 'Example Song');
assert.equal(musicFrame(song, verses, pref, 4500).singing, true);
assert.equal(musicFrame({...song, rate: 0}, verses, pref, 4500).singing, false);
assert.equal(musicFrame(song, verses, {...pref, lyrics: false}, 3000).singing, true);
assert.equal(musicFrame(song, verses, {...pref, lyrics: false}, 3000).text, '');
assert.equal(musicFrame(null, [], pref, 0).text, '');

const netEaseExample = [
  {id:404543406,name:'九九八十一',artists:[{name:'洛天依Official'},{name:'乐正绫'}],duration:282488},
  {id:409649830,name:'九九八十一（翻自 乐正绫 / 洛天依）',artists:[{name:'双笙（陈元汐）'},{name:'南久'},{name:'易言'},{name:'樊棋'}],duration:287294},
  {id:1358911379,name:'九九八十一 (Live)',artists:[{name:'易言'}],duration:91021}
];
assert.equal(selectNetEaseTrack(netEaseExample,{title:'九九八十一',artist:'乐正绫',duration:282.488}),'404543406');
assert.equal(selectNetEaseTrack(netEaseExample,{title:'九九八十一',artist:'双笙',duration:287.294}),'409649830');
assert.equal(selectNetEaseTrack(netEaseExample,{title:'九九八十一',artist:'易言',duration:91.021}),null);

console.log('DeskPet 核心检查通过');

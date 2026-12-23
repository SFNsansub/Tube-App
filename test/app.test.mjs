import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { PAGE_SCRIPT } from '../src/pageScript.js';
import { networkKind, sanitise, DEFAULTS } from '../src/quality.js';
import { isAllowed } from '../src/hosts.js';

// A simulated player. It shows the script's decisions, not how real YouTube behaves.
function setup(config, { levels = ['hd1080', 'hd720', 'large', 'medium', 'small', 'tiny', 'auto'], obey = true } = {}) {
  const messages = [], calls = [];
  const video = { currentTime: 1, paused: false, ended: false, videoWidth: 256, videoHeight: 144, end: 5,
    get buffered() { return { length: 1, end: () => this.end }; },
    pause() { this.paused = true; }, play() { calls.push(['play']); this.paused = false; },
    webkitPresentationMode: 'inline',
    webkitSupportsPresentationMode: () => true,
    webkitSetPresentationMode(mode) { calls.push(['presentation', mode]); this.webkitPresentationMode = mode; } };
  let quality = 'large', id = 'abc';
  const player = {
    classList: { contains: () => false }, querySelector: () => video,
    getVideoData: () => ({ video_id: id }), getAvailableQualityLevels: () => levels,
    getPlaybackQuality: () => quality,
    setPlaybackQualityRange: (q) => { calls.push(['range', q]); if (obey) quality = q; },
    seekTo: (t) => calls.push(['seek', t]), playVideo: () => calls.push(['play']),
    loadVideoById: (v, t) => calls.push(['load', v, t]),
  };
  let now = 0;
  const window = { __tubeConfig: { online: true, override: null, ...config },
    ReactNativeWebView: { postMessage: (m) => messages.push(JSON.parse(m)) } };
  vm.runInNewContext(PAGE_SCRIPT, { window, location: { hostname: 'm.youtube.com' },
    document: { hidden: false, getElementById: () => player, querySelector: () => video },
    localStorage: { setItem() {} }, Date: { now: () => now }, setInterval() {}, setTimeout() {} });
  const run = (seconds, playing = false) => {
    for (let i = 0; i < seconds * 2; i++) {
      now += 500;
      if (playing && !video.paused) { video.currentTime += 0.5; video.end += 0.5; }
      window.__tube.tick();
    }
  };
  return { run, video, calls, messages, window, setVideo: (v) => { id = v; }, quality: () => quality,
    count: (k) => calls.filter((c) => c[0] === k).length,
    status: () => messages.filter((m) => m.type === 'status').at(-1) };
}
const mobile = { network: 'cellular', target: 'tiny' };
const wifi = { network: 'wifi', target: 'hd1080' };

test('applies 144p on mobile data and 1080p on Wi-Fi', () => {
  for (const [cfg, q] of [[mobile, 'tiny'], [wifi, 'hd1080']]) {
    const t = setup(cfg); t.run(3, true);
    assert.equal(t.quality(), q);
  }
});
test('uses the next level down when 1080p is not offered', () => {
  const t = setup(wifi, { levels: ['hd720', 'large', 'tiny'] }); t.run(3, true);
  assert.equal(t.quality(), 'hd720');
});
test('manual choice applies to that video only', () => {
  const t = setup({ ...mobile, override: { videoId: 'abc', quality: 'medium' } });
  t.run(3, true); assert.equal(t.quality(), 'medium');
  t.setVideo('next'); t.run(3, true); assert.equal(t.quality(), 'tiny');
});
test('switching to mobile data lowers the quality', () => {
  const t = setup(wifi); t.run(3, true);
  t.window.__tube.configure({ ...mobile, online: true, override: null }); t.run(3, true);
  assert.equal(t.quality(), 'tiny');
});
test('data guard pauses once if the player ignores the request', () => {
  const t = setup(mobile, { obey: false }); t.run(30, true);
  assert.equal(t.video.paused, true);
  assert.equal(t.messages.filter((m) => m.type === 'guard').length, 1);
  assert.equal(t.count('range'), 5);
  t.window.__tube.allow(); t.run(20, true);
  assert.equal(t.video.paused, false);
});
test('a stall gets one nudge and one stream reload, then keeps position', () => {
  const t = setup(mobile); t.run(3, true);
  const at = t.video.currentTime;
  t.run(25);
  assert.equal(t.count('seek'), 1);
  assert.deepEqual(t.calls.find((c) => c[0] === 'load'), ['load', 'abc', at]);
  t.run(60);
  assert.equal(t.count('load'), 1);
  assert.equal(t.status().failed, true);
});
test('automatic reloads are capped at two per video', () => {
  const t = setup(mobile); t.run(3, true);
  for (let i = 0; i < 5; i++) { t.run(25); t.run(2, true); }
  assert.equal(t.count('load'), 2);
});
test('app background enters PiP and foreground returns to inline', () => {
  const t = setup(mobile); t.run(3, true);
  t.window.__tube.background(true);
  assert.deepEqual(t.calls.find((c) => c[0] === 'presentation'), ['presentation', 'picture-in-picture']);
  t.window.__tube.background(false);
  assert.deepEqual(t.calls.filter((c) => c[0] === 'presentation').at(-1), ['presentation', 'inline']);
});
test('background macro starts playback and keeps PiP active', () => {
  const t = setup(mobile);
  t.video.paused = true;
  t.window.__tube.macro();
  assert.equal(t.video.paused, false);
  assert.deepEqual(t.calls.find((c) => c[0] === 'presentation'), ['presentation', 'picture-in-picture']);
  t.run(2);
  assert.equal(t.video.paused, false);
});
test('no recovery while paused, offline, or still downloading', () => {
  const paused = setup(mobile); paused.run(3, true); paused.video.paused = true; paused.run(60);
  const offline = setup({ ...mobile, online: false }); offline.run(60);
  const slow = setup(mobile);
  for (let i = 0; i < 120; i++) { slow.video.end += 0.1; slow.run(0.5); }
  for (const t of [paused, offline, slow]) assert.equal(t.count('load') + t.count('seek'), 0);
});
test('unclear or metered connections count as mobile data', () => {
  assert.equal(networkKind({ type: 'wifi', details: { isConnectionExpensive: false } }), 'wifi');
  assert.equal(networkKind({ type: 'wifi', details: { isConnectionExpensive: true } }), 'cellular');
  for (const type of ['cellular', 'vpn', 'other', 'unknown']) assert.equal(networkKind({ type }), 'cellular');
});
test('bad saved settings fall back to the defaults', () => {
  assert.deepEqual(sanitise(null), DEFAULTS);
  assert.deepEqual(sanitise({ wifi: 'hd720', cellular: 'nonsense' }), { wifi: 'hd720', cellular: 'tiny' });
});
test('only YouTube and its consent and sign-in pages load', () => {
  assert.ok(isAllowed('https://m.youtube.com/watch?v=x'));
  assert.ok(isAllowed('https://consent.youtube.com/'));
  assert.ok(isAllowed('https://consent.google.com/'));
  assert.ok(isAllowed('https://accounts.google.com/signin'));
  for (const u of ['https://example.com', 'https://youtube.com.evil.test/', 'https://youtube.com@evil.test/', 'youtube://x'])
    assert.equal(isAllowed(u), false, u);
});

// Runs inside m.youtube.com. It uses the player's internal methods, which are
// undocumented and can change without notice. Everything is feature-detected,
// and what is actually playing is reported back to the app.
export const PAGE_SCRIPT = `
(function () {
  if (window.__tube || !/(^|\\.)youtube\\.com$/.test(location.hostname)) return;

  // Hide only player-ad overlay chrome, never the player or an unskippable ad.
  // This does not remove YouTube video ads and does not claim to bypass ad serving.
  try {
    var style = document.createElement('style');
    style.textContent = '.ytp-ad-module,.ytp-ad-overlay-container,.ytp-ad-message-overlay{display:none!important}';
    (document.head || document.documentElement).appendChild(style);
  } catch (e) {}

  var RANK = ['tiny', 'small', 'medium', 'large', 'hd720', 'hd1080', 'hd1440', 'hd2160', 'highres'];
  var HEIGHT = { tiny: 144, small: 240, medium: 360, large: 480, hd720: 720, hd1080: 1080 };
  var TICK = 500, NUDGE_MS = 8000, RELOAD_MS = 20000, FAIL_MS = 35000, MAX_RELOADS = 2;

  var cfg = window.__tubeConfig || { network: 'cellular', target: 'tiny', online: true, override: null };
  var s = fresh(null), lastSent = '';

  function fresh(id) {
    return { id: id, applied: 0, lastApply: -1e9, stall: 0, nudged: false, reloaded: false,
             reloads: 0, failed: false, lastTime: -1, lastBuffer: -1, over: 0, guarded: false, allow: false, resume: 0 };
  }
  function post(m) {
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(m));
  }
  function player() { return document.getElementById('movie_player'); }
  function videoEl(p) { return (p && p.querySelector('video')) || document.querySelector('video'); }
  function videoId(p) {
    try { return p.getVideoData().video_id || null; } catch (e) { return null; }
  }
  function wanted() {
    var o = cfg.override;
    return o && o.videoId === s.id ? o.quality : cfg.target;
  }
  // Highest available level not above the target; otherwise the lowest available.
  function pick(levels, target) {
    var real = levels.filter(function (l) { return RANK.indexOf(l) >= 0; })
      .sort(function (a, b) { return RANK.indexOf(a) - RANK.indexOf(b); });
    var under = real.filter(function (l) { return RANK.indexOf(l) <= RANK.indexOf(target); });
    return under.length ? under[under.length - 1] : real[0] || null;
  }
  // Ask YouTube's own player to start at the target, before it fetches anything.
  function seedPreference() {
    try {
      var h = HEIGHT[cfg.target], now = Date.now();
      localStorage.setItem('yt-player-quality', JSON.stringify({
        data: JSON.stringify({ quality: h, previousQuality: h }),
        creation: now, expiration: now + 2592000000 }));
    } catch (e) {}
  }
  function bufferEnd(v) {
    var b = v.buffered;
    return b && b.length ? b.end(b.length - 1) : 0;
  }
  function reloadStream(p, v) {
    if (typeof p.loadVideoById !== 'function' || !s.id) return false;
    p.loadVideoById(s.id, v.currentTime || s.resume);
    s.applied = 0; s.lastApply = -1e9;
    return true;
  }

  var videoKeepAlive = false;
  function keepPlaying(v) {
    if (!v || v.ended || v.paused === false) return;
    try {
      var promise = v.play();
      if (promise && promise.catch) promise.catch(function () {});
    } catch (e) {}
  }

  if (document.addEventListener) {
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        var v = videoEl(player());
        keepPlaying(v);
      }
    });
  }

  function tick() {
    var p = player(), v = videoEl(p);
    if (!p || !v) { send({ type: 'status', videoId: null }); return; }
    if (videoKeepAlive) keepPlaying(v);
    var id = videoId(p);
    if (id !== s.id) s = fresh(id);
    var ad = !!(p.classList && p.classList.contains('ad-showing'));
    var levels = [];
    try { levels = p.getAvailableQualityLevels() || []; } catch (e) {}
    var supported = typeof p.setPlaybackQualityRange === 'function';
    var target = wanted();
    var choice = pick(levels, target);
    var current = null;
    try { current = p.getPlaybackQuality(); } catch (e) {}

    if (!ad && supported && !levels.length) {
      // Levels not known yet: cap early so the first segments are not fetched on Auto.
      p.setPlaybackQualityRange(target, target);
    } else if (!ad && supported && choice && current !== choice && s.applied < 5) {
      var now = Date.now();
      if (now - s.lastApply >= 2000) {
        s.lastApply = now; s.applied++;
        p.setPlaybackQualityRange(choice, choice);
      }
    } else if (current === choice) {
      s.applied = 0;
    }

    // Data guard: on mobile data, pause once if a higher quality than requested keeps playing.
    var tooHigh = !ad && cfg.network === 'cellular' && !v.paused && choice &&
      (RANK.indexOf(current) > RANK.indexOf(choice) ||
       Math.min(v.videoWidth, v.videoHeight) > HEIGHT[choice] * 1.5);
    s.over = tooHigh ? s.over + TICK : 0;
    if (s.over >= 8000 && !s.guarded && !s.allow) {
      s.guarded = true; v.pause(); post({ type: 'guard', quality: current });
    }

    // Stall = should be playing, but neither the position nor the buffer moves.
    var time = v.currentTime, buf = bufferEnd(v);
    if (!ad && !v.paused && time > 0 && time !== s.lastTime) s.resume = time;
    var moving = time !== s.lastTime || buf > s.lastBuffer;
    var buffering = !v.paused && !v.ended && !document.hidden && time === s.lastTime;
    s.lastTime = time; s.lastBuffer = buf;
    if (!buffering || moving || ad || !cfg.online) {
      s.stall = 0; s.nudged = false; s.reloaded = false;
      if (!buffering) s.failed = false;
    } else {
      s.stall += TICK;
      if (s.stall >= NUDGE_MS && !s.nudged) {
        s.nudged = true;
        try { p.seekTo(time, true); p.playVideo(); } catch (e) {}
      }
      if (s.stall >= RELOAD_MS && !s.reloaded && s.reloads < MAX_RELOADS) {
        s.reloaded = true;
        if (reloadStream(p, v)) s.reloads++;
      }
      if (s.stall >= FAIL_MS) s.failed = true;
    }

    send({ type: 'status', videoId: id, position: Math.floor(time || 0), ad: ad,
      levels: levels.filter(function (l) { return RANK.indexOf(l) >= 0; }),
      requested: target, chosen: choice, current: current, supported: supported,
      width: v.videoWidth || 0, height: v.videoHeight || 0,
      buffering: buffering, failed: s.failed });
  }
  function send(m) {
    var j = JSON.stringify(m);
    if (j !== lastSent) { lastSent = j; post(m); }
  }

  window.__tube = {
    tick: tick,
    configure: function (next) {
      var changed = next.target !== cfg.target || next.network !== cfg.network ||
        JSON.stringify(next.override) !== JSON.stringify(cfg.override);
      cfg = next;
      if (changed) { s.applied = 0; s.lastApply = -1e9; s.over = 0; s.guarded = false; s.allow = false; seedPreference(); }
      lastSent = '';
    },
    retry: function () {
      var p = player(), v = videoEl(p);
      s.stall = 0; s.failed = false; s.reloads = 0;
      if (!p || !v || !reloadStream(p, v)) location.reload();
    },
    allow: function () {
      s.allow = true;
      var v = videoEl(player()); if (v) v.play();
    },
    background: function (active) {
      var v = videoEl(player()), mode = 'picture-in-picture';
      if (!v) return;
      if (!active) {
        videoKeepAlive = false;
        if (v.webkitSupportsPresentationMode && v.webkitPresentationMode === mode)
          v.webkitSetPresentationMode('inline');
        return;
      }
      videoKeepAlive = true;
      try { if (v.paused) v.play(); } catch (e) {}
      if (!v.webkitSupportsPresentationMode || !v.webkitSupportsPresentationMode(mode)) return;
      if (v.webkitPresentationMode !== mode) v.webkitSetPresentationMode(mode);
    },
    macro: function () {
      var v = videoEl(player());
      if (!v) return post({ type: 'pip', message: 'Open a video first.' });
      keepPlaying(v);
      this.background(true);
      setTimeout(function () {
        keepPlaying(v);
        if (v.webkitPresentationMode !== 'picture-in-picture')
          window.__tube.background(true);
      }, 300);
    },
    pip: function () {
      var v = videoEl(player()), mode = 'picture-in-picture';
      if (!v) return post({ type: 'pip', message: 'Open a video first.' });
      if (!v.webkitSupportsPresentationMode || !v.webkitSupportsPresentationMode(mode))
        return post({ type: 'pip', message: 'This video does not offer picture-in-picture here.' });
      v.webkitSetPresentationMode(v.webkitPresentationMode === mode ? 'inline' : mode);
      var before = v.webkitPresentationMode;
      setTimeout(function () {
        if (v.webkitPresentationMode === before && before !== mode)
          post({ type: 'pip', message: 'iOS refused. Go full screen, then use the PiP button there.' });
      }, 1200);
    }
  };

  seedPreference();
  setInterval(tick, TICK);
})();
true;
`;

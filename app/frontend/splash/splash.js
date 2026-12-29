/* The launch screen: what to show, when to leave and what to do when the app does not arrive.
   Settings come from the copy saved at the previous launch, so nothing here waits for the network. */
(function () {
  var LAUNCH_MS = 1150, SLOW_MS = 1600, STUCK_MS = 12000, PREVIEW_MS = 5000;
  /** A season without its own picture yet stands on the winter station unless the owner uploads one. */
  var THEMES = {
    winter: { image: '/splash/winter-v1.webp', small: '/splash/winter-s-v1.webp', glow: '/splash/winter-glow-v1.webp', snow: true },
    spring: { snow: false }, summer: { snow: false }, autumn: { snow: false },
    newyear: { snow: true }, nauryz: { snow: false }, cityday: { snow: false }, railway: { snow: true },
  };
  var root = document.documentElement, box = document.getElementById('splash');
  var started = Date.now(), done = false, frame = 0;
  var pick = function (selector) { return box.querySelector(selector); };
  var read = function (store, key) { try { return store.getItem(key); } catch (e) { return null; } };
  var json = function (raw) { try { return JSON.parse(raw) || {}; } catch (e) { return {}; } };

  var saved = json(read(localStorage, 's24_seasonal'));
  var kz = read(localStorage, 'app_lang') === 'kz';
  var preview = /[?&]splash=1/.test(location.search);
  var standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true || !!window.Capacitor;
  var staff = /^\/(admin|partner|food\/courier|dam-alem|courier|kassa)/.test(location.pathname);
  var again = read(sessionStorage, 's24_splash_shown') === '1';
  try { sessionStorage.setItem('s24_splash_shown', '1'); } catch (e) { /* private mode: shown at every load */ }

  var today = new Date(started + 5 * 3600000).toISOString().slice(0, 10);
  var inPeriod = (!saved.splash_starts_at || saved.splash_starts_at <= today) && (!saved.splash_ends_at || today <= saved.splash_ends_at);
  var custom = inPeriod && saved.splash_theme ? saved : {};
  var theme = THEMES[custom.splash_theme] || THEMES.winter;
  var plain = !preview && (again || staff || saved.splash_enabled === false);
  var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches || saved.splash_motion === false;

  function scene() {
    var own = json(read(localStorage, 's24_splash_image'));
    var pan = pick('.sp-pan'), glow = pick('.sp-glow'), ownImage = custom.splash_image && own.url === custom.splash_image;
    pan.onload = function () { pick('.sp-scene').classList.add('is-ready'); };
    // Lamps and windows are drawn for the station picture only.
    if (ownImage) { box.querySelectorAll('.sp-window').forEach(function (w) { w.remove(); }); glow.remove(); pan.style.objectFit = 'cover'; pan.src = own.data; return; }
    var art = theme.image ? theme : THEMES.winter;
    glow.src = art.glow;
    pan.src = innerWidth * (devicePixelRatio || 1) > 900 ? art.image : art.small;
  }

  function slogan() {
    box.classList.toggle('is-kz', kz);
    var text = custom[kz ? 'splash_slogan_kz' : 'splash_slogan_ru'];
    if (text) { var p = pick('.sp-slogan'); p.textContent = text; p.classList.add('is-text'); }
  }

  /** Few flakes of three depths, thirty frames a second: no load for a weak phone. */
  function snow() {
    var canvas = pick('.sp-snow'), g = canvas.getContext('2d'), ratio = Math.min(devicePixelRatio || 1, 2);
    var w = innerWidth, h = innerHeight, last = 0, flakes = [];
    canvas.width = w * ratio; canvas.height = h * ratio; g.scale(ratio, ratio); g.fillStyle = '#dcecff';
    for (var i = 0; i < 46; i++) {
      var depth = Math.random();
      flakes.push({ x: Math.random() * w, y: Math.random() * h, r: .6 + depth * 1.6, speed: 16 + depth * 38, sway: 5 + depth * 12, phase: Math.random() * 6.3, alpha: .25 + depth * .5 });
    }
    var draw = function (now) {
      frame = requestAnimationFrame(draw);
      if (now - last < 32) return;
      var dt = Math.min(.05, (now - last) / 1000); last = now;
      g.clearRect(0, 0, w, h);
      flakes.forEach(function (f) {
        f.y += f.speed * dt; if (f.y > h + 4) { f.y = -4; f.x = Math.random() * w; }
        var middle = f.y > h * .33 && f.y < h * .57; // fainter behind the name
        g.globalAlpha = middle ? f.alpha * .35 : f.alpha;
        g.beginPath(); g.arc(f.x + Math.sin(now / 1100 + f.phase) * f.sway, f.y, f.r, 0, 6.3); g.fill();
      });
    };
    frame = requestAnimationFrame(draw);
  }

  function leave() {
    if (done) return;
    done = true;
    box.classList.add('is-leaving');
    root.classList.remove('sp-on');
    setTimeout(function () { cancelAnimationFrame(frame); box.remove(); }, plain ? 130 : 310);
  }

  function help(offline) {
    if (done) return;
    var panel = pick('.sp-help');
    panel.querySelector('p').textContent = offline
      ? (kz ? 'Интернет байланысы жоқ' : 'Нет подключения к интернету')
      : (kz ? 'Жүктелу ұзаққа созылды. Интернетті тексеріңіз' : 'Загрузка затянулась. Проверьте интернет');
    var button = panel.querySelector('button');
    button.textContent = kz ? 'Қайталау' : 'Повторить';
    button.onclick = function () { location.reload(); };
    box.classList.remove('is-plain');
    panel.hidden = false;
  }

  window.__s24Splash = {
    /** The first page is on the screen: go now, or as soon as the launch animation has played. */
    ready: function () { setTimeout(leave, plain ? 0 : Math.max(0, (preview ? PREVIEW_MS : standalone ? LAUNCH_MS : 0) - (Date.now() - started))); },
    /** The app's own code did not load. */
    failed: function () { help(!navigator.onLine); },
  };

  root.classList.add('sp-on');
  box.classList.toggle('is-plain', plain);
  box.classList.toggle('is-still', still);
  if (!plain) { slogan(); scene(); if (!still && theme.snow) snow(); }
  setTimeout(function () { box.classList.add('is-slow'); }, SLOW_MS);
  setTimeout(function () { help(!navigator.onLine); }, STUCK_MS);
})();

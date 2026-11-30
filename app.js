/* How many metres of wire are on the coil? · CurrentLab virtual lab 10.4 */
(function () {
  'use strict';

  // ---------- Data (from the Excel sheet) ----------
  var MAT = {
    cu: { name: 'copper', rho: 1.7e-8, D: 8600, alpha: 0.0043, grad: 'url(#g-cu)', rhoTxt: '1.7·10⁻⁸ Ω·m', aTxt: '0.0043 K⁻¹' },
    al: { name: 'aluminium', rho: 2.8e-8, D: 2700, alpha: 0.0042, grad: 'url(#g-al)', rhoTxt: '2.8·10⁻⁸ Ω·m', aTxt: '0.0042 K⁻¹' }
  };
  var COILS = [
    { n: 1, mat: 'cu', R: 10.8, m: 3.41 },
    { n: 2, mat: 'cu', R: 17.3, m: 0.338 },
    { n: 3, mat: 'cu', R: 33.8, m: 4.32 },
    { n: 4, mat: 'al', R: 7.43, m: 0.916 },
    { n: 5, mat: 'al', R: 14.9, m: 0.115 }
  ];
  COILS.forEach(function (c) {
    var M = MAT[c.mat];
    c.l = Math.sqrt(c.R * c.m / (M.rho * M.D));
    c.d = Math.sqrt(4 * c.m / (Math.PI * M.D * c.l)) * 1000; // mm
    c.size = 0.62 + 0.38 * Math.sqrt(c.m / 4.32);
  });
  var TOL = 2; // %
  var MAXROWS = 12;

  // ---------- State ----------
  var S = {
    active: null,      // number of the selected coil
    loc: 'shelf',      // 'bench' | 'scale'
    U: 0,
    closed: false,
    range: 1,
    temp: 20,
    noiseI: 1, noiseV: 1, noiseM: 1,
    journal: {}, mass: {}, solved: {},
    everClosed: false,
    sound: true
  };
  var KEY = 'current-lab-v2';
  try {
    var saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved) {
      S.journal = saved.journal || {}; S.mass = saved.mass || {}; S.solved = saved.solved || {};
      S.sound = saved.sound !== false;
    }
  } catch (e) { /* storage unavailable */ }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ journal: S.journal, mass: S.mass, solved: S.solved, sound: S.sound })); } catch (e) {}
  }

  // ---------- Helpers ----------
  var $ = function (id) { return document.getElementById(id); };
  var SVGNS = 'http://www.w3.org/2000/svg';
  function fmt(x, d) { return x.toFixed(d); }
  function gauss() { var u = 1 - Math.random(), v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  function jitter(k) { return 1 + Math.max(-2.5, Math.min(2.5, gauss())) * k; }
  function coil(n) { return COILS[n - 1]; }
  function parseNum(s) { s = String(s || '').trim().replace(/\s/g, '').replace(',', '.'); return s === '' ? NaN : Number(s); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  // ---------- Sound ----------
  var AC = null;
  function ctx() {
    if (!S.sound) return null;
    try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === 'suspended') AC.resume(); } catch (e) { AC = null; }
    return AC;
  }
  function noise(dur, freq, gain, q) {
    var a = ctx(); if (!a) return;
    var len = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    var src = a.createBufferSource(); src.buffer = buf;
    var f = a.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q || 1;
    var g = a.createGain(); g.gain.value = gain;
    src.connect(f); f.connect(g); g.connect(a.destination); src.start();
  }
  function tone(freq, dur, gain, when) {
    var a = ctx(); if (!a) return;
    var t = a.currentTime + (when || 0), o = a.createOscillator(), g = a.createGain();
    o.type = 'triangle'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  var sfx = {
    clack: function () { noise(0.08, 1800, 0.9, 2); noise(0.12, 400, 0.6, 1); },
    thunk: function () { noise(0.18, 220, 1.2, 0.8); },
    pencil: function () { noise(0.35, 5200, 0.25, 0.7); },
    stamp: function () { noise(0.2, 160, 1.4, 0.7); },
    ok: function () { tone(660, 0.25, 0.18); tone(990, 0.4, 0.15, 0.12); },
    bad: function () { tone(220, 0.35, 0.18); },
    tick: function () { noise(0.02, 3000, 0.25, 4); }
  };

  // ---------- Coil drawing ----------
  function spool(c, opts) {
    opts = opts || {};
    var M = MAT[c.mat];
    var step = Math.max(1.8, c.d * 2.6);
    var lines = '';
    for (var x = 16 + step; x < 134; x += step) lines += 'M' + x.toFixed(1) + ' 12V88';
    var s = '';
    if (opts.leads) {
      s += '<path d="M28 14 C24 0 18 -4 17 -10" stroke="' + (c.mat === 'cu' ? '#b87333' : '#bcc5cc') + '" stroke-width="2.4" fill="none"/>' +
           '<path d="M122 14 C126 0 132 -4 133 -10" stroke="' + (c.mat === 'cu' ? '#b87333' : '#bcc5cc') + '" stroke-width="2.4" fill="none"/>';
    }
    s += '<rect x="0" y="0" width="16" height="100" rx="3" fill="url(#g-bake)"/>' +
         '<rect x="134" y="0" width="16" height="100" rx="3" fill="url(#g-bake)"/>' +
         '<g class="winding"><rect x="16" y="12" width="118" height="76" fill="' + M.grad + '"/>' +
         '<path d="' + lines + '" stroke="rgba(30,15,5,.28)" stroke-width=".8"/>' +
         '<rect x="16" y="28" width="118" height="5" fill="rgba(255,255,255,.22)"/></g>' +
         '<rect x="3" y="4" width="3" height="92" rx="1.5" fill="rgba(255,255,255,.12)"/>' +
         '<rect x="137" y="4" width="3" height="92" rx="1.5" fill="rgba(255,255,255,.12)"/>';
    if (opts.leads) {
      s += '<circle cx="17" cy="-10" r="9" fill="url(#g-brass)"/><circle cx="17" cy="-10" r="3.5" fill="#1c1410"/>' +
           '<circle cx="133" cy="-10" r="9" fill="url(#g-brass)"/><circle cx="133" cy="-10" r="3.5" fill="#1c1410"/>';
    }
    if (opts.tag) {
      var sol = S.solved[c.n];
      s += '<path d="M8 6 C14 30 26 38 38 44" stroke="#5a4130" stroke-width="1.2" fill="none"/>' +
           '<g transform="rotate(-7 70 66)"><path d="M30 44 H108 L116 54 V84 H22 V54 Z" fill="#f4ead1" stroke="#8a7458" stroke-width="1"/>' +
           '<circle cx="38" cy="52" r="3" fill="#2a1c12" opacity=".6"/>';
      if (sol) {
        s += '<text x="70" y="66" text-anchor="middle" class="svg-tag">l ≈ ' + esc(sol.l) + ' m</text>' +
             '<text x="70" y="81" text-anchor="middle" class="svg-tag">d ≈ ' + esc(sol.d) + ' mm</text>';
      } else {
        s += '<text x="70" y="78" text-anchor="middle" class="svg-tag" style="font-size:30px;fill:#a8261c">?</text>';
      }
      s += '</g>';
    }
    return s;
  }

  // ---------- Shelf ----------
  function renderShelf() {
    var el = $('shelf'), html = '';
    COILS.forEach(function (c) {
      var out = S.active === c.n;
      var sc = c.size * 0.95, W = 150 * sc, H = 100 * sc;
      var tx = (150 - W) / 2 + 10, ty = 128 - H;
      var label = 'Coil #' + c.n + ', ' + MAT[c.mat].name + (S.solved[c.n] ? ', solved' : '') + (out ? (S.loc === 'scale' ? ', on the scales' : ', on the bench') : '');
      html += '<button type="button" class="coil-btn' + (out ? ' is-out' : '') + '" data-coil="' + c.n + '" aria-label="' + esc(label) + '" aria-pressed="' + out + '">' +
        '<span class="coil-name">#' + c.n + ' · ' + MAT[c.mat].name + '</span>' +
        '<svg viewBox="0 0 170 132" width="100%" height="132" aria-hidden="true">';
      if (out) {
        html += '<rect x="' + tx + '" y="' + ty + '" width="' + W + '" height="' + H + '" rx="6" fill="none" stroke="#e9d9b8" stroke-width="1.5" stroke-dasharray="5 5" opacity=".6"/>';
      } else {
        html += '<g transform="translate(' + tx + ' ' + ty + ') scale(' + sc + ')">' + spool(c, { tag: true }) + '</g>';
      }
      html += '</svg>' + (out ? '<span class="slot-label">' + (S.loc === 'scale' ? 'on the scales' : 'on the bench') + '</span>' : '') + '</button>';
    });
    el.innerHTML = html;
  }

  // ---------- Dials ----------
  function polar(cx, cy, r, deg) { var a = deg * Math.PI / 180; return [cx + r * Math.sin(a), cy - r * Math.cos(a)]; }
  function buildDial(g, max, major, minorN, dec) {
    var s = '', R = 100, cx = 80, cy = 128;
    var steps = Math.round(max / major) * minorN;
    s += '<path d="M' + polar(cx, cy, R, -50).join(' ') + ' A' + R + ' ' + R + ' 0 0 1 ' + polar(cx, cy, R, 50).join(' ') + '" fill="none" stroke="#2a1c12" stroke-width="1.4"/>';
    for (var i = 0; i <= steps; i++) {
      var v = max * i / steps, a = -50 + 100 * i / steps, isMaj = i % minorN === 0, isMid = !isMaj && minorN % 2 === 0 && i % (minorN / 2) === 0;
      var p1 = polar(cx, cy, R, a), p2 = polar(cx, cy, R - (isMaj ? 13 : isMid ? 9 : 6), a);
      s += '<line x1="' + p1[0].toFixed(1) + '" y1="' + p1[1].toFixed(1) + '" x2="' + p2[0].toFixed(1) + '" y2="' + p2[1].toFixed(1) + '" stroke="#2a1c12" stroke-width="' + (isMaj ? 1.6 : .9) + '"/>';
      if (isMaj) { var t = polar(cx, cy, R - 24, a); s += '<text x="' + t[0].toFixed(1) + '" y="' + (t[1] + 4).toFixed(1) + '" text-anchor="middle" class="svg-tick">' + (i === 0 ? '0' : fmt(v, dec)) + '</text>'; }
    }
    // red zone
    s += '<path d="M' + polar(cx, cy, R + 3, 44).join(' ') + ' A' + (R + 3) + ' ' + (R + 3) + ' 0 0 1 ' + polar(cx, cy, R + 3, 50).join(' ') + '" fill="none" stroke="#a8261c" stroke-width="3"/>';
    g.innerHTML = s;
  }
  function buildScaleDial() {
    var s = '', cx = 150, cy = 182, R = 62;
    for (var i = 0; i <= 50; i++) {
      var a = -150 + 300 * i / 50, maj = i % 10 === 0, mid = i % 5 === 0;
      var p1 = polar(cx, cy, R, a), p2 = polar(cx, cy, R - (maj ? 10 : mid ? 7 : 4), a);
      s += '<line x1="' + p1[0].toFixed(1) + '" y1="' + p1[1].toFixed(1) + '" x2="' + p2[0].toFixed(1) + '" y2="' + p2[1].toFixed(1) + '" stroke="#2a1c12" stroke-width="' + (maj ? 1.6 : .8) + '"/>';
      if (maj) { var t = polar(cx, cy, R - 19, a); s += '<text x="' + t[0].toFixed(1) + '" y="' + (t[1] + 4).toFixed(1) + '" text-anchor="middle" class="svg-tick" style="font-size:12px">' + (i / 10) + '</text>'; }
    }
    $('scaleTicks').innerHTML = s;
  }
  function buildKnobTicks() {
    var s = '', cx = 146, cy = 340;
    for (var v = 0; v <= 6; v++) {
      var a = -135 + 270 * v / 6, p1 = polar(cx, cy, 34, a), p2 = polar(cx, cy, 38, a), t = polar(cx, cy, 46, a);
      s += '<line x1="' + p1[0].toFixed(1) + '" y1="' + p1[1].toFixed(1) + '" x2="' + p2[0].toFixed(1) + '" y2="' + p2[1].toFixed(1) + '" stroke="#d9c7a4" stroke-width="1.4"/>' +
           '<text x="' + t[0].toFixed(1) + '" y="' + (t[1] + 3.5).toFixed(1) + '" text-anchor="middle" class="svg-knobtick">' + v + '</text>';
    }
    $('knobTicks').innerHTML = s;
  }
  function buildAmmDial() {
    if (S.range === 1) buildDial($('ammScale'), 1, 0.2, 4, 1);
    else buildDial($('ammScale'), 0.25, 0.05, 5, 2);
  }

  // ---------- Needles (animation) ----------
  var needles = {
    amm: { el: null, cx: 80, cy: 128, cur: -50, vel: 0, target: -50 },
    volt: { el: null, cx: 80, cy: 128, cur: -50, vel: 0, target: -50 },
    scale: { el: null, cx: 150, cy: 182, cur: -150, vel: 0, target: -150 }
  };
  var flowing = false;
  function animate() {
    Object.keys(needles).forEach(function (k) {
      var n = needles[k];
      n.vel += (n.target - n.cur) * 0.07;
      n.vel *= 0.8;
      n.cur += n.vel;
      var j = (flowing && k !== 'scale') ? (Math.random() - 0.5) * 0.35 : 0;
      n.el.setAttribute('transform', 'rotate(' + (n.cur + j).toFixed(2) + ' ' + n.cx + ' ' + n.cy + ')');
    });
    requestAnimationFrame(animate);
  }

  // ---------- Physics ----------
  function Rt(c) { return c.R * (1 + MAT[c.mat].alpha * (S.temp - 20)); }
  function reading() {
    var c = S.active ? coil(S.active) : null;
    var connected = !!c && S.loc === 'bench';
    var I = 0, V = 0;
    if (S.closed) {
      if (connected) { I = S.U / Rt(c) * S.noiseI; V = S.U * S.noiseV; }
      else { I = 0; V = S.U * S.noiseV; }
    }
    var dec = S.range === 1 ? 3 : 4;
    var Ir = Number(I.toFixed(dec)), Vr = Number(V.toFixed(2));
    return { I: Ir, V: Vr, dec: dec, over: Ir > S.range * 1.001, connected: connected };
  }
  function freshNoise() { S.noiseI = jitter(0.004); S.noiseV = jitter(0.0015); }

  // ---------- Rendering ----------
  function renderBench() {
    var g = $('benchCoil'), c = S.active ? coil(S.active) : null;
    if (c && S.loc === 'bench') {
      g.innerHTML = '<g transform="translate(765 320)" filter="url(#f-shadow)" class="' + (S.temp === 80 ? 'coil-hot' : '') + '">' + spool(c, { leads: true }) + '</g>';
    } else {
      g.innerHTML = '<rect x="765" y="320" width="150" height="100" rx="6" fill="rgba(42,28,18,.08)" stroke="#3b2410" stroke-width="1.5" stroke-dasharray="6 6"/>' +
        '<text x="840" y="375" text-anchor="middle" class="svg-label" fill="#3b2410">' + (c ? 'COIL IS ON THE SCALES' : 'NO COIL') + '</text>' +
        clip(782, 310) + clip(898, 310);
    }
  }
  function clip(x, y) {
    return '<g transform="translate(' + x + ' ' + y + ')"><path d="M-6 0 L-4 16 L4 16 L6 0 Z" fill="#4b4b4b" stroke="#1c1410"/><path d="M-4 16 L-5 24 M4 16 L5 24" stroke="#777" stroke-width="2"/></g>';
  }
  function renderScale() {
    var g = $('scaleCoil'), c = S.active ? coil(S.active) : null;
    if (c && S.loc === 'scale') {
      var sc = c.size * 0.85, W = 150 * sc, H = 100 * sc;
      g.innerHTML = '<g transform="translate(' + (150 - W / 2) + ' ' + (60 - H) + ') scale(' + sc + ')" filter="url(#f-shadow)">' + spool(c, {}) + '</g>';
    } else g.innerHTML = '';
  }

  function update() {
    var r = reading(), c = S.active ? coil(S.active) : null;

    // needles
    var ammMax = S.range;
    needles.amm.target = r.over ? 56 : -50 + 100 * Math.min(r.I / ammMax, 1.03);
    needles.volt.target = -50 + 100 * Math.min(r.V / 6, 1.03);
    var mShown = (c && S.loc === 'scale') ? Number((c.m * S.noiseM).toFixed(3)) : 0;
    needles.scale.target = -150 + 300 * Math.min(mShown / 5, 1.02);

    var ap = $('ammPlate');
    if (r.over) { ap.textContent = 'OVERLOAD!'; ap.classList.add('is-bad'); }
    else { ap.textContent = fmt(r.I, r.dec) + ' A'; ap.classList.remove('is-bad'); }
    $('voltPlate').textContent = fmt(r.V, 2) + ' V';
    $('scalePlate').textContent = fmt(mShown, 3) + ' kg';

    // current flow
    flowing = S.closed && r.connected && r.I > 0;
    var fl = $('flow');
    fl.classList.toggle('is-on', flowing);
    fl.style.setProperty('--flow-dur', Math.max(0.25, 1.6 - r.I * 2.2).toFixed(2) + 's');
    $('lamp').setAttribute('fill', S.closed ? 'url(#g-lamp-on)' : '#4a1a12');

    // knob, switch
    $('knobPointer').setAttribute('transform', 'rotate(' + (-135 + 270 * S.U / 6).toFixed(1) + ' 146 340)');
    $('knob').setAttribute('aria-valuenow', S.U.toFixed(1));
    $('knob').setAttribute('aria-valuetext', fmt(S.U, 1) + ' volts');
    $('uRange').value = S.U;
    $('uOut').textContent = fmt(S.U, 1) + ' V';
    $('blade').setAttribute('transform', S.closed ? 'rotate(0 300 186)' : 'rotate(-58 300 186)');
    $('switch').setAttribute('aria-checked', String(S.closed));
    var bs = $('btnSwitch'); bs.setAttribute('aria-pressed', String(S.closed)); bs.textContent = S.closed ? 'Closed' : 'Open';

    // buttons
    $('btnScale').disabled = !c;
    $('btnScale').textContent = S.loc === 'scale' ? 'Back to bench' : 'Put on scales';
    $('btnMass').disabled = !(c && S.loc === 'scale');
    $('btnRecord').disabled = !(r.connected && S.closed && S.U > 0 && !r.over);

    // message
    var msg = '', warn = false;
    if (!c) msg = 'Pick a coil from the shelf and it will be placed on the workbench.';
    else if (S.loc === 'scale') msg = 'The coil is on the scales, so the circuit is broken. Put it back on the bench to measure.';
    else if (!S.closed) msg = 'Close the switch: click the knife switch or the “Switch” button.';
    else if (r.over) { msg = 'The current is off the ammeter’s scale! Switch to the 1 A range or turn the voltage down.'; warn = true; }
    else if (S.U === 0) msg = 'Turn the knob to apply a voltage.';
    else msg = 'Read the meters and press “Log reading”. Then change the voltage and measure again.';
    var bm = $('benchMsg'); bm.textContent = msg; bm.classList.toggle('is-warn', warn);
    $('benchNote').textContent = c ? ('Coil #' + c.n + ' · ' + MAT[c.mat].name + (S.temp === 80 ? ' · 80 °C' : '')) : 'Pick a coil from the shelf';

    // material
    if (c) {
      var M = MAT[c.mat];
      $('matName').textContent = M.name; $('matRho').textContent = M.rhoTxt;
      $('matD').textContent = M.D + ' kg/m³'; $('matA').textContent = M.aTxt;
    } else { ['matName', 'matRho', 'matD', 'matA'].forEach(function (id) { $(id).textContent = '—'; }); }

    // thermometer
    var th = $('thermo');
    if (S.temp === 80) { th.setAttribute('y', '22'); th.setAttribute('height', '76'); }
    else { th.setAttribute('y', '64'); th.setAttribute('height', '34'); }

    renderJournal();
    renderSteps();
    $('solvedCount').textContent = Object.keys(S.solved).length + ' / 5';
    $('ckCoil').textContent = c ? 'Coil #' + c.n + ' · ' + MAT[c.mat].name : 'Coil #—';
  }

  function renderJournal() {
    var c = S.active, rows = c ? (S.journal[c] || []) : [];
    $('jrCoil').textContent = c ? ('coil #' + c + ' · ' + MAT[coil(c).mat].name) : 'no coil selected';
    var ol = $('jrRows');
    if (!c) { ol.innerHTML = '<li class="empty">Pick a coil first…</li>'; }
    else if (!rows.length) { ol.innerHTML = '<li class="empty">No entries yet…</li>'; }
    else {
      var html = '';
      rows.forEach(function (r, i) {
        html += '<li' + (i === rows.length - 1 && r.fresh ? '' : ' style="animation:none"') + '><span>' + (i + 1) + ')</span><span>' + fmt(r.U, 2) + '</span><span>' + fmt(r.I, r.dec || 3) + '</span><span class="t">' + (r.T === 80 ? '80°' : '') + '</span></li>';
        r.fresh = false;
      });
      ol.innerHTML = html;
    }
    var m = c ? S.mass[c] : null;
    $('jrMass').textContent = 'm = ' + (m != null ? fmt(m, 3) : '…') + ' kg';
  }

  function renderSteps() {
    var c = S.active;
    var done = [
      !!c,
      !!c && S.everClosed,
      !!c && (S.journal[c] || []).length >= 5,
      !!c && S.mass[c] != null,
      !!c && !!S.solved[c]
    ];
    var now = done.indexOf(false);
    document.querySelectorAll('#steps li').forEach(function (li, i) {
      li.classList.toggle('is-done', done[i]);
      li.classList.toggle('is-now', i === now);
    });
  }

  // ---------- Actions ----------
  function pick(n) {
    if (S.active === n) {
      if (S.loc === 'scale') { S.loc = 'bench'; sfx.thunk(); }
      update(); return;
    }
    S.active = n; S.loc = 'bench'; S.everClosed = S.closed;
    freshNoise(); sfx.thunk();
    $('inL').value = ''; $('inD').value = ''; resetStamp();
    var sol = S.solved[n]; if (sol) { $('inL').value = sol.l; $('inD').value = sol.d; showStamp(true, true); }
    renderShelf(); renderBench(); renderScale(); update();
  }
  function setU(v) {
    v = Math.max(0, Math.min(6, Math.round(v * 10) / 10));
    if (v === S.U) return;
    S.U = v; freshNoise(); update();
  }
  function toggleSwitch() {
    S.closed = !S.closed; if (S.closed && S.active) S.everClosed = true;
    freshNoise(); sfx.clack(); update();
  }
  function record() {
    var r = reading(); if ($('btnRecord').disabled) return;
    var list = S.journal[S.active] = S.journal[S.active] || [];
    if (list.length >= MAXROWS) { toast('The logbook is full (' + MAXROWS + ' lines). Delete the last line to log again.'); return; }
    list.push({ U: r.V, I: r.I, dec: r.dec, T: S.temp, fresh: true });
    save(); sfx.pencil(); update();
  }
  function toggleScale() {
    if (!S.active) return;
    S.loc = S.loc === 'scale' ? 'bench' : 'scale';
    S.noiseM = jitter(0.0015); freshNoise(); sfx.thunk();
    renderShelf(); renderBench(); renderScale(); update();
  }
  function recordMass() {
    if (!(S.active && S.loc === 'scale')) return;
    S.mass[S.active] = Number((coil(S.active).m * S.noiseM).toFixed(3));
    save(); sfx.pencil(); update(); toast('Mass logged.');
  }
  function undo() {
    var list = S.active ? S.journal[S.active] : null;
    if (!list || !list.length) return;
    list.pop(); save(); update();
  }
  function copyTSV() {
    if (!S.active) { toast('Pick a coil first.'); return; }
    var c = coil(S.active), M = MAT[c.mat], rows = S.journal[c.n] || [];
    var t = 'Coil #' + c.n + '\t' + M.name + '\n' +
      'ρ, Ω·m\t' + String(M.rho) + '\n' +
      'D, kg/m³\t' + M.D + '\n' +
      'm, kg\t' + (S.mass[c.n] != null ? fmt(S.mass[c.n], 3) : '') + '\n\n' +
      '#\tU, V\tI, A\tt, °C\n';
    rows.forEach(function (r, i) { t += (i + 1) + '\t' + fmt(r.U, 2) + '\t' + fmt(r.I, r.dec || 3) + '\t' + r.T + '\n'; });
    var done = function () { toast('Copied. Paste it into Excel (Ctrl+V).'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(t).then(done, function () { fallbackCopy(t); done(); });
    } else { fallbackCopy(t); done(); }
  }
  function fallbackCopy(t) {
    var ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e) {} document.body.removeChild(ta);
  }

  // answer check
  function resetStamp() { var s = $('stamp'); s.className = 'stamp'; s.textContent = ''; $('ckFb').textContent = ''; }
  function showStamp(ok, quiet) {
    var s = $('stamp'); s.className = 'stamp'; void s.offsetWidth;
    s.textContent = ok ? 'Correct' : 'Try again';
    s.className = 'stamp show ' + (ok ? 'is-ok' : 'is-bad');
    if (!quiet) { sfx.stamp(); setTimeout(ok ? sfx.ok : sfx.bad, 120); }
  }
  function check(e) {
    e.preventDefault();
    if (!S.active) { toast('Pick a coil first.'); return; }
    var c = coil(S.active), L = parseNum($('inL').value), D = parseNum($('inD').value);
    if (!(L > 0) || !(D > 0)) { $('ckFb').textContent = 'Fill in both fields with numbers (for example 123.4).'; resetStampOnly(); return; }
    var eL = Math.abs(L - c.l) / c.l * 100, eD = Math.abs(D - c.d) / c.d * 100;
    var okL = eL <= TOL, okD = eD <= TOL, fb = '';
    if (okL && okD) {
      S.solved[c.n] = { l: fmt(L, 1), d: fmt(D, 2) }; save();
      fb = 'The new label is on the coil. Take the next one!';
      renderShelf();
    } else {
      delete S.solved[c.n]; save();
      if (!okL && !okD) fb = 'Neither l nor d matches.';
      else if (!okL) fb = 'The length l doesn’t match; d is right.';
      else fb = 'The diameter d doesn’t match. Check your conversion to millimetres.';
      var hot = (S.journal[c.n] || []).some(function (r) { return r.T === 80; });
      if (hot && !okL) fb += ' Some readings were logged at 80 °C, and the resistance has changed!';
      if (S.mass[c.n] == null) fb += ' Did you weigh the coil?';
      renderShelf();
    }
    $('ckFb').textContent = fb;
    showStamp(okL && okD);
    update();
  }
  function resetStampOnly() { var s = $('stamp'); s.className = 'stamp'; s.textContent = ''; }

  // toast
  var tt;
  function toast(t) { var el = $('toast'); el.textContent = t; el.classList.add('show'); clearTimeout(tt); tt = setTimeout(function () { el.classList.remove('show'); }, 2600); }

  // ---------- Turning the knob ----------
  function knobDrag() {
    var svg = $('benchSvg'), knob = $('knob'), drag = false;
    function toU(ev) {
      var pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
      var p = pt.matrixTransform(svg.getScreenCTM().inverse());
      var a = Math.atan2(p.x - 146, -(p.y - 340)) * 180 / Math.PI;
      if (a < -150 || a > 150) return null;
      a = Math.max(-135, Math.min(135, a));
      return (a + 135) / 270 * 6;
    }
    knob.addEventListener('pointerdown', function (ev) { drag = true; knob.setPointerCapture(ev.pointerId); var u = toU(ev); if (u != null) setU(u); });
    knob.addEventListener('pointermove', function (ev) { if (!drag) return; var u = toU(ev); if (u != null) { var old = S.U; setU(u); if (S.U !== old) sfx.tick(); } });
    knob.addEventListener('pointerup', function () { drag = false; });
    knob.addEventListener('pointercancel', function () { drag = false; });
    knob.addEventListener('wheel', function (ev) { ev.preventDefault(); setU(S.U + (ev.deltaY < 0 ? 0.1 : -0.1)); sfx.tick(); }, { passive: false });
    knob.addEventListener('keydown', function (ev) {
      var d = { ArrowUp: 0.1, ArrowRight: 0.1, ArrowDown: -0.1, ArrowLeft: -0.1, PageUp: 1, PageDown: -1 }[ev.key];
      if (ev.key === 'Home') { setU(0); ev.preventDefault(); }
      else if (ev.key === 'End') { setU(6); ev.preventDefault(); }
      else if (d) { setU(S.U + d); ev.preventDefault(); }
    });
  }

  // ---------- Events ----------
  function bind() {
    $('shelf').addEventListener('click', function (e) { var b = e.target.closest('.coil-btn'); if (b) pick(Number(b.dataset.coil)); });
    $('uRange').addEventListener('input', function (e) { setU(Number(e.target.value)); });
    $('uMinus').addEventListener('click', function () { setU(S.U - 0.1); });
    $('uPlus').addEventListener('click', function () { setU(S.U + 0.1); });
    $('btnSwitch').addEventListener('click', toggleSwitch);
    var sw = $('switch');
    sw.addEventListener('click', toggleSwitch);
    sw.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleSwitch(); } });
    document.querySelectorAll('[data-range]').forEach(function (b) {
      b.addEventListener('click', function () {
        S.range = Number(b.dataset.range);
        document.querySelectorAll('[data-range]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        buildAmmDial(); sfx.tick(); update();
      });
    });
    document.querySelectorAll('[data-temp]').forEach(function (b) {
      b.addEventListener('click', function () {
        S.temp = Number(b.dataset.temp);
        document.querySelectorAll('[data-temp]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        freshNoise(); renderBench(); update();
        if (S.temp === 80) toast('The coil has warmed up to 80 °C. Measure its resistance again.');
      });
    });
    $('btnRecord').addEventListener('click', record);
    $('btnScale').addEventListener('click', toggleScale);
    $('btnMass').addEventListener('click', recordMass);
    $('btnUndo').addEventListener('click', undo);
    $('btnCopy').addEventListener('click', copyTSV);
    $('checkForm').addEventListener('submit', check);
    $('btnTask').addEventListener('click', function () { var d = $('taskDlg'); if (d.showModal) d.showModal(); else d.setAttribute('open', ''); });
    $('btnSound').addEventListener('click', function () {
      S.sound = !S.sound; save();
      this.setAttribute('aria-pressed', String(S.sound));
      this.setAttribute('aria-label', S.sound ? 'Mute sound' : 'Turn sound on');
      $('soundWave').style.display = S.sound ? '' : 'none';
    });
    $('btnReset').addEventListener('click', function () {
      if (!confirmReset()) return;
      S.journal = {}; S.mass = {}; S.solved = {}; S.active = null; S.loc = 'shelf'; S.U = 0; S.closed = false; S.everClosed = false; S.temp = 20;
      document.querySelectorAll('[data-temp]').forEach(function (x) { x.setAttribute('aria-pressed', String(x.dataset.temp === '20')); });
      $('inL').value = ''; $('inD').value = ''; resetStamp();
      save(); renderShelf(); renderBench(); renderScale(); update(); toast('The lab has been reset.');
    });
    document.addEventListener('keydown', function (e) {
      if (e.target.matches('input, textarea')) return;
      if ((e.key === 'Enter') && !$('btnRecord').disabled && document.activeElement === document.body) record();
    });
  }
  var resetArmed = 0;
  function confirmReset() {
    var now = Date.now();
    if (now - resetArmed < 3000) { resetArmed = 0; return true; }
    resetArmed = now; toast('All entries will be erased. Press “Start over” again to confirm.');
    return false;
  }

  // ---------- Start ----------
  needles.amm.el = $('ammNeedle'); needles.volt.el = $('voltNeedle'); needles.scale.el = $('scaleNeedle');
  buildDial($('voltScale'), 6, 1, 5, 0);
  buildAmmDial(); buildScaleDial(); buildKnobTicks();
  if (!S.sound) { $('btnSound').setAttribute('aria-pressed', 'false'); $('soundWave').style.display = 'none'; }
  renderShelf(); renderBench(); renderScale(); bind(); knobDrag(); update();
  requestAnimationFrame(animate);
  try { if (!localStorage.getItem(KEY + '-seen')) { localStorage.setItem(KEY + '-seen', '1'); var d = $('taskDlg'); if (d.showModal) d.showModal(); } } catch (e) {}
})();

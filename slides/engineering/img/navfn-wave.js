/*
 * navfn-wave.js: NavFn's wave on our global costmap, cycle by cycle, and the path down its potential — Dijkstra or A*.
 * Vanilla JavaScript, no libraries, works offline from file:// (D24). Data: navfn-wave-data.js (navfn_wave_data.py):
 * our port of navfn.cpp run on the costmap each E3 plan saw, checked against NavFn itself — its cycles, its «cells
 * visited» and its /plan. Nothing is recomputed here: every potential is the one the port set, in its order.
 *
 *   <div id="nfw"></div>
 *   <script src="img/navfn-wave-data.js"></script>
 *   <script src="img/navfn-wave.js"></script>
 *   <script>NavfnWave.mount(document.getElementById('nfw'), {data: window.NAVFN_WAVE_DATA});</script>
 *
 * The map: free cells white, inflated cells pale purple, cells NavFn may not enter (its COST_OBS) black; the cells the wave
 * has reached blue, darker for a higher potential d (the cost from the robot) — a colour bar with its numbers beside;
 * orange — the cells this cycle updated, their lowest and highest d and the cycle's threshold T printed; the pointer
 * over a cell reads its d. After the last cycle: the descent from the goal (green) and NavFn's own /plan (black dashes).
 * Options: data (required); pair ('drive' or 'across'); mode ('dijkstra' or 'astar'); blur (true: a used control gives
 * the keyboard back to the deck). Returns {go(cycle), set(pair, mode), element}.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NavfnWave = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var C = { ink: '#222222', wall: [34, 34, 34], free: [255, 255, 255], infl: [201, 179, 230], front: [232, 113, 10],
            lo: [222, 235, 247], hi: [8, 81, 156], path: '#2ca02c', muted: '#555555' };
  var CELL = 3.5;                                             // px per 5 cm cell on the slide
  var PAIRS = { drive: 'our drive: the start → the goal', across: 'across the room' };
  var MODES = { dijkstra: 'Dijkstra · use_astar: false', astar: 'A* · use_astar: true' };

  function keepTouches(input) {                               // Marp's swipe must not take the slider (D24)
    ['touchstart', 'touchmove', 'touchend'].forEach(function (type) {
      input.addEventListener(type, function (e) { e.stopPropagation(); }, { passive: true });
    });
  }
  function decode(b64, Type) {
    var bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Type(bytes.buffer);
  }
  function mix(a, b, f) { return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]; }
  function fmt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }

  function mount(el, options) {
    var o = { pair: 'drive', mode: 'dijkstra', blur: true };
    for (var key in options) if (Object.prototype.hasOwnProperty.call(options, key)) o[key] = options[key];
    var D = o.data, nx = D.nx, ny = D.ny, doc = el.ownerDocument;
    var cost = decode(D.cost, Uint8Array);
    var runs = {};
    Object.keys(D.runs).forEach(function (k) {
      var r = D.runs[k];
      r.cellsA = decode(r.cells, Uint16Array);
      r.potsA = decode(r.pots, Uint16Array);
      r.cum = [0];
      r.perCycle.forEach(function (n, i) { r.cum.push(r.cum[i] + n); });
      var top = 0;
      for (var i = 0; i < r.potsA.length; i++) if (r.potsA[i] > top) top = r.potsA[i];
      r.top = top;
      runs[k] = r;
    });
    function make(tag, cls, html) {
      var e = doc.createElement(tag);
      if (cls) e.className = cls;
      if (html !== undefined) e.innerHTML = html;
      return e;
    }

    el.classList.add('nfw');
    el.innerHTML = '';
    var main = el.appendChild(make('div', 'nfw-main'));
    var wrap = main.appendChild(make('div', 'nfw-map'));
    var cv = wrap.appendChild(make('canvas'));
    cv.width = nx * CELL; cv.height = ny * CELL;
    cv.setAttribute('role', 'img');
    cv.setAttribute('aria-label', 'Our global costmap from above, NavFn\'s potential spreading from the robot, and the path');
    var ctx = cv.getContext('2d');
    var img = ctx.createImageData(nx, ny);
    var off = make('canvas');
    off.width = nx; off.height = ny;
    var octx = off.getContext('2d');

    var panel = main.appendChild(make('div', 'nfw-panel'));
    var chipsPair = panel.appendChild(make('div', 'nfw-chips'));
    var chipsMode = panel.appendChild(make('div', 'nfw-chips'));
    var count = panel.appendChild(make('div', 'nfw-count'));
    var sub = panel.appendChild(make('div', 'nfw-sub'));
    var band = panel.appendChild(make('div', 'nfw-front'));
    var result = panel.appendChild(make('div', 'nfw-result'));
    var legend = panel.appendChild(make('div', 'nfw-legend'));
    legend.innerHTML =
      '<div class="bar"><span>reached by the wave — <i>d</i>, the cost from the robot:</span><i class="grad"></i>' +
      '<span class="ticks"><b class="t0">0</b><b class="t1"></b><b class="t2"></b></span></div>' +
      '<div>white — not reached yet, <i>d</i> = ∞ · a free cell adds 50 to <i>d</i> (<code>COST_NEUTRAL</code>), a cell next to a wall up to about 250</div>' +
      '<div><span class="sw" style="background:rgb(232,113,10)"></span>updated in this round</div>' +
      '<div><span class="sw" style="background:rgb(201,179,230)"></span>inflated or unknown, dearer to enter · ' +
      '<span class="sw" style="background:#222"></span>no entry: the robot\'s disc would touch</div>' +
      '<div><span class="ln"></span>the path, down <i>d</i> from the goal · <span class="ln d"></span>NavFn\'s own /plan</div>' +
      '<div class="note">Our port of navfn.cpp on the costmap NavFn had: the same rounds, cells and path as NavFn.</div>';
    var grad = legend.querySelector('.grad'), stops = [];
    for (var f = 0; f <= 1.0001; f += 0.1) {                 // the bar uses the map's own colour law: (d / top)^0.8
      var cf = mix(C.lo, C.hi, Math.pow(f, 0.8));
      stops.push('rgb(' + cf.map(Math.round).join(',') + ') ' + Math.round(f * 100) + '%');
    }
    grad.style.background = 'linear-gradient(to right, ' + stops.join(', ') + ')';
    var hover = panel.insertBefore(make('div', 'nfw-hover', 'point at a cell: its <i>d</i>'), result);

    var ctrl = el.appendChild(make('div', 'nfw-ctrl'));
    var bBack = ctrl.appendChild(make('button', 'chip', '◀'));
    var bPlay = ctrl.appendChild(make('button', 'nfw-play', '▶ play'));
    var bNext = ctrl.appendChild(make('button', 'chip', '▶'));
    var inp = ctrl.appendChild(make('input'));
    inp.type = 'range'; inp.min = 0; inp.step = 1;
    inp.setAttribute('aria-label', 'the round of the wave');   // a round = one of NavFn's cycles: a list of cells, unsorted
    keepTouches(inp);
    var out = ctrl.appendChild(make('output'));

    var cur = null, k = 0, timer = null, potNow = null;
    function chip(box, label, on) {
      var b = box.appendChild(make('button', 'chip', label));
      b.addEventListener('click', function () { on(); if (o.blur) b.blur(); });
      return b;
    }
    var pairBtns = {}, modeBtns = {};
    Object.keys(PAIRS).forEach(function (p) { pairBtns[p] = chip(chipsPair, PAIRS[p], function () { set(p, o.mode); }); });
    Object.keys(MODES).forEach(function (m) { modeBtns[m] = chip(chipsMode, MODES[m], function () { set(o.pair, m); }); });

    function draw() {
      var r = cur, n = nx * ny, px = img.data;
      var pot = new Float32Array(n), front = new Uint8Array(n), i;
      for (i = 0; i < n; i++) pot[i] = -1;
      pot[r.robot[1] * nx + r.robot[0]] = 0;
      var end = r.offsets[Math.min(k + 1, r.offsets.length - 1)];
      var from = r.offsets[k], lo = Infinity, hi = -Infinity;
      for (i = 0; i < end; i++) {
        pot[r.cellsA[i]] = r.potsA[i];
        if (i >= from && k > 0) {
          front[r.cellsA[i]] = 1;
          lo = Math.min(lo, r.potsA[i]); hi = Math.max(hi, r.potsA[i]);
        }
      }
      potNow = pot;
      for (var y = 0; y < ny; y++) {
        for (var x = 0; x < nx; x++) {
          var c = y * nx + x, row = ny - 1 - y, q = (row * nx + x) * 4, col;
          if (cost[c] >= 254) col = C.wall;
          else if (front[c]) col = C.front;
          else if (pot[c] >= 0) col = mix(C.lo, C.hi, Math.pow(pot[c] / r.top, 0.8));
          else col = cost[c] > 50 ? mix(C.free, C.infl, Math.min(1, (cost[c] - 50) / 150)) : C.free;
          px[q] = col[0]; px[q + 1] = col[1]; px[q + 2] = col[2]; px[q + 3] = 255;
        }
      }
      octx.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(off, 0, 0, nx * CELL, ny * CELL);
      function P(x, y) { return [(x + 0.5) * CELL, (ny - 1 - y + 0.5) * CELL]; }
      function line(pts, colr, w, dash) {
        ctx.save(); ctx.strokeStyle = colr; ctx.lineWidth = w; ctx.setLineDash(dash || []);
        ctx.beginPath();
        pts.forEach(function (p, j) { var a = P(p[0], p[1]); if (j) ctx.lineTo(a[0], a[1]); else ctx.moveTo(a[0], a[1]); });
        ctx.stroke(); ctx.restore();
      }
      var done = k >= r.cycles;
      if (done) {
        line(r.path, C.path, 4.2);
        line(r.plan, C.ink, 1.4, [5, 4]);
      }
      var a = P(r.robot[0], r.robot[1]);                     // the robot: where the wave starts, P = 0
      ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(a[0], a[1], 6, 0, 2 * Math.PI); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
      var g = P(r.goal[0], r.goal[1]);                       // the goal: a star
      ctx.fillStyle = C.ink; ctx.beginPath();
      for (var s = 0; s < 10; s++) {
        var rad = s % 2 ? 4 : 10, ang = -Math.PI / 2 + s * Math.PI / 5;
        ctx.lineTo(g[0] + rad * Math.cos(ang), g[1] + rad * Math.sin(ang));
      }
      ctx.closePath(); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = 'rgba(34,34,34,0.82)'; ctx.fillRect(6, 6, 150, 24);
      ctx.fillStyle = '#fff'; ctx.font = '15px "DM Sans", system-ui, sans-serif';
      ctx.fillText('the room, 8 m across', 14, 23);

      count.innerHTML = '<b>' + fmt(r.cum[Math.min(k, r.cum.length - 1)]) + '</b> cells taken';
      sub.textContent = 'round ' + k + ' / ' + r.cycles + (done ? ' · the goal reached' : '');
      band.innerHTML = k > 0 && hi >= lo
        ? 'this round: ' + fmt(end - from) + ' cells, <i>d</i> from ' + fmt(lo) + ' to ' + fmt(hi) +
          (r.thresholds ? ' · the round\'s threshold' + (o.mode === 'astar' ? ' on <i>d</i> + ĥ' : '') + ' <i>T</i> = ' +
            fmt(r.thresholds[k - 1]) : '')
        : 'the start: <i>d</i> = 0 at the robot, ∞ everywhere else';
      legend.querySelector('.t1').textContent = fmt(Math.round(r.top / 200) * 100);
      legend.querySelector('.t2').textContent = fmt(r.top);
      result.innerHTML = done
        ? 'the path ' + r.length.toFixed(2) + ' m: ' + r.path.length + ' steps of half a cell down <i>d</i>' +
          (r.grid.length ? ', ' + r.grid.length + ' to the lowest of 8 neighbours, where a neighbour had no <i>d</i>' : '') +
          ' · NavFn counted ' + fmt(r.navfn) + ' cells'
        : '';
      inp.value = k;
      inp.style.setProperty('--f', r.cycles ? k / r.cycles : 0);
      out.textContent = k + ' / ' + r.cycles;
    }
    function go(i) {
      k = Math.max(0, Math.min(cur.cycles, i));
      draw();
    }
    function stop() { if (timer) { clearInterval(timer); timer = null; bPlay.innerHTML = '▶ play'; } }
    function set(pair, mode) {
      stop();
      o.pair = pair; o.mode = mode;
      cur = runs[pair + '|' + mode];
      inp.max = cur.cycles;
      Object.keys(pairBtns).forEach(function (p) { pairBtns[p].classList.toggle('on', p === pair); });
      Object.keys(modeBtns).forEach(function (m) { modeBtns[m].classList.toggle('on', m === mode); });
      go(cur.cycles);
    }
    bBack.addEventListener('click', function () { stop(); go(k - 1); if (o.blur) bBack.blur(); });
    bNext.addEventListener('click', function () { stop(); go(k + 1); if (o.blur) bNext.blur(); });
    bPlay.addEventListener('click', function () {
      if (timer) { stop(); } else {
        if (k >= cur.cycles) go(0);
        bPlay.innerHTML = '❚❚ pause';
        timer = setInterval(function () { if (k >= cur.cycles) stop(); else go(k + 2); }, 40);
      }
      if (o.blur) bPlay.blur();
    });
    inp.addEventListener('input', function () { stop(); go(+inp.value); });
    inp.addEventListener('change', function () { if (o.blur) inp.blur(); });
    var idle = 'point at a cell: its <i>d</i>';
    cv.addEventListener('mousemove', function (e) {          // the cell under the pointer: its d now
      var box = cv.getBoundingClientRect();
      var x = Math.floor((e.clientX - box.left) / box.width * nx), y = ny - 1 - Math.floor((e.clientY - box.top) / box.height * ny);
      if (x < 0 || x >= nx || y < 0 || y >= ny || !potNow) return;
      var c = y * nx + x, v = potNow[c];
      hover.innerHTML = cost[c] >= 254 ? 'no entry: the robot\'s disc would touch'
        : v >= 0 ? '<i>d</i> = ' + fmt(Math.round(v)) + ': as dear as ' + fmt(Math.round(v / 50)) + ' free cells'
        : 'not reached yet: <i>d</i> = ∞';
    });
    cv.addEventListener('mouseleave', function () { hover.innerHTML = idle; });
    set(o.pair, o.mode);
    return { go: go, set: set, element: el };
  }

  return { mount: mount };
});

/*
 * costmap-live.js: Nav2's global costmap of our room at one moment of the person run, layer by layer, with the
 * inflation layer's two parameters on sliders. Vanilla JavaScript, no libraries, works offline from file:// (D24).
 * Data: costmap-live-data.js (costmap_live_data.py): the static layer (slam_toolbox's map), the obstacle layer's marks
 * at that moment (the person, the scan), the scan and the person's place, and Nav2's own costmap_raw. Inflation is
 * recomputed here with the inflation layer's formula — at the defaults it matches costmap_raw within 2 in every cell.
 *
 *   <div id="cml"></div>
 *   <script src="img/costmap-live-data.js"></script>
 *   <script src="img/costmap-live.js"></script>
 *   <script>CostmapLive.mount(document.getElementById('cml'), {data: window.COSTMAP_LIVE_DATA});</script>
 *
 * A cell's cost w, the constants of nav2_costmap_2d's cost_values.hpp by name: the static layer's LETHAL_OBSTACLE
 * (black), the obstacle layer's LETHAL_OBSTACLE (red), the inflation layer's INSCRIBED_INFLATED_OBSTACLE within r of
 * either, floor((INSCRIBED − 1) e^(−α(ρ − r))) out to ρ_max, FREE_SPACE beyond (purple, darker for a higher w); a cell
 * keeps the largest. Unknown cells (NO_INFORMATION) grey. The panel: the three layers in a column, each its own toggle,
 * the two sliders inside the inflation layer's block — the only layer they change. The robot: its pose, a notched
 * arrowhead. Hovering a cell prints w (a constant by its name), ρ and the layer that set it.
 * Options: data (required); blur (true: a used control gives the keyboard back to the deck).
 * Returns {set(radius, alpha), element}.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CostmapLive = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CELL = 3.5;
  var COL = { stat: [34, 34, 34], mark: [214, 39, 40], ins: [86, 52, 140], lo: [240, 233, 250], hi: [123, 63, 160],
              unk: [205, 205, 205], free: [255, 255, 255] };

  function keepTouches(input) {                               // Marp's swipe must not take the slider (D24)
    ['touchstart', 'touchmove', 'touchend'].forEach(function (type) {
      input.addEventListener(type, function (e) { e.stopPropagation(); }, { passive: true });
    });
  }
  function decode(b64) {
    var bin = atob(b64), a = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    return a;
  }
  function mix(a, b, f) { return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]; }

  // The squared Euclidean distance transform (Felzenszwalb & Huttenlocher): every cell's squared distance, in cells,
  // to the nearest cell where `src` is set — the distance the inflation layer measures, centre to centre.
  function edt(src, nx, ny) {
    var INF = 1e20, f = new Float64Array(Math.max(nx, ny)), d = new Float64Array(Math.max(nx, ny));
    var v = new Int32Array(Math.max(nx, ny)), z = new Float64Array(Math.max(nx, ny) + 1);
    var g = new Float64Array(nx * ny), x, y;
    function pass(n) {
      var k = 0, q, s;
      v[0] = 0; z[0] = -INF; z[1] = INF;
      for (q = 1; q < n; q++) {
        s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
        while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
        k++; v[k] = q; z[k] = s; z[k + 1] = INF;
      }
      k = 0;
      for (q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]; }
    }
    for (x = 0; x < nx; x++) {
      for (y = 0; y < ny; y++) f[y] = src[y * nx + x] ? 0 : INF;
      pass(ny);
      for (y = 0; y < ny; y++) g[y * nx + x] = d[y];
    }
    for (y = 0; y < ny; y++) {
      for (x = 0; x < nx; x++) f[x] = g[y * nx + x];
      pass(nx);
      for (x = 0; x < nx; x++) g[y * nx + x] = d[x];
    }
    return g;
  }

  function mount(el, options) {
    var o = { blur: true };
    for (var key in options) if (Object.prototype.hasOwnProperty.call(options, key)) o[key] = options[key];
    var D = o.data, nx = D.nx, ny = D.ny, n = nx * ny, res = D.res, doc = el.ownerDocument;
    var stat = decode(D.static), marks = decode(D.marks), unk = decode(D.unknown);
    var show = { stat: true, mark: true, infl: true }, radius = D.defaults.radius, alpha = D.defaults.alpha;
    var rIns = D.defaults.rIns, w = new Int16Array(n), from = new Uint8Array(n), dist = null;
    function make(tag, cls, html) {
      var e = doc.createElement(tag);
      if (cls) e.className = cls;
      if (html !== undefined) e.innerHTML = html;
      return e;
    }

    el.classList.add('cml');
    el.innerHTML = '';
    var main = el.appendChild(make('div', 'cml-main'));
    var cv = main.appendChild(make('canvas'));
    cv.width = Math.round(nx * CELL); cv.height = Math.round(ny * CELL);
    cv.setAttribute('role', 'img');
    cv.setAttribute('aria-label', 'Our global costmap from above at one moment of the person run, layer by layer');
    var ctx = cv.getContext('2d'), img = ctx.createImageData(nx, ny), off = make('canvas');
    off.width = nx; off.height = ny;
    var octx = off.getContext('2d');

    var panel = main.appendChild(make('div', 'cml-panel'));
    function layer(keyName, label, note) {           // one layer: its toggle, and what on this widget changes it
      var box = panel.appendChild(make('div', 'cml-layer'));
      var b = box.appendChild(make('button', 'chip on', label));
      b.addEventListener('click', function () {
        show[keyName] = !show[keyName]; b.classList.toggle('on', show[keyName]); compute(); if (o.blur) b.blur();
      });
      if (note) box.appendChild(make('div', 'cml-none', note));
      return box;
    }
    layer('stat', 'static layer: the map', 'no parameters here: the walls of slam_toolbox\'s map, as they are');
    layer('mark', 'obstacle layer: the scan', 'no parameters here: the points of the scan at this moment');
    var infl = layer('infl', 'inflation layer: both sliders are its');
    infl.classList.add('cml-infl');
    function slider(label, min, max, step, value, fmtv, on) {
      var row = infl.appendChild(make('label', 'cml-slider'));
      row.appendChild(make('span', 'cml-name', label));
      var inp = row.appendChild(make('input'));
      inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step; inp.value = value;
      inp.setAttribute('aria-label', label.replace(/<[^>]+>/g, ''));
      keepTouches(inp);
      var out = row.appendChild(make('output', '', fmtv(value)));
      function paint() { inp.style.setProperty('--f', (inp.value - min) / (max - min)); }
      paint();
      inp.addEventListener('input', function () { out.textContent = fmtv(+inp.value); paint(); on(+inp.value); });
      inp.addEventListener('change', function () { if (o.blur) inp.blur(); });
      return { inp: inp, out: out, paint: paint };
    }
    var sR = slider('<i>ρ</i><sub>max</sub> — inflation_radius', 0.3, 1.2, 0.05, radius, function (v) { return v.toFixed(2) + ' m'; },
      function (v) { radius = v; compute(); });
    var sA = slider('<i>α</i> — cost_scaling_factor', 1, 15, 0.5, alpha, function (v) { return v.toFixed(1); },
      function (v) { alpha = v; compute(); });
    var reset = infl.appendChild(make('button', 'chip', 'as it ships: 0.70 m, α = 3'));
    reset.addEventListener('click', function () {
      radius = D.defaults.radius; alpha = D.defaults.alpha;
      sR.inp.value = radius; sR.out.textContent = radius.toFixed(2) + ' m'; sR.paint();
      sA.inp.value = alpha; sA.out.textContent = alpha.toFixed(1); sA.paint();
      compute(); if (o.blur) reset.blur();
    });
    var cell = panel.appendChild(make('div', 'cml-cell', 'point at a cell: its cost, its distance, the layer that set it'));
    var legend = panel.appendChild(make('div', 'cml-legend'));
    legend.innerHTML =
      '<div><span class="sw" style="background:#222"></span>lethal: the map\'s walls · ' +
      '<span class="sw" style="background:#d62728"></span>lethal: the scan, now</div>' +
      '<div><span class="sw" style="background:rgb(86,52,140)"></span>inscribed: the robot\'s disc would touch · ' +
      '<span class="sw" style="background:rgb(123,63,160)"></span><span class="sw" style="background:rgb(240,233,250)"></span>' +
      'the margin, dearer nearer</div>' +
      '<div><span class="sw" style="background:#cdcdcd"></span>unknown · <span class="dot"></span>a walking person: a dynamic obstacle · ' +
      '<svg class="rb" viewBox="-10 -9 24 18" width="18" height="14"><path d="M13 0 L-9 8 L-4 0 L-9 -8 Z" fill="#222"/></svg>' +
      'our robot: its pose</div>' +
      '<div class="note">Drawn by our script with the inflation layer\'s formula: at 0.70 m and α = 3 every cell differs from ' +
      'Nav2\'s costmap_raw by at most ' + D.check.maxdiff + ' of 254.</div>';

    function compute() {
      var src = new Uint8Array(n), i;
      for (i = 0; i < n; i++) src[i] = (show.stat && stat[i]) || (show.mark && marks[i]) ? 1 : 0;
      dist = edt(src, nx, ny);
      var cells = Math.ceil(radius / res - 1e-9);
      for (i = 0; i < n; i++) {
        var c = 0, f = 0;
        if (show.stat && stat[i]) { c = 254; f = 1; }
        else if (show.mark && marks[i]) { c = 254; f = 2; }
        else if (show.infl) {
          var d = Math.sqrt(dist[i]);
          if (d > 0 && d <= cells) {
            var dm = d * res;
            c = dm <= rIns ? 253 : Math.floor(252 * Math.exp(-alpha * (dm - rIns)));
            f = c > 0 ? 3 : 0;
          }
        }
        if (unk[i] && c < 253) { c = 255; f = 4; }
        w[i] = c; from[i] = f;
      }
      draw();
    }
    function draw() {
      var px = img.data;
      for (var y = 0; y < ny; y++) {
        for (var x = 0; x < nx; x++) {
          var i = y * nx + x, q = ((ny - 1 - y) * nx + x) * 4, c = w[i], col;
          if (from[i] === 1) col = COL.stat;
          else if (from[i] === 2) col = COL.mark;
          else if (c === 255) col = COL.unk;
          else if (c === 253) col = COL.ins;
          else if (c > 0) col = mix(COL.lo, COL.hi, c / 252);
          else col = COL.free;
          px[q] = col[0]; px[q + 1] = col[1]; px[q + 2] = col[2]; px[q + 3] = 255;
        }
      }
      octx.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(off, 0, 0, cv.width, cv.height);
      function P(wx, wy) { return [(wx - D.ox) / res * CELL, cv.height - (wy - D.oy) / res * CELL]; }
      var lp = P(D.lidar[0], D.lidar[1]), yaw = D.lidar[2];            // our robot: its pose, a notched arrowhead
      ctx.save(); ctx.translate(lp[0], lp[1]); ctx.rotate(-yaw);
      ctx.translate(-0.08 / res * CELL, 0);                            // base_link: 8 cm behind the lidar
      ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(-9, 8); ctx.lineTo(-4, 0); ctx.lineTo(-9, -8); ctx.closePath();
      ctx.fillStyle = '#222'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5; ctx.fill(); ctx.stroke();
      ctx.restore();
      var pp = P(D.person[0], D.person[1]);
      ctx.fillStyle = '#e8710a'; ctx.strokeStyle = '#222'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(pp[0], pp[1], 6, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(34,34,34,0.82)'; ctx.fillRect(6, 6, 150, 24);
      ctx.fillStyle = '#fff'; ctx.font = '15px "DM Sans", system-ui, sans-serif';
      ctx.fillText('the room, 8 m across', 14, 23);
    }
    cv.addEventListener('mousemove', function (e) {
      var b = cv.getBoundingClientRect(), sx = cv.width / b.width, sy = cv.height / b.height;
      var x = Math.floor((e.clientX - b.left) * sx / CELL), y = ny - 1 - Math.floor((e.clientY - b.top) * sy / CELL);
      if (x < 0 || y < 0 || x >= nx || y >= ny) return;
      var i = y * nx + x, layer = ['free', 'the static layer', 'the obstacle layer', 'the inflation layer', 'unknown'][from[i]];
      var rho = dist ? Math.sqrt(dist[i]) * res : 0;
      var named = { 0: 'FREE_SPACE', 253: 'INSCRIBED_INFLATED_OBSTACLE', 254: 'LETHAL_OBSTACLE', 255: 'NO_INFORMATION' };
      cell.innerHTML = '<b>w = ' + (named[w[i]] !== undefined ? named[w[i]] : w[i]) + '</b> · <i>ρ</i> = ' +
        rho.toFixed(2) + ' m · ' + layer;
    });
    compute();
    return {
      set: function (r, a) {
        radius = r; alpha = a;
        sR.inp.value = r; sR.out.textContent = r.toFixed(2) + ' m'; sR.paint();
        sA.inp.value = a; sA.out.textContent = a.toFixed(1); sA.paint();
        compute();
      },
      element: el
    };
  }

  return { mount: mount };
});

/*
 * dijkstra-grid.js: Dijkstra and A* step by step on a small grid — each cell's cost from the robot (∞ until the wave
 * reaches it), the queue with its keys, and every neighbour's check of the step; at the goal, the path read back.
 * Vanilla JavaScript, no libraries, works offline from file:// (D24). A labelled schematic, not a run (rule 12): the
 * cost of entering a cell is a round number — free 1, next to the obstacle 3 — in place of NavFn's c = c0 + κ w; four
 * neighbours, as NavFn's graph; A*'s guess ĥ — the straight distance to the goal in cells, times 1, the cheapest a cell
 * costs, so the guess never overestimates. Ties in the queue: A* — the larger d first; then the cell queued first.
 * A cell reads: the big number in the centre — d; top left, «c 1» — the cost of entering it; top right, in A*,
 * «ĥ 4.1» — the guess from it to the goal. Each corner carries its letter, and the slide's legend says where each is.
 *
 *   <div id="dg"></div>
 *   <script src="img/dijkstra-grid.js"></script>
 *   <script>DijkstraGrid.mount(document.getElementById('dg'), {mode: 'dijkstra', modes: ['dijkstra'], step: 4});</script>
 *
 * Options: mode ('dijkstra' or 'astar'); modes (the switches shown; one mode — no switch); step (the step it opens on;
 * -1 — the last); blur (true: a used control gives the keyboard back to the deck). Returns {go(step), set(mode),
 * element}.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DijkstraGrid = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var W = 10, H = 6, ROBOT = [3, 2], GOAL = [8, 3], WALL = [[6, 2], [6, 3]];
  var CELL = 50, LEFT = 20, TOP = 18;
  var C = { ink: '#222222', muted: '#555555', faint: '#a0a0a0', corner: '#7a7a7a', grid: '#cfcfcf', blue: '#1f77b4',
            orange: '#e8710a', infl: '#ece3f7', inflInk: '#7b3fa0', path: '#2ca02c', lo: [222, 235, 247], hi: [8, 81, 156] };
  var COLS = 'ABCDEFGHIJ';
  var MODES = { dijkstra: 'Dijkstra: the key d', astar: 'A*: the key d + ĥ' };
  var NS = 'http://www.w3.org/2000/svg';
  var NEIGHBOURS = [[1, 0], [0, 1], [-1, 0], [0, -1]];       // right, down, left, up

  function at(c, r) { return r * W + c; }
  function name(i) { return COLS[i % W] + (Math.floor(i / W) + 1); }
  function num(x) { return Math.abs(x - Math.round(x)) < 1e-9 ? String(Math.round(x)) : x.toFixed(1); }
  function keepTouches(input) {                               // Marp's swipe must not take the slider (D24)
    ['touchstart', 'touchmove', 'touchend'].forEach(function (type) {
      input.addEventListener(type, function (e) { e.stopPropagation(); }, { passive: true });
    });
  }

  function world() {
    var n = W * H, wall = [], cost = [], i;
    for (i = 0; i < n; i++) { wall.push(0); cost.push(1); }
    WALL.forEach(function (p) { wall[at(p[0], p[1])] = 1; });
    for (i = 0; i < n; i++) {
      var c = i % W, r = Math.floor(i / W);
      NEIGHBOURS.forEach(function (s) {
        var cc = c + s[0], rr = r + s[1];
        if (!wall[i] && cc >= 0 && cc < W && rr >= 0 && rr < H && wall[at(cc, rr)]) cost[i] = 3;
      });
    }
    return { wall: wall, cost: cost, robot: at(ROBOT[0], ROBOT[1]), goal: at(GOAL[0], GOAL[1]) };
  }

  // The whole search, step by step: what each step took, every check it made, and the state after it.
  function search(Gd, astar) {
    var n = W * H, d = [], h = [], parent = [], taken = [], queued = [], i, counter = 0;
    for (i = 0; i < n; i++) {
      d.push(Infinity); parent.push(-1); taken.push(0); queued.push(Infinity);
      h.push(astar ? Math.sqrt(Math.pow(i % W - GOAL[0], 2) + Math.pow(Math.floor(i / W) - GOAL[1], 2)) : 0);
    }
    d[Gd.robot] = 0; queued[Gd.robot] = counter++;
    var queue = [Gd.robot];
    function key(v) { return d[v] + h[v]; }
    function order() { queue.sort(function (a, b) { return (key(a) - key(b)) || (d[b] - d[a]) || (queued[a] - queued[b]); }); }
    function snap(step) {
      step.d = d.slice(); step.taken = taken.slice(); step.queue = queue.slice(); step.parent = parent.slice();
      return step;
    }
    var steps = [snap({ u: -1, checks: [] })];
    while (queue.length) {
      order();
      var u = queue.shift(), checks = [];
      taken[u] = 1;
      if (u !== Gd.goal) {
        NEIGHBOURS.forEach(function (s) {
          var cc = u % W + s[0], rr = Math.floor(u / W) + s[1];
          if (cc < 0 || cc >= W || rr < 0 || rr >= H) return;
          var v = at(cc, rr);
          if (Gd.wall[v]) { checks.push({ v: v, kind: 'wall' }); return; }
          if (taken[v]) { checks.push({ v: v, kind: 'taken' }); return; }
          var nd = d[u] + Gd.cost[v], old = d[v];
          if (nd < old) {
            checks.push({ v: v, kind: isFinite(old) ? 'better' : 'new', du: d[u], c: Gd.cost[v], old: old, nd: nd });
            if (!isFinite(old)) { queue.push(v); queued[v] = counter++; }
            d[v] = nd; parent[v] = u;
          } else {
            checks.push({ v: v, kind: 'same', du: d[u], c: Gd.cost[v], old: old, nd: nd });
          }
        });
      }
      order();
      steps.push(snap({ u: u, du: d[u], hu: h[u], checks: checks }));
      if (u === Gd.goal) break;
    }
    var path = [], p = Gd.goal;
    while (p >= 0) { path.push(p); p = parent[p]; }
    return { steps: steps, h: h, path: path.reverse(), cost: d[Gd.goal], astar: astar };
  }

  function mount(el, options) {
    var o = { mode: 'dijkstra', modes: ['dijkstra', 'astar'], step: 4, blur: true };
    for (var k in options) if (Object.prototype.hasOwnProperty.call(options, k)) o[k] = options[k];
    var doc = el.ownerDocument, Gd = world();
    var runs = { dijkstra: search(Gd, false), astar: search(Gd, true) };
    var cur = null, s = 0, timer = null;

    function make(tag, cls, html) {
      var e = doc.createElement(tag);
      if (cls) e.className = cls;
      if (html !== undefined) e.innerHTML = html;
      return e;
    }
    function svg(tag, attrs, parent) {
      var e = doc.createElementNS(NS, tag);
      for (var a in attrs) if (Object.prototype.hasOwnProperty.call(attrs, a)) e.setAttribute(a, attrs[a]);
      if (parent) parent.appendChild(e);
      return e;
    }
    function text(parent, x, y, str, size, fill, extra) {
      var t = svg('text', { x: x, y: y, 'font-size': size, fill: fill, 'text-anchor': 'middle' }, parent);
      if (extra) for (var a in extra) if (Object.prototype.hasOwnProperty.call(extra, a)) t.setAttribute(a, extra[a]);
      t.textContent = str;
      return t;
    }

    el.classList.add('dg');
    el.innerHTML = '';
    var main = el.appendChild(make('div', 'dg-main'));
    var left = main.appendChild(make('div', 'dg-left'));
    var pic = svg('svg', { width: LEFT + W * CELL + 2, height: TOP + H * CELL + 2, role: 'img',
      'aria-label': 'A small grid: the robot, an obstacle, the goal; each cell with its cost from the robot' }, left);
    var i;
    for (i = 0; i < W; i++) text(pic, LEFT + (i + 0.5) * CELL, 13, COLS[i], 12, C.muted);
    for (i = 0; i < H; i++) text(pic, 9, TOP + (i + 0.5) * CELL + 4, String(i + 1), 12, C.muted);
    var cells = [];
    for (i = 0; i < W * H; i++) {
      var x = LEFT + (i % W) * CELL, y = TOP + Math.floor(i / W) * CELL, g = svg('g', {}, pic);
      var cell = { rect: svg('rect', { x: x + 1, y: y + 1, width: CELL - 2, height: CELL - 2, rx: 3 }, g) };
      if (!Gd.wall[i]) {
        cell.d = text(g, x + CELL / 2, y + CELL / 2 + 6, '∞', 17, C.faint, { 'font-weight': 700 });
        // top left: c, the cost of entering the cell; top right: A*'s ĥ — each named by its letter, so neither
        // reads as a step number or a distance
        cell.c = text(g, x + 5, y + 13, 'c ' + Gd.cost[i], 10.5, Gd.cost[i] > 1 ? C.inflInk : C.corner, { 'text-anchor': 'start' });
        cell.h = text(g, x + CELL - 4, y + 13, '', 10, C.muted, { 'text-anchor': 'end' });
        if (i === Gd.robot || i === Gd.goal) {
          cell.tag = text(g, x + CELL / 2, y + CELL - 6, i === Gd.robot ? 'robot' : 'goal', 10, C.ink, { 'font-weight': 700 });
        }
      }
      cells.push(cell);
    }
    var pathLine = svg('polyline', { fill: 'none', stroke: C.path, 'stroke-width': 5, 'stroke-linecap': 'round',
      'stroke-linejoin': 'round', opacity: 0.85 }, pic);

    var ctrl = left.appendChild(make('div', 'dg-ctrl'));
    var bBack = ctrl.appendChild(make('button', 'chip', '◀'));
    var bPlay = ctrl.appendChild(make('button', 'dg-play', '▶ play'));
    var bNext = ctrl.appendChild(make('button', 'chip', '▶'));
    var inp = ctrl.appendChild(make('input'));
    inp.type = 'range'; inp.min = 0; inp.step = 1;
    inp.setAttribute('aria-label', 'the step of the search');
    keepTouches(inp);
    var out = ctrl.appendChild(make('output'));
    var key = left.appendChild(make('div', 'dg-key'));
    key.innerHTML =
      '<span><i class="sw" style="background:rgb(8,81,156)"></i><i class="sw" style="background:rgb(222,235,247)"></i>taken: <i>d</i> final, darker — dearer</span>' +
      '<span><i class="sw q"></i>in the queue: <i>d</i> so far</span>' +
      '<span><i class="sw" style="background:#e8710a"></i><i>u</i>, just taken</span>' +
      '<span><i class="sw" style="background:#ffffff; border:2px solid #e8710a"></i>its neighbours <i>v</i>, checked now</span>' +
      '<span><i class="sw" style="background:#ece3f7"></i>next to the obstacle: <b style="color:#7b3fa0">c 3</b></span>' +
      '<span><i class="sw" style="background:#222"></i>obstacle: no step in</span>';

    var panel = main.appendChild(make('div', 'dg-panel'));
    var chips = panel.appendChild(make('div', 'dg-chips'));
    var count = panel.appendChild(make('div', 'dg-count'));
    var steps = panel.appendChild(make('ol', 'dg-steps'));
    var log = panel.appendChild(make('div', 'dg-log'));
    var qbox = panel.appendChild(make('div', 'dg-queue'));
    var modeBtns = {};
    if (o.modes.length > 1) {
      o.modes.forEach(function (m) {
        var b = chips.appendChild(make('button', 'chip', MODES[m]));
        b.addEventListener('click', function () {             // at the end, stay at the end: the counts compare
          set(m, s === cur.steps.length - 1 ? -1 : s);
          if (o.blur) b.blur();
        });
        modeBtns[m] = b;
      });
    } else chips.style.display = 'none';

    function shade(v, top) {
      var f = top ? Math.pow(v / top, 0.85) : 0;
      return [Math.round(C.lo[0] + (C.hi[0] - C.lo[0]) * f), Math.round(C.lo[1] + (C.hi[1] - C.lo[1]) * f),
              Math.round(C.lo[2] + (C.hi[2] - C.lo[2]) * f)];
    }
    function keyText(v, st) {
      return cur.astar ? num(st.d[v]) + ' + ' + num(cur.h[v]) + ' = ' + num(st.d[v] + cur.h[v]) : num(st.d[v]);
    }

    function draw() {
      var st = cur.steps[s], last = s === cur.steps.length - 1, top = cur.cost + 2;
      var hit = {};
      st.checks.forEach(function (ch) { hit[ch.v] = ch.kind; });
      var inQ = {};
      st.queue.forEach(function (v) { inQ[v] = 1; });
      for (var i = 0; i < W * H; i++) {
        var cl = cells[i];
        if (Gd.wall[i]) { cl.rect.setAttribute('fill', C.ink); cl.rect.setAttribute('stroke', 'none'); continue; }
        var fill = Gd.cost[i] > 1 ? C.infl : '#ffffff', stroke = C.grid, sw = 1, dash = '', ink = C.faint, dtxt = '∞';
        if (isFinite(st.d[i])) { dtxt = num(st.d[i]); ink = C.blue; }
        if (st.taken[i]) {
          var col = shade(st.d[i], top);
          fill = 'rgb(' + col.join(',') + ')';
          ink = (st.d[i] / top > 0.5) ? '#ffffff' : C.ink;
        } else if (inQ[i]) { stroke = C.blue; sw = 2; dash = '5 3'; }
        if (i === st.u) { fill = C.orange; ink = '#ffffff'; stroke = C.orange; }
        if (hit[i] && hit[i] !== 'wall') { stroke = C.orange; sw = 3; dash = ''; }
        cl.rect.setAttribute('fill', fill);
        cl.rect.setAttribute('stroke', stroke);
        cl.rect.setAttribute('stroke-width', sw);
        cl.rect.setAttribute('stroke-dasharray', dash);
        cl.d.textContent = dtxt;
        cl.d.setAttribute('fill', ink);
        cl.c.setAttribute('fill', (st.taken[i] && st.d[i] / top > 0.5) || i === st.u ? '#ffffff' : (Gd.cost[i] > 1 ? C.inflInk : C.corner));
        cl.h.textContent = cur.astar ? 'ĥ ' + cur.h[i].toFixed(1) : '';
        cl.h.setAttribute('fill', (st.taken[i] && st.d[i] / top > 0.5) || i === st.u ? '#ffffff' : C.muted);
        if (cl.tag) cl.tag.setAttribute('fill', (st.taken[i] && st.d[i] / top > 0.5) || i === st.u ? '#ffffff' : C.ink);
      }
      pathLine.setAttribute('points', last ? cur.path.map(function (v) {
        return (LEFT + (v % W + 0.5) * CELL) + ',' + (TOP + (Math.floor(v / W) + 0.5) * CELL);
      }).join(' ') : '');

      var n = 0;
      for (i = 0; i < W * H; i++) n += st.taken[i];
      count.innerHTML = '<b>' + n + '</b> cells taken · step ' + s + ' / ' + (cur.steps.length - 1) +
        (last ? ' · the path costs ' + num(cur.cost) : '');

      // Dijkstra's step 1 says «the smallest d»: the key is introduced only with A*
      var first = cur.astar ? 'with the smallest key: <i>d</i>(<i>u</i>)<span class="chg"> + ĥ(u)</span>' : 'with the smallest <i>d</i>(<i>u</i>)';
      steps.innerHTML =
        '<li class="' + (s > 0 && !last ? 'on' : '') + '"><b>1</b>take from the queue the cell <i>u</i> ' + first + '</li>' +
        '<li class="' + (s > 0 && !last ? 'on' : '') + '"><b>2</b>each neighbour <i>v</i>: is <i>d</i>(<i>u</i>) + <i>c</i>(<i>v</i>) &lt; <i>d</i>(<i>v</i>)? Yes — <i>d</i>(<i>v</i>) ← <i>d</i>(<i>u</i>) + <i>c</i>(<i>v</i>), <i>v</i> into the queue</li>' +
        '<li class="' + (last ? 'on' : '') + '"><b>3</b><i>u</i> is the goal — stop; the path: from the goal back, each cell to the one its <i>d</i> came from</li>';

      var lines = [];
      if (s === 0) {
        lines.push('<b>Start:</b> the robot\'s <i>d</i> is 0, every other cell ∞; the robot is the only cell in the queue.');
      } else {
        var u = st.u;
        lines.push('<b>Take ' + name(u) + '</b> — the smallest ' + (cur.astar ? 'key' : '<i>d</i>') + ' in the queue: ' +
          (cur.astar ? '<i>d</i> + ĥ = ' + num(st.du) + ' + ' + num(st.hu) + ' = ' + num(st.du + st.hu) : '<i>d</i> = ' + num(st.du)) +
          (last ? '. <b>The goal: stop.</b> Back from it, cell by cell, to the robot: the green path.' : ''));
        st.checks.forEach(function (ch) {
          var v = name(ch.v);
          if (ch.kind === 'wall') lines.push('<span class="no">' + v + ': the obstacle — no edge</span>');
          else if (ch.kind === 'taken') lines.push('<span class="no">' + v + ': taken already — its <i>d</i> is final</span>');
          else if (ch.kind === 'same') lines.push('<span class="no">' + v + ': ' + num(ch.du) + ' + ' + ch.c + ' = ' + num(ch.nd) +
            ', not below ' + num(ch.old) + ' — unchanged</span>');
          else lines.push('<span class="yes">' + v + ': ' + num(ch.du) + ' + ' + ch.c + ' = ' + num(ch.nd) + ' &lt; ' +
            (isFinite(ch.old) ? num(ch.old) : '∞') + ' — <i>d</i> = ' + num(ch.nd) + (ch.kind === 'new' ? ', into the queue' : '') + '</span>');
        });
      }
      log.innerHTML = lines.map(function (l) { return '<div>' + l + '</div>'; }).join('');

      var q = st.queue, shown = q.slice(0, 14);
      qbox.innerHTML = '<span class="lbl">the queue, cheapest first' + (cur.astar ? ' (<i>d</i> + ĥ)' : ' (<i>d</i>)') + ', bold — the next:</span> ' +
        (q.length ? shown.map(function (v, j) {
          return '<span class="q' + (j === 0 && !last ? ' next' : '') + '">' + name(v) + ' · ' + keyText(v, st) + '</span>';
        }).join('') + (q.length > shown.length ? '<span class="more">+' + (q.length - shown.length) + ' more</span>' : '') : '<span class="more">empty</span>');

      inp.value = s;
      inp.style.setProperty('--f', (cur.steps.length - 1) ? s / (cur.steps.length - 1) : 0);
      out.textContent = s + ' / ' + (cur.steps.length - 1);
    }
    function go(i) {
      s = Math.max(0, Math.min(cur.steps.length - 1, i));
      draw();
    }
    function stop() { if (timer) { clearInterval(timer); timer = null; bPlay.innerHTML = '▶ play'; } }
    function set(mode, step) {
      stop();
      o.mode = mode;
      cur = runs[mode];
      inp.max = cur.steps.length - 1;
      Object.keys(modeBtns).forEach(function (m) { modeBtns[m].classList.toggle('on', m === mode); });
      go(step === undefined ? s : (step < 0 ? cur.steps.length - 1 : step));
    }
    bBack.addEventListener('click', function () { stop(); go(s - 1); if (o.blur) bBack.blur(); });
    bNext.addEventListener('click', function () { stop(); go(s + 1); if (o.blur) bNext.blur(); });
    bPlay.addEventListener('click', function () {
      if (timer) { stop(); } else {
        if (s >= cur.steps.length - 1) go(0);
        bPlay.innerHTML = '❚❚ pause';
        timer = setInterval(function () { if (s >= cur.steps.length - 1) stop(); else go(s + 1); }, 600);
      }
      if (o.blur) bPlay.blur();
    });
    inp.addEventListener('input', function () { stop(); go(+inp.value); });
    inp.addEventListener('change', function () { if (o.blur) inp.blur(); });
    set(o.mode, o.step);
    return { go: go, set: set, element: el, runs: runs };
  }

  return { mount: mount, search: function (astar) { return search(world(), astar); } };   // search: for a check in node
});

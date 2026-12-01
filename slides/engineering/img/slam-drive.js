/*
 * slam-drive.js: E7 step by step — Nav2 drives to the room's far corner while slam_toolbox maps the room from scratch.
 * One step per plan the planner sent (the tree plans once a second): the global costmap Nav2 had then, the plan, the
 * plan before it, the robot on the map and its last scan. Vanilla JavaScript, no libraries, works offline from file://
 * (D24). Data: slam-drive-data.js (slam_drive_data.py) — the run's own costmap_raw, /plan, TF and /scan; nothing here is
 * recomputed.
 *
 *   <div id="sdw"></div>
 *   <script src="img/slam-drive-data.js"></script>
 *   <script src="img/slam-drive.js"></script>
 *   <script>SlamDrive.mount(document.getElementById('sdw'), {data: window.SLAM_DRIVE_DATA});</script>
 *
 * The costmap in the deck's calm look: unknown cells light grey, free white, inflated pale lilac, where the robot may not
 * go near black; in colour only what the slide is about: the plan green, the plan before it pale green dashes, the scan
 * red. The strip: every step, orange where the plan took a new way, a purple dot where a new /map came.
 * Options: data (required); step (the first step shown, default the last); blur (true: a used control gives the
 * keyboard back to the deck). Returns {go(step), element}.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SlamDrive = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var C = { ink: '#222222', plan: '#2ca02c', prev: 'rgba(44,160,44,0.55)', scan: '#d62728', track: '#555555',
            way: '#e8710a', map: '#7b3fa0', grey: '#d4d4d4' };
  var S = 66;                                                 // px per metre on the slide

  function keepTouches(input) {                               // Marp's swipe must not take the slider (D24)
    ['touchstart', 'touchmove', 'touchend'].forEach(function (type) {
      input.addEventListener(type, function (e) { e.stopPropagation(); }, { passive: true });
    });
  }

  function mount(el, options) {
    var o = { blur: true };
    for (var key in options) if (Object.prototype.hasOwnProperty.call(options, key)) o[key] = options[key];
    var D = o.data, doc = el.ownerDocument, N = D.steps.length;
    var b = D.bounds, W = Math.round((b[1] - b[0]) * S), H = Math.round((b[3] - b[2]) * S);
    function make(tag, cls, html) {
      var e = doc.createElement(tag);
      if (cls) e.className = cls;
      if (html !== undefined) e.innerHTML = html;
      return e;
    }
    function P(x, y) { return [(x - b[0]) * S, (b[3] - y) * S]; }

    el.classList.add('sdw');
    el.innerHTML = '';
    var main = el.appendChild(make('div', 'sdw-main'));
    var cv = main.appendChild(make('canvas'));
    cv.width = W; cv.height = H;
    cv.setAttribute('role', 'img');
    cv.setAttribute('aria-label', 'Our room from above: the global costmap as slam_toolbox maps it, the plan to the far ' +
      'corner, the plan before it, the robot and its scan, one step per plan');
    var ctx = cv.getContext('2d');

    var panel = main.appendChild(make('div', 'sdw-panel'));
    var count = panel.appendChild(make('div', 'sdw-count'));
    var sub = panel.appendChild(make('div', 'sdw-sub'));
    var events = panel.appendChild(make('div', 'sdw-events'));
    var strip = panel.appendChild(make('div', 'sdw-strip'));
    var cells = [];
    D.steps.forEach(function (s, i) {
      var c = strip.appendChild(make('span', s.newWay ? 'way' : ''));
      if (s.newMap) c.appendChild(make('i'));
      c.addEventListener('click', function () { stop(); go(i); });
      cells.push(c);
    });
    var legend = panel.appendChild(make('div', 'sdw-legend'));
    legend.innerHTML =
      '<div><span class="sw" style="background:rgb(206,206,206)"></span>unknown · ' +
      '<span class="sw" style="background:#fff"></span>free · ' +
      '<span class="sw" style="background:rgb(190,166,225)"></span>inflated · ' +
      '<span class="sw" style="background:rgb(40,40,40)"></span>no entry</div>' +
      '<div><span class="ln"></span>the plan · <span class="ln d"></span>the plan a step before</div>' +
      '<div><span class="dot"></span>the scan · <span class="ln t"></span>the robot on the map so far</div>' +
      '<div>the strip — every plan: <span class="sw" style="background:#e8710a"></span>a new way: somewhere 0.3 m off the plan before · ' +
      '<span class="pd"></span>a new /map came</div>' +
      '<div class="note">Drawn by our script from the run\'s global costmap_raw, /plan, TF and /scan.</div>';

    var ctrl = el.appendChild(make('div', 'sdw-ctrl'));
    var bBack = ctrl.appendChild(make('button', 'chip', '◀'));
    var bPlay = ctrl.appendChild(make('button', 'sdw-play', '▶ play'));
    var bNext = ctrl.appendChild(make('button', 'chip', '▶'));
    var inp = ctrl.appendChild(make('input'));
    inp.type = 'range'; inp.min = 0; inp.max = N - 1; inp.step = 1;
    inp.setAttribute('aria-label', 'the plan, step by step');
    keepTouches(inp);
    var out = ctrl.appendChild(make('output'));

    var images = {}, pending = 0, k = o.step === undefined ? N - 1 : o.step, timer = null;
    Object.keys(D.frames).forEach(function (id) {
      var im = new Image();
      pending += 1;
      im.onload = function () { pending -= 1; if (!pending) draw(); };
      im.src = D.frames[id].png;
      images[id] = im;
    });

    function line(pts, colr, w, dash) {
      if (pts.length < 2) return;
      ctx.save(); ctx.strokeStyle = colr; ctx.lineWidth = w; ctx.setLineDash(dash || []);
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath();
      pts.forEach(function (p, j) { var a = P(p[0], p[1]); if (j) ctx.lineTo(a[0], a[1]); else ctx.moveTo(a[0], a[1]); });
      ctx.stroke(); ctx.restore();
    }
    function star(x, y) {
      var g = P(x, y);
      ctx.fillStyle = C.ink; ctx.beginPath();
      for (var s = 0; s < 10; s++) {
        var rad = s % 2 ? 4.5 : 11, ang = -Math.PI / 2 + s * Math.PI / 5;
        ctx.lineTo(g[0] + rad * Math.cos(ang), g[1] + rad * Math.sin(ang));
      }
      ctx.closePath(); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2; ctx.stroke();
    }
    function robot(x, y, yaw) {                               // the robot's pose: a dark arrowhead, notched
      var a = P(x, y), r = 11;
      ctx.save(); ctx.translate(a[0], a[1]); ctx.rotate(-yaw);
      ctx.fillStyle = C.ink; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(r, 0); ctx.lineTo(-0.7 * r, 0.62 * r); ctx.lineTo(-0.35 * r, 0); ctx.lineTo(-0.7 * r, -0.62 * r);
      ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    }

    function draw() {
      if (pending) return;
      var s = D.steps[k], f = D.frames[String(s.frame)];
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
      var tl = P(f.ox, f.oy + f.h * f.res);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(images[String(s.frame)], tl[0], tl[1], f.w * f.res * S, f.h * f.res * S);
      if (k > 0) line(D.steps[k - 1].plan, C.prev, 3, [7, 5]);
      line(D.track.slice(0, s.track + 1), C.track, 2);
      line(s.plan, C.plan, 4.2);
      ctx.fillStyle = C.scan;
      s.scan.forEach(function (p) { var a = P(p[0], p[1]); ctx.fillRect(a[0] - 1.6, a[1] - 1.6, 3.2, 3.2); });
      var st = P(D.start[0], D.start[1]);
      ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(st[0], st[1], 4.5, 0, 2 * Math.PI); ctx.fill();
      star(D.goal[0], D.goal[1]);
      robot(s.pose[0], s.pose[1], s.pose[2]);

      count.innerHTML = '<b>' + s.unknown.toFixed(1) + ' m</b> of the plan through unknown cells';
      sub.textContent = 'the plan ' + s.length.toFixed(1) + ' m · ' + s.t.toFixed(1) + ' s after the goal was sent';
      var ev = [];
      if (s.newMap) ev.push('<span style="color:#7b3fa0">a new /map from slam_toolbox</span>');
      if (s.newWay) ev.push('<span style="color:#e8710a">the plan took a new way</span>');
      events.innerHTML = ev.join(' · ') || '&nbsp;';
      cells.forEach(function (c, i) { c.classList.toggle('on', i === k); });
      inp.value = k;
      inp.style.setProperty('--f', N > 1 ? k / (N - 1) : 0);
      out.textContent = 'plan ' + (k + 1) + ' / ' + N;
    }
    function go(i) { k = Math.max(0, Math.min(N - 1, i)); draw(); }
    function stop() { if (timer) { clearInterval(timer); timer = null; bPlay.innerHTML = '▶ play'; } }
    bBack.addEventListener('click', function () { stop(); go(k - 1); if (o.blur) bBack.blur(); });
    bNext.addEventListener('click', function () { stop(); go(k + 1); if (o.blur) bNext.blur(); });
    bPlay.addEventListener('click', function () {
      if (timer) { stop(); } else {
        if (k >= N - 1) go(0);
        bPlay.innerHTML = '❚❚ pause';
        timer = setInterval(function () { if (k >= N - 1) stop(); else go(k + 1); }, 700);
      }
      if (o.blur) bPlay.blur();
    });
    inp.addEventListener('input', function () { stop(); go(+inp.value); });
    inp.addEventListener('change', function () { if (o.blur) inp.blur(); });
    return { go: go, element: el };
  }

  return { mount: mount };
});

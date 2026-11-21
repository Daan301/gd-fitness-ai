/* Tiny dependency-free SVG charts (work fully offline). */
(function (root) {
  'use strict';
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function short(d) { return d.slice(5).replace('-', '/'); }
  function nice(n) { return Math.abs(n) >= 100 ? Math.round(n) : Math.round(n * 10) / 10; }
  var W = 320, H = 170, L = 38, R = 10, T = 12, B = 26;

  function line(points, unit) {
    if (!points.length) return '<div class="empty">No data yet</div>';
    var ys = points.map(function (p) { return p.y; });
    var min = Math.min.apply(null, ys), max = Math.max.apply(null, ys);
    if (min === max) { min -= 1; max += 1; }
    var pad = (max - min) * 0.15; min -= pad; max += pad;
    var iw = W - L - R, ih = H - T - B;
    function X(i) { return L + (points.length === 1 ? iw / 2 : (iw * i) / (points.length - 1)); }
    function Y(v) { return T + ih - ((v - min) / (max - min)) * ih; }
    var path = points.map(function (p, i) { return (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(p.y).toFixed(1); }).join(' ');
    var area = path + ' L' + X(points.length - 1).toFixed(1) + ' ' + (T + ih) + ' L' + X(0).toFixed(1) + ' ' + (T + ih) + ' Z';
    var grid = [0, 0.5, 1].map(function (f) {
      var v = min + (max - min) * f, y = Y(v);
      return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y + '" y2="' + y + '" class="grid"/><text x="' + (L - 4) + '" y="' + (y + 3) + '" class="ax" text-anchor="end">' + nice(v) + '</text>';
    }).join('');
    var dots = points.map(function (p, i) {
      return '<circle cx="' + X(i).toFixed(1) + '" cy="' + Y(p.y).toFixed(1) + '" r="3" class="dot"><title>' + esc(p.x) + ': ' + nice(p.y) + (unit || '') + '</title></circle>';
    }).join('');
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart" role="img">' + grid +
      '<path d="' + area + '" class="area"/><path d="' + path + '" class="ln"/>' + dots +
      '<text x="' + L + '" y="' + (H - 8) + '" class="ax">' + short(points[0].x) + '</text>' +
      '<text x="' + (W - R) + '" y="' + (H - 8) + '" class="ax" text-anchor="end">' + short(points[points.length - 1].x) + '</text></svg>';
  }
  function bars(items, unit) {
    if (!items.length) return '<div class="empty">No data yet</div>';
    var max = Math.max.apply(null, items.map(function (i) { return i.y; })) || 1;
    var iw = W - L - R, ih = H - T - B, bw = iw / items.length;
    var out = items.map(function (it, i) {
      var h = (it.y / max) * ih, x = L + i * bw + bw * 0.15;
      return '<rect x="' + x.toFixed(1) + '" y="' + (T + ih - h).toFixed(1) + '" width="' + (bw * 0.7).toFixed(1) + '" height="' + h.toFixed(1) + '" rx="3" class="bar"><title>' + esc(it.x) + ': ' + nice(it.y) + (unit || '') + '</title></rect>' +
        '<text x="' + (x + bw * 0.35).toFixed(1) + '" y="' + (H - 8) + '" class="ax" text-anchor="middle">' + short(it.x) + '</text>';
    }).join('');
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart" role="img"><line x1="' + L + '" x2="' + (W - R) + '" y1="' + (T + ih) + '" y2="' + (T + ih) + '" class="grid"/>' +
      '<text x="' + (L - 4) + '" y="' + (T + 8) + '" class="ax" text-anchor="end">' + nice(max) + '</text>' + out + '</svg>';
  }
  root.FitCharts = { line: line, bars: bars };
})(typeof self !== 'undefined' ? self : this);

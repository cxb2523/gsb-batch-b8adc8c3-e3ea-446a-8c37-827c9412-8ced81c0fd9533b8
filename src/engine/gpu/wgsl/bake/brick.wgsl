
fn surf(uv: vec2f) {
var rows = 24.0; var cols = 8.0; var y = uv.y * rows; var row = floor(y); var x = uv.x * cols + 0.5 * glmod(row, 2.0); var cl = floor(x);
var f = vec2f(fract(x), fract(y)); var id = h3(vec2f(cl, row), vec2f(cols, rows), 1.0);
var ed = fbm(uv, vec2f(60.0), 3, 2.0);
var d = min(f, 1.0 - f) * vec2f(225.0, 75.0);
var mort = 5.0 + (ed - 0.5) * 5.0; var dm = min(d.x, d.y); var brick = smoothstep(mort, mort + 3.0, dm);
var fine = fbm(uv, vec2f(200.0), 3, 3.0); var mid = fbm(uv, vec2f(30.0), 4, 4.0);
var c = mix(L(0.52, 0.27, 0.2), L(0.42, 0.2, 0.15), id.x); c = mix(c, L(0.3, 0.17, 0.15), smoothstep(0.75, 1.0, id.y)); c = mix(c, L(0.58, 0.38, 0.26), smoothstep(0.85, 1.0, id.z));
c *= (0.8 + 0.4 * mid) * (0.9 + 0.2 * fine);
var pit = smoothstep(0.7, 0.8, fbm(uv, vec2f(90.0), 3, 5.0)); c *= 1.0 - pit * 0.35;
var mc = L(0.5, 0.48, 0.44) * (0.75 + 0.5 * fine);
var soot = smoothstep(0.5, 0.8, fbm(uv, vec2f(3.0), 4, 6.0));
var col = mix(mc, c, brick) * (1.0 - soot * 0.35);
var ef = smoothstep(0.7, 0.85, fbm(uv, vec2f(5.0), 4, 7.0)) * brick; col = mix(col, L(0.7, 0.68, 0.64), ef * 0.3);
var h = mix(0.25 + fine * 0.1, 0.7 + (mid - 0.5) * 0.15 + (fine - 0.5) * 0.1 - pit * 0.2 + (id.x - 0.5) * 0.12, brick);
emit(col, 1.0, h, mix(0.6, 1.0, brick) * (1.0 - pit * 0.3), mix(0.95, 0.86 + (mid - 0.5) * 0.15, brick), 0.0);
}
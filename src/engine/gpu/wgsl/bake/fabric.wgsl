
fn surf(uv: vec2f) {
var f = 36.0; var p = uv * f; var i = floor(p); var q = fract(p);
var top = glmod(i.x + i.y, 2.0);
var pw = sin(q.x * 3.14159); var pf = sin(q.y * 3.14159);
var h = select(pf * (0.6 + 0.4 * pw) * 0.85, pw * (0.6 + 0.4 * pf), top > 0.5);
var fz = fbm(uv, vec2f(150.0), 3, 1.0); var big = fbm(uv, vec2f(2.0), 4, 2.0);
var thr = h3(vec2f(select(i.y, i.x, top > 0.5), top), vec2f(f), 3.0).x;
var ta = 0.9 * (0.55 + 0.45 * h) * (0.85 + 0.2 * (thr - 0.5) + 0.2 * (fz - 0.5) + 0.2 * (big - 0.5));
emit(vec3f(0.0), ta, 0.2 + h * 0.7 + (fz - 0.5) * 0.15, 0.5 + 0.5 * h, 0.92, 0.0);
}
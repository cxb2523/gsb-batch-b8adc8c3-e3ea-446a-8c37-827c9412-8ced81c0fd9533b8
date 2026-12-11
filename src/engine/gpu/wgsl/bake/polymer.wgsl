
fn surf(uv: vec2f) {
var g = vor(uv * 40.0, vec2f(40.0), 1.0); var g2 = vor(uv * 90.0 + 0.5, vec2f(90.0), 2.0);
var fine = fbm(uv, vec2f(120.0), 2, 3.0); var big = fbm(uv, vec2f(3.0), 4, 4.0);
var stip = (1.0 - smoothstep(0.1, 0.6, g.x)) * (0.5 + 0.5 * g.w) * 0.7 + (1.0 - smoothstep(0.1, 0.6, g2.x)) * 0.3;
var scuff = smoothstep(0.62, 0.8, fbm(uv, vec2f(4.0), 5, 5.0));
var sc = scr(uv, 10.0, 6.0, 0.01, 0.5, 6.3, 0.4);
var nt = vec3f(0.0); var ta = 0.92 * (0.9 + 0.12 * (big - 0.5) + 0.08 * (fine - 0.5));
OV(&nt, &ta, vec3f(0.45), sc * 0.25 + scuff * 0.06);
var h = 0.3 + stip * 0.6 * (1.0 - scuff * 0.6) + (fine - 0.5) * 0.05 - sc * 0.2;
var r = 0.62 + (stip - 0.5) * 0.1 + (big - 0.5) * 0.1 - scuff * 0.22 + sc * 0.1;
emit(nt, ta, h, 0.8 + 0.2 * stip, r, 0.0);
}
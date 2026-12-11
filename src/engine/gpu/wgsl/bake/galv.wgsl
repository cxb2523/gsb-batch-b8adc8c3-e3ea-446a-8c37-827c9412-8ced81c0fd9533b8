
fn surf(uv: vec2f) {
var wu = uv + (vec2f(fbm(uv, vec2f(8.0), 2, 1.0), fbm(uv, vec2f(8.0), 2, 2.0)) - 0.5) * 0.03;
var a = vor(wu * 22.0, vec2f(22.0), 3.0); var b = vor(wu * 50.0 + 1.5, vec2f(50.0), 4.0);
var sp = mix(a.w, b.w, 0.35);
var edge = smoothstep(0.0, 0.08, a.y - a.x);
var big = fbm(uv, vec2f(2.0), 4, 5.0); var fine = fbm(uv, vec2f(200.0), 2, 6.0); var mid = fbm(uv, vec2f(20.0), 4, 7.0);
var col = vec3f(0.56, 0.58, 0.6) * (0.72 + 0.4 * sp) * (0.92 + 0.16 * big);
var wr = smoothstep(0.55, 0.85, fbm(uv, vec2f(6.0), 5, 8.0)) * (0.4 + 0.6 * fbm(uv, vec2f(90.0), 3, 10.0));
col = mix(col, L(0.74, 0.74, 0.72), wr * 0.4);
var rs = rustMask(uv, vec2f(9.0), 0.8, 9.0);
col = mix(col, L(0.42, 0.27, 0.16) * (0.7 + 0.6 * fine), rs);
var r = 0.3 + 0.28 * sp + (mid - 0.5) * 0.15 + wr * 0.3; r = mix(r, 0.9, rs);
var h = 0.5 + (sp - 0.5) * 0.08 * edge + (fine - 0.5) * 0.04 + wr * 0.05 * fine - (1.0 - edge) * 0.03;
emit(col, 1.0, h, 1.0, r, 1.0 - wr * 0.45 - rs * 0.9);
}
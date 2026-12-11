
fn surf(uv: vec2f) {
var fine = fbm(uv, vec2f(220.0), 3, 1.0); var mid = fbm(uv, vec2f(14.0), 4, 2.0); var big = fbm(uv, vec2f(2.0), 4, 3.0);
var scuff = smoothstep(0.55, 0.75, fbm(uv, vec2f(5.0, 8.0), 5, 4.0));
var s1 = scr(uv, 7.0, 5.0, 0.005, 0.2, 6.3, 0.35); var s2 = scr(uv, 22.0, 6.0, 0.012, 1.0, 6.3, 0.3); var s3 = scr(uv, 50.0, 7.0, 0.03, 2.0, 6.3, 0.25);
var sc = sat(max(s1, max(s2 * 0.8, s3 * 0.5)));
var dirt = smoothstep(0.5, 0.85, fbm(uv, vec2f(3.0), 5, 8.0));
var nt = vec3f(0.0); var ta = 0.9 * (0.92 + 0.1 * (mid - 0.5) + 0.1 * (big - 0.5));
OV(&nt, &ta, vec3f(0.6), sc * 0.22 + scuff * 0.03 * fine);
OV(&nt, &ta, L(0.25, 0.22, 0.18), dirt * 0.4);
var h = 0.5 + (fine - 0.5) * 0.12 + (mid - 0.5) * 0.04 - sc * 0.25;
emit(nt, ta, h, 1.0, 0.42 + (fine - 0.5) * 0.08 + scuff * 0.2 + sc * 0.2 + dirt * 0.2, 0.0);
}
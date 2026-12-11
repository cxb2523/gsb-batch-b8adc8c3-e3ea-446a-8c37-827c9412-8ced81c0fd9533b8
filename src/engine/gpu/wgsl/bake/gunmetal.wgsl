
fn surf(uv: vec2f) {
var fine = fbm(uv, vec2f(160.0), 3, 1.0); var mid = fbm(uv, vec2f(12.0), 4, 2.0); var big = fbm(uv, vec2f(2.0), 4, 3.0);
var g = vor(uv * 200.0, vec2f(200.0), 4.0);
var wear = smoothstep(0.66, 0.92, fbm(uv, vec2f(4.0), 5, 5.0) + (fine - 0.5) * 0.1) * U.uP.x;
var s1 = scr(uv, 8.0, 6.0, 0.005, 0.3, 6.3, 0.3); var s2 = scr(uv, 24.0, 7.0, 0.011, 1.2, 6.3, 0.32); var s3 = scr(uv, 60.0, 8.0, 0.03, 0.0, 6.3, 0.3);
var sc = sat(max(s1 * U.uP.x, max(s2 * 0.8, s3 * 0.6)));
var bright = sat(wear * 0.22 + sc * (0.3 + 0.4 * U.uP.x));
var oil = smoothstep(0.4, 0.75, fbm(uv, vec2f(3.0, 5.0), 4, 9.0));
var nt = vec3f(0.0); var ta = 0.9 * (0.8 + 0.25 * (mid - 0.5) + 0.2 * (g.w - 0.5) + 0.15 * (big - 0.5));
OV(&nt, &ta, vec3f(0.42, 0.42, 0.44), bright * 0.6);
var r = 0.58 + (g.w - 0.5) * 0.12 + (mid - 0.5) * 0.1 - oil * 0.14 - wear * 0.14; r = mix(r, 0.3, bright * 0.8);
var h = 0.5 + (g.x - 0.5) * 0.12 + (fine - 0.5) * 0.1 - sc * 0.25 - wear * 0.05;
emit(nt, ta, h, 1.0 - sc * 0.1, r, mix(0.75, 1.0, bright));
}
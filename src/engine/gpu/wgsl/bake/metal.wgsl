
fn surf(uv: vec2f) {
var big = fbm(uv, vec2f(2.0), 5, 1.0); var mid = fbm(uv, vec2f(18.0), 4, 2.0); var fine = fbm(uv, vec2f(240.0), 2, 3.0);
var smudge = fbm(uv, vec2f(5.0, 7.0), 5, 4.0);
var s1 = scr(uv, 9.0, 5.0, 0.006, 0.2, 6.3, 0.6); var s2 = scr(uv, 30.0, 6.0, 0.012, 1.0, 6.3, 0.5); var s3 = scr(uv, 70.0, 7.0, 0.03, 2.0, 6.3, 0.4);
var sc = sat(max(s1, max(s2 * 0.8, s3 * 0.5)));
var rust = rustMask(uv, vec2f(12.0), 0.74, 8.0) * U.uP.x;
var scale_ = smoothstep(0.4, 0.7, fbm(uv, vec2f(7.0), 4, 10.0));
var nt = vec3f(0.0); var ta = 0.95 * (0.85 + 0.2 * (big - 0.5) + 0.16 * (mid - 0.5)) * (1.0 - scale_ * 0.18);
OV(&nt, &ta, vec3f(0.55, 0.56, 0.58), sc * 0.3);
OV(&nt, &ta, mix(L(0.27, 0.17, 0.12), L(0.5, 0.31, 0.17), fbm(uv, vec2f(90.0), 3, 11.0)), rust);
var r = 0.42 + (smudge - 0.5) * 0.3 + (mid - 0.5) * 0.1 - sc * 0.15 + scale_ * 0.08; r = mix(r, 0.9, rust);
var h = 0.5 + (fine - 0.5) * 0.04 + (mid - 0.5) * 0.04 - sc * 0.12 + rust * 0.08 * fine;
emit(nt, ta, h, 1.0 - rust * 0.2, r, 1.0 - rust * 0.85);
}

fn surf(uv: vec2f) {
var l1 = fbm(uv, vec2f(2.0, 300.0), 3, 1.0); var l2 = fbm(uv, vec2f(6.0, 120.0), 3, 2.0); var l3 = fbm(uv, vec2f(1.0, 500.0), 2, 12.0);
var big = fbm(uv, vec2f(3.0), 4, 3.0); var smudge = fbm(uv, vec2f(6.0), 5, 4.0);
var sc = scr(uv, 12.0, 5.0, 0.008, 0.6, 6.3, 0.4);
var tar = smoothstep(0.45, 0.9, fbm(uv, vec2f(5.0), 5, 6.0));
var nt = vec3f(0.0); var ta = 0.95 * (0.82 + 0.16 * (l1 - 0.5) + 0.14 * (l2 - 0.5) + 0.1 * (big - 0.5)) * (1.0 - tar * 0.13);
OV(&nt, &ta, vec3f(0.7), sc * 0.2);
var r = 0.3 + (l1 - 0.5) * 0.2 + (smudge - 0.5) * 0.2 + tar * 0.18 - sc * 0.08;
var h = 0.5 + (l1 - 0.5) * 0.2 + (l3 - 0.5) * 0.2 + (l2 - 0.5) * 0.1 - sc * 0.2;
emit(nt, ta, h, 1.0, r, 1.0);
}

fn surf(uv: vec2f) {
var wu = uv + (vec2f(fbm(uv, vec2f(2.0), 3, 1.0), fbm(uv, vec2f(2.0), 3, 2.0)) - 0.5) * 0.12;
var f1 = 1.0 - abs(gn(wu * vec2f(2.0, 7.0), vec2f(2.0, 7.0), 3.0)) * 2.4;        // long drape folds
var f2 = 1.0 - abs(gn(wu * vec2f(5.0, 13.0) + 2.0, vec2f(5.0, 13.0), 4.0)) * 2.4; // finer wrinkles
f1 = smoothstep(0.0, 1.0, sat(f1)); f2 = smoothstep(0.2, 1.0, sat(f2));
var bill = fbm(wu, vec2f(2.0, 3.0), 3, 5.0);
var scrim = max(smoothstep(0.42, 0.5, abs(fract(uv.x * 200.0) - 0.5)), smoothstep(0.42, 0.5, abs(fract(uv.y * 200.0) - 0.5)));
var fine = fbm(uv, vec2f(240.0), 2, 6.0); var mid = fbm(uv, vec2f(14.0), 4, 7.0);
var h = 0.25 + bill * 0.35 + f1 * 0.22 + f2 * 0.07 + scrim * 0.02 + (fine - 0.5) * 0.012;
var dirt = smoothstep(0.5, 0.85, fbm(uv, vec2f(4.0), 5, 8.0) + (0.5 - f1) * 0.08);
var nt = vec3f(0.0); var ta = 0.9 * (0.88 + 0.14 * (mid - 0.5)) * (1.0 - scrim * 0.06);
OV(&nt, &ta, vec3f(0.5), smoothstep(0.85, 1.0, f1) * 0.03);
OV(&nt, &ta, L(0.3, 0.27, 0.22), dirt * 0.3);
emit(nt, ta, h, 0.9 + 0.1 * smoothstep(0.1, 0.7, f1), 0.48 + (mid - 0.5) * 0.15 + dirt * 0.25, 0.0);
}
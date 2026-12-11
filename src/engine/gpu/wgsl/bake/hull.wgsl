
fn surf(uv: vec2f) {
var ry = uv.y * 2.0; var row = floor(ry); var fy = fract(ry); var sx = fract(uv.x + 0.5 * glmod(row, 2.0));
var dh = min(fy, 1.0 - fy) * 2.0; var dv = min(sx, 1.0 - sx) * 4.0; var dseam = min(dh, dv);
var wn = fbm(uv, vec2f(200.0), 2, 1.0);
var bead = (1.0 - smoothstep(0.004, 0.012, dseam + (wn - 0.5) * 0.004));
var ripple = 0.75 + 0.25 * sin((uv.x + uv.y) * TAU * 400.0);
var dish = cos(uv.x * TAU * 8.0) * 0.5 + 0.5;
var big = fbm(uv, vec2f(2.0), 4, 2.0); var mid = fbm(uv, vec2f(14.0), 4, 3.0); var fine = fbm(uv, vec2f(220.0), 2, 4.0);
var roller = fbm(uv, vec2f(120.0, 30.0), 3, 5.0);
var seamK = (1.0 - smoothstep(0.0, 0.12, dseam));
var pit = fbm(uv, vec2f(70.0), 4, 7.0);
var rust = smoothstep(0.72, 0.79, fbm(uv, vec2f(10.0), 5, 6.0) + seamK * 0.2);
rust *= smoothstep(0.3, 0.5, pit + rust * 0.3);
var streak = fbm(uv, vec2f(110.0, 1.0), 3, 8.0);
var wp = 0.0;
for (var i = 1; i <= 4; i++) {
  var q = uv + vec2f(0.0, f32(i) * 0.03); var qy = fract(q.y * 2.0);
  var qs = (1.0 - smoothstep(0.0, 0.02, min(qy, 1.0 - qy) * 2.0)); var qr = smoothstep(0.72, 0.79, fbm(q, vec2f(10.0), 5, 6.0));
  wp = max(wp, max(qs * 0.7, qr) * (1.0 - f32(i) / 5.0));
}
var weep = wp * smoothstep(0.4, 0.75, streak);
var salt = smoothstep(0.6, 0.85, fbm(uv, vec2f(3.0, 9.0), 4, 9.0));
var nt = vec3f(0.0); var ta = 0.82 * (0.88 + 0.2 * (big - 0.5) + 0.14 * (mid - 0.5) + 0.08 * (roller - 0.5));
OV(&nt, &ta, vec3f(0.6), salt * 0.025 * (0.5 + roller));
OV(&nt, &ta, L(0.45, 0.27, 0.14), weep * 0.7);
OV(&nt, &ta, mix(L(0.25, 0.16, 0.11), L(0.5, 0.31, 0.17), pit), rust);
var h = 0.5 + (roller - 0.5) * 0.05 + (fine - 0.5) * 0.03 + bead * 0.35 * ripple + (dish - 0.5) * 0.1 - rust * 0.08 * (1.0 - pit);
var r = 0.5 + (mid - 0.5) * 0.15 + salt * 0.2; r = mix(r, 0.9, rust); r = mix(r, 0.7, weep * 0.5);
emit(nt, ta, h, 1.0 - rust * 0.2 - (1.0 - smoothstep(0.012, 0.03, dseam)) * (1.0 - bead) * 0.3, r, rust * 0.1);
}
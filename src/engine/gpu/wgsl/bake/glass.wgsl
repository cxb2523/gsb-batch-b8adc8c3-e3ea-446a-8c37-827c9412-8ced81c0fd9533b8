
fn surf(uv: vec2f) {
var d = U.uP.x;
var big = fbm(uv, vec2f(2.0), 5, 1.0); var mid = fbm(uv, vec2f(12.0), 4, 2.0); var fine = fbm(uv, vec2f(200.0), 2, 3.0);
var dust = sat(smoothstep(0.75 - 0.45 * d, 0.95 - 0.3 * d, big * 0.7 + mid * 0.3) + fine * 0.15 * d);
var st2 = fbm(uv, vec2f(120.0, 3.0), 2, 5.0);
var trail = smoothstep(0.62, 0.72, fbm(uv, vec2f(50.0, 1.0), 2, 4.0)) * smoothstep(0.3, 0.6, fbm(uv, vec2f(50.0, 2.0), 2, 6.0));
var dv = vor(uv * 60.0, vec2f(60.0), 7.0); var drop = step(dv.z, 0.45) * (1.0 - smoothstep(0.0, 0.32 * dv.w + 0.06, dv.x));
var dv2 = vor(uv * 150.0, vec2f(150.0), 8.0); var drop2 = step(dv2.z, 0.5) * (1.0 - smoothstep(0.0, 0.3 * dv2.w + 0.05, dv2.x));
dust *= 1.0 - trail * 0.7;
var col = mix(L(0.5, 0.6, 0.62) * 0.25, L(0.5, 0.47, 0.4), dust);
var alpha = mix(0.16, 0.55 + 0.35 * d, dust) + drop * 0.08 + (st2 - 0.5) * 0.05 * d;
var h = 0.3 + drop * 0.5 + drop2 * 0.15 + trail * 0.06 * st2;
var r = mix(0.03, 0.55, dust); r = mix(r, 0.03, sat(drop * 2.0));
emit(col, alpha, h, 1.0, r, 0.0);
}
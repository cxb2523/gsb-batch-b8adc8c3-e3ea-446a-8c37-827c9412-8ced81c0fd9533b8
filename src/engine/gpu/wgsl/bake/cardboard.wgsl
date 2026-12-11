
fn surf(uv: vec2f) {
var fl = 0.5 + 0.5 * cos(uv.y * TAU * 140.0);
var fib = fbm(uv, vec2f(40.0, 160.0), 3, 1.0); var fine = fbm(uv, vec2f(250.0), 2, 2.0); var big = fbm(uv, vec2f(2.0), 4, 3.0);
var sn = fbm(uv, vec2f(3.0), 5, 4.0); var damp = smoothstep(0.62, 0.72, sn); var tide = smoothstep(0.61, 0.64, sn) * (1.0 - smoothstep(0.64, 0.7, sn));
var crease = (1.0 - smoothstep(0.004, 0.012, abs(fbm(uv, vec2f(2.0), 2, 5.0) - 0.5))) * smoothstep(0.5, 0.7, fbm(uv, vec2f(3.0), 2, 6.0));
var col = L(0.66, 0.52, 0.36) * (0.85 + 0.2 * (fib - 0.5) + 0.12 * (fine - 0.5) + 0.2 * (big - 0.5)) * (0.97 + 0.06 * fl);
col *= (1.0 - damp * 0.3) * (1.0 - tide * 0.18); col = mix(col, col * 1.25, crease * 0.5);
col *= 1.0 - smoothstep(0.8, 0.9, fbm(uv, vec2f(120.0), 2, 7.0)) * 0.2;
var h = 0.5 + (fl - 0.5) * 0.12 + (fib - 0.5) * 0.15 + (fine - 0.5) * 0.08 - crease * 0.3 + damp * 0.2 * (fbm(uv, vec2f(20.0), 3, 8.0) - 0.5);
emit(col, 1.0, h, 1.0 - crease * 0.3, 0.9 - damp * 0.2 + (fib - 0.5) * 0.1, 0.0);
}
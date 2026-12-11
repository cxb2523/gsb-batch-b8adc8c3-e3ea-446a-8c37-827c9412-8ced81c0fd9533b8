
fn surf(uv: vec2f) {
var kv = vor(uv * vec2f(2.0, 4.0), vec2f(2.0, 4.0), 1.0); var isK = step(kv.z, 0.3);
var knot = isK * (1.0 - smoothstep(0.0, 0.2, length((kv.x) * vec2f(1.0)))); var core = isK * (1.0 - smoothstep(0.03, 0.05, kv.x));
var wob = fbm(uv, vec2f(1.0, 3.0), 3, 2.0);
var ring = fract(uv.y * 44.0 + (wob - 0.5) * 2.4 + knot * knot * 4.0 + (fbm(uv, vec2f(4.0, 30.0), 2, 12.0) - 0.5) * 0.35);
var late = smoothstep(0.5, 0.92, ring) * (1.0 - smoothstep(0.92, 1.0, ring));
var fib = fbm(uv, vec2f(3.0, 260.0), 3, 3.0); var fib2 = fbm(uv, vec2f(8.0, 90.0), 3, 4.0);
var saw = 0.5 + 0.5 * sin((uv.x + 0.02 * sin(uv.y * TAU * 2.0)) * TAU * 240.0);
var sawK = smoothstep(0.35, 0.7, fbm(uv, vec2f(3.0), 3, 5.0));
var grey = smoothstep(0.2, 0.68, fbm(uv, vec2f(2.0, 3.0), 5, 6.0));
var crack = smoothstep(0.84, 0.87, fbm(uv, vec2f(2.0, 110.0), 3, 7.0)) * smoothstep(0.45, 0.65, fbm(uv, vec2f(5.0, 3.0), 3, 8.0));
var early = L(0.58, 0.49, 0.38); var lateC = L(0.36, 0.28, 0.2);
var bigv = fbm(uv, vec2f(1.0, 2.0), 3, 21.0);
var col = mix(early, lateC, late * 0.9) * (0.85 + 0.6 * (fib - 0.5) + 0.4 * (fib2 - 0.5)) * (0.78 + 0.44 * bigv);
col = mix(col, lateC * 0.8, knot * 0.5); col = mix(col, L(0.28, 0.17, 0.09), core);
col = mix(col, L(0.47, 0.465, 0.45) * (0.7 + 0.6 * fib) * (1.0 - late * 0.3), grey * 0.82);
var dirt = smoothstep(0.55, 0.85, fbm(uv, vec2f(4.0), 5, 9.0)); col *= 1.0 - dirt * 0.35;
col *= 1.0 - crack * 0.55;
var h = 0.5 + (fib - 0.5) * 0.4 + (late - 0.5) * 0.2 - (saw - 0.5) * 0.12 * sawK + (fib2 - 0.5) * 0.15 - crack * 0.3 + core * 0.05;
emit(col, 1.0, h, 1.0 - crack * 0.5, 0.82 + (fib - 0.5) * 0.15 + grey * 0.08 - core * 0.15, 0.0);
}
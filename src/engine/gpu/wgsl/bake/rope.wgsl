
fn surf(uv: vec2f) {
var a = (uv.x + uv.y) * 4.0; var prof = sin(fract(a) * 3.14159);
var fib = fbm(uv, vec2f(60.0), 3, 1.0);
var yarn = 0.5 + 0.5 * sin((uv.x - uv.y) * 4.0 * TAU * 5.0 + 2.0 * sin(a * TAU));
var h = pow(prof, 0.7) * 0.8 + yarn * 0.1 + (fib - 0.5) * 0.15;
var col = L(0.66, 0.6, 0.46) * (0.6 + 0.4 * prof) * (0.85 + 0.3 * (fib - 0.5)) * (0.92 + 0.16 * yarn);
var dirt = smoothstep(0.4, 0.8, fbm(uv, vec2f(3.0), 4, 2.0)); col = mix(col, L(0.25, 0.22, 0.18), dirt * 0.5 * (1.0 - prof * 0.5));
emit(col, 1.0, h, 0.45 + 0.55 * prof, 0.95, 0.0);
}
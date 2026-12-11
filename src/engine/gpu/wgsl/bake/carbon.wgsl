
fn surf(uv: vec2f) {
var p = uv * 12.0; var i = floor(p); var q = fract(p);
var warpTop = step(glmod(i.x - i.y + 400.0, 4.0), 1.5);
var prof = select(sin(q.y * 3.14159), sin(q.x * 3.14159), warpTop > 0.5);
var fib = select(fbm(uv, vec2f(12.0, 240.0), 2, 5.0), fbm(uv, vec2f(240.0, 12.0), 2, 1.0), warpTop > 0.5);
var h = 0.35 + 0.5 * pow(prof, 0.6) + (fib - 0.5) * 0.12;
var col = vec3f(0.035, 0.036, 0.04) * (0.7 + 0.6 * fib) * select(0.8, 1.0, warpTop > 0.5);
var big = fbm(uv, vec2f(2.0), 3, 2.0);
emit(col, 1.0, h, 0.6 + 0.4 * prof, 0.32 + (fib - 0.5) * 0.2 + (big - 0.5) * 0.1, 0.0);
}
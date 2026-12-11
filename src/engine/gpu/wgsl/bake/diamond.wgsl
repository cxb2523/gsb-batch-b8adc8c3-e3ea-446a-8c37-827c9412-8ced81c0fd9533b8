
fn surf(uv: vec2f) {
var p = uv * 12.0; var i = floor(p); var q = fract(p) - 0.5; var par = glmod(i.x + i.y, 2.0);
// Ternary → select(false_value, true_value, condition); both branches side-effect free
var d = select(vec2f(q.x - q.y, q.x + q.y), vec2f(q.x + q.y, q.x - q.y), par < 0.5) * 0.7071067811865476;
// f32 literals so const folding uses f32 (matches GLSL), not WGSL abstract float (f64)
var e = length(d * vec2f(1.0f / 0.46f, 1.0f / 0.13f));
var loz = (1.0 - smoothstep(0.55, 1.0, e)); var top = (1.0 - smoothstep(0.4, 0.75, e));
var big = fbm(uv, vec2f(2.0), 4, 1.0); var mid = fbm(uv, vec2f(16.0), 4, 2.0); var fine = fbm(uv, vec2f(200.0), 2, 3.0);
var wear = smoothstep(0.3, 0.7, big);
var grime = (1.0 - loz) * smoothstep(0.3, 0.65, fbm(uv, vec2f(8.0), 4, 4.0));
var sc = scr(uv, 20.0, 5.0, 0.02, 0.0, 6.3, 0.5);
var col = vec3f(0.42, 0.43, 0.45) * (0.85 + 0.3 * (mid - 0.5));
col = mix(col, vec3f(0.68, 0.69, 0.7), top * (0.4 + 0.6 * wear));
col = mix(col, L(0.22, 0.19, 0.16), grime * 0.8);
var rust = smoothstep(0.7, 0.86, fbm(uv, vec2f(10.0), 5, 6.0) + (fine - 0.5) * 0.12) * (1.0 - top) * (0.6 + 0.4 * fine); col = mix(col, L(0.42, 0.27, 0.16) * (0.7 + 0.6 * fine), rust);
var r = 0.5 + (mid - 0.5) * 0.15; r = mix(r, 0.22, top * (0.4 + 0.6 * wear)); r = mix(r, 0.85, grime); r = mix(r, 0.9, rust); r -= sc * 0.1;
var h = 0.2 + loz * 0.7 + (fine - 0.5) * 0.03 - sc * 0.03 * top;
emit(col, 1.0, h, mix(1.0, 0.6, (1.0 - smoothstep(1.0, 1.5, e)) * (1.0 - loz)), r, 1.0 - grime * 0.8 - rust * 0.9);
}
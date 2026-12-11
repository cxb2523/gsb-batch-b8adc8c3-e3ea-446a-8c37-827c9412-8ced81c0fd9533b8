
fn surf(uv: vec2f) {
var sv = fract(uv.y + 0.5) - 0.5; var v = abs(sv) * 2.0; var u = uv.x;
var zig = 0.03 * abs(fract(u * 10.0) - 0.5) * 2.0;
var g1 = (1.0 - smoothstep(0.02, 0.035, abs(v - 0.36 - zig))); var g0 = (1.0 - smoothstep(0.018, 0.03, abs(v - zig * 0.5)));
var lat = (1.0 - smoothstep(0.03, 0.06, abs(fract(u * 10.0 + v * 1.2 * sign(sv)) - 0.5))) * step(0.4, v) * step(v, 0.8);
var sipe = (1.0 - smoothstep(0.005, 0.012, abs(fract(u * 20.0 + v * 0.8) - 0.5))) * step(0.05, v) * step(v, 0.33);
var groove = sat(max(max(g0, g1), max(lat, sipe * 0.6)));
var side = smoothstep(0.84, 0.9, v);
var rib = (0.5 + 0.5 * cos(v * TAU * 14.0)) * side;
var fine = fbm(uv, vec2f(200.0, 120.0), 3, 1.0); var mid = fbm(uv, vec2f(10.0, 6.0), 4, 2.0);
var h = (1.0 - groove) * (1.0 - side) * 0.8 + side * (0.35 + rib * 0.1) + (fine - 0.5) * 0.04;
var dust = smoothstep(0.4, 0.75, fbm(uv, vec2f(4.0, 3.0), 5, 3.0));
var col = vec3f(0.022) * (0.8 + 0.5 * (mid - 0.5)); col = mix(col, L(0.22, 0.2, 0.17), dust * 0.25 + groove * (1.0 - side) * 0.2);
emit(col, 1.0, h, 1.0 - groove * 0.5 * (1.0 - side), 0.85 + (fine - 0.5) * 0.1 - side * 0.1, 0.0);
}
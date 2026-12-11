
fn surf(uv: vec2f) {
var n = 7.0; var a = (uv.x + uv.y) * n; var b = (uv.x - uv.y) * n;
var da = abs(fract(a) - 0.5); var db = abs(fract(b) - 0.5);
var rw = 0.044;
var over = select(-1.0, 1.0, glmod(floor(a) + floor(b), 2.0) < 0.5);
var pa = sqrt(max(0.0, 1.0 - (da / rw) * (da / rw))); var pb = sqrt(max(0.0, 1.0 - (db / rw) * (db / rw)));
var za = over * cos((fract(b) - 0.5) * 3.14159); var zb = -over * cos((fract(a) - 0.5) * 3.14159);
var ha = select(0.0, 0.45 + 0.2 * za + 0.3 * pa, da < rw); var hb = select(0.0, 0.45 + 0.2 * zb + 0.3 * pb, db < rw);
var px = U.uTexel * n * 1.41421;
var alpha = max(1.0 - smoothstep(rw - px * 0.5, rw + px * 0.5, da), 1.0 - smoothstep(rw - px * 0.5, rw + px * 0.5, db));
var fine = fbm(uv, vec2f(120.0), 3, 1.0);
var col = vec3f(0.6, 0.62, 0.64) * (0.8 + 0.3 * fine);
var rust = smoothstep(0.62, 0.75, fbm(uv, vec2f(9.0), 4, 3.0)); col = mix(col, L(0.42, 0.26, 0.15), rust * 0.8);
emit(col, alpha, max(ha, hb), 1.0, mix(0.4 + 0.2 * fine, 0.9, rust), 1.0 - rust * 0.9);
}
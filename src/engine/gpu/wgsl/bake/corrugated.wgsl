
fn surf(uv: vec2f) {
var w = uv.x * 10.0; var cz = 0.5 + 0.5 * cos(w * TAU);
var big = fbm(uv, vec2f(2.0), 4, 1.0); var fine = fbm(uv, vec2f(160.0, 480.0), 2, 3.0);
var streak = fbm(uv, vec2f(40.0, 1.0), 3, 6.0); var streak2 = fbm(uv, vec2f(10.0, 1.0), 3, 16.0);
var lapV = (1.0 - smoothstep(0.0015, 0.004, abs(uv.y - 0.012) * 2.286));
var lapZone = (1.0 - smoothstep(0.0, 0.32, (uv.y - 0.012) * 2.286)) * step(0.012, uv.y);       // drip end of the upper sheet
var fi = floor(w + 0.5); var onC = step(glmod(fi, 5.0), 0.5);
var fd = length(vec2f((w - fi) / 10.0 * 0.762, (uv.y - 0.5) * 2.286));
var fast = onC * (1.0 - smoothstep(0.006, 0.008, fd)); var washer = onC * (1.0 - smoothstep(0.011, 0.014, fd)) * (1.0 - fast);
var rg = fbm(uv, vec2f(90.0, 270.0), 3, 15.0);
var which = smoothstep(0.45, 0.7, fbm(uv, vec2f(3.0, 1.0), 3, 5.0));
var rust = smoothstep(0.5, 0.95, lapZone * which * (0.55 + 0.9 * streak) + (rg - 0.5) * 0.22) * (0.5 + 0.5 * rg);
var col = vec3f(0.43, 0.47, 0.52) * (0.9 + 0.2 * (big - 0.5)) * (0.95 + 0.1 * (streak2 - 0.5));
col = mix(col, vec3f(0.6, 0.62, 0.64), smoothstep(0.6, 0.9, streak) * 0.12);
var dirtV = (1.0 - cz) * smoothstep(0.4, 0.75, fbm(uv, vec2f(3.0, 2.0), 4, 7.0)) * 0.5;
col = mix(col, L(0.25, 0.24, 0.22), dirtV * 0.6);
col = mix(col, mix(L(0.24, 0.16, 0.12), L(0.42, 0.28, 0.17), rg), rust);
col = mix(col, vec3f(0.5, 0.52, 0.54), fast); col *= 1.0 - washer * 0.4;
col *= 1.0 - lapV * 0.5;
var h = cz * 0.9 + (fine - 0.5) * 0.008 + fast * 0.05 - lapV * 0.03;
var r = 0.5 + (streak2 - 0.5) * 0.14 + (big - 0.5) * 0.12; r = mix(r, 0.8, dirtV); r = mix(r, 0.92, rust);
emit(col, 1.0, h, mix(0.72, 1.0, smoothstep(0.0, 0.6, cz)) * (1.0 - lapV * 0.4), r, 0.72 * (1.0 - rust * 0.9) * (1.0 - dirtV * 0.6));
}
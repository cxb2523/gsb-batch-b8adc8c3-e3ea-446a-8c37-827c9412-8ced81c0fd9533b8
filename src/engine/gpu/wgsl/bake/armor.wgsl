
fn surf(uv: vec2f) {
var chip: f32; var stain: f32; var run: f32; paintDmg(uv, 0.5, &chip, &stain, &run);
var fine = fbm(uv, vec2f(200.0), 2, 1.0); var mid = fbm(uv, vec2f(14.0), 4, 2.0); var big = fbm(uv, vec2f(2.0), 4, 3.0);
var grime = smoothstep(0.45, 0.8, fbm(uv, vec2f(3.0, 4.0), 5, 4.0)); var sc = scr(uv, 14.0, 5.0, 0.008, 0.4, 6.3, 0.5);
var sub = smoothstep(0.5, 0.75, chip); var prim = smoothstep(0.15, 0.4, chip) * (1.0 - sub);
var nt = vec3f(0.0); var ta = 0.85 * (0.92 + 0.14 * (mid - 0.5) + 0.1 * (big - 0.5));
OV(&nt, &ta, L(0.2, 0.18, 0.15), grime * 0.07 * (0.5 + fine));
OV(&nt, &ta, vec3f(0.55), sc * 0.3);
OV(&nt, &ta, L(0.5, 0.5, 0.47), prim);
var wv = fbm(uv, vec2f(160.0, 8.0), 2, 6.0);
OV(&nt, &ta, L(0.4, 0.38, 0.33) * (0.6 + 0.8 * wv), sub);
var h = 0.6 + (fine - 0.5) * 0.04 + (mid - 0.5) * 0.03 - prim * 0.1 - sub * 0.25 - sc * 0.08;
var r = 0.36 + (mid - 0.5) * 0.1 + grime * 0.1 + sc * 0.15; r = mix(r, 0.6, prim); r = mix(r, 0.75, sub);
emit(nt, ta, h, 1.0 - sub * 0.2, r, 0.0);
}
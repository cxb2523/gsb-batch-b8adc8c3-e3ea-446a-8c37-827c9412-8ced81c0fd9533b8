
fn surf(uv: vec2f) {
var big = fbm(uv, vec2f(3.0), 5, 1.0); var mid = fbm(uv, vec2f(20.0), 4, 2.0); var fine = fbm(uv, vec2f(250.0), 2, 3.0); var mott = fbm(uv, vec2f(9.0), 5, 11.0);
var col = L(0.41, 0.445, 0.435) * (0.78 + 0.3 * big + 0.22 * (mott - 0.5));
col *= mix(vec3f(1.03, 1.0, 0.97), vec3f(0.95, 1.0, 1.03), fbm(uv, vec2f(2.0), 3, 19.0));
var ag = vor(uv * 180.0, vec2f(180.0), 12.0); col *= 1.0 + (ag.w - 0.5) * 0.14 * (1.0 - smoothstep(0.2, 0.5, ag.x));
var gloss = smoothstep(0.35, 0.62, fbm(uv, vec2f(5.0), 5, 4.0));          // sealer still intact
var lane = smoothstep(0.35, 0.65, fbm(uv, vec2f(1.0, 3.0), 3, 13.0));     // traffic lanes worn matt
var worn = sat(1.0 - gloss * 0.85 + lane * 0.45 - 0.15);
var sc1 = scr(uv, 14.0, 5.0, 0.012, 0.5, 6.3, 0.7); var sc2 = scr(uv, 40.0, 6.0, 0.02, 0.0, 6.3, 0.5);
var t1 = abs(uv.y - 0.31 - 0.06 * sin(uv.x * TAU)); var t2 = abs(uv.x - 0.62 - 0.09 * sin(uv.y * TAU + 1.0));
var t3 = abs(uv.y - 0.74 - 0.1 * sin(uv.x * TAU * 2.0 + 2.0)); var t4 = abs(uv.x - 0.2 - 0.05 * sin(uv.y * TAU + 4.0));
var tread = 0.6 + 0.4 * sin((uv.x + uv.y) * TAU * 90.0);
var tm = (1.0 - smoothstep(0.016, 0.022, t1)) * smoothstep(0.35, 0.6, fbm(uv, vec2f(8.0), 3, 7.0)) + (1.0 - smoothstep(0.014, 0.02, t2)) * smoothstep(0.4, 0.65, fbm(uv, vec2f(6.0), 3, 8.0))
         + (1.0 - smoothstep(0.018, 0.026, t3)) * smoothstep(0.45, 0.7, fbm(uv, vec2f(5.0), 3, 14.0)) + (1.0 - smoothstep(0.012, 0.018, t4)) * smoothstep(0.4, 0.65, fbm(uv, vec2f(7.0), 3, 15.0));
tm = sat(tm * tread);
col = mix(col, L(0.1, 0.1, 0.105), tm * 0.75);
col *= 1.0 - worn * 0.1; col = mix(col, col * 1.25, sc1 * 0.4);
var dirt = smoothstep(0.55, 0.85, fbm(uv, vec2f(2.0), 4, 9.0)); col = mix(col, L(0.3, 0.29, 0.26), dirt * 0.3);
var r = mix(0.1, 0.52, worn) + sc1 * 0.2 + sc2 * 0.15 + tm * 0.3 + dirt * 0.2 + (mid - 0.5) * 0.12 + (mott - 0.5) * 0.1;
var h = 0.5 + (fine - 0.5) * 0.05 + (mid - 0.5) * 0.06 - sc1 * 0.2 - sc2 * 0.08 + tm * 0.05 + (gloss - 0.5) * 0.03;
var chip = smoothstep(0.87, 0.9, fbm(uv, vec2f(14.0), 5, 10.0) + (fine - 0.5) * 0.06); col = mix(col, L(0.44, 0.44, 0.43) * (0.75 + 0.5 * fine), chip); h -= chip * 0.3; r = mix(r, 0.85, chip);
emit(col, 1.0, h, 1.0 - chip * 0.2, r, 0.0);
}
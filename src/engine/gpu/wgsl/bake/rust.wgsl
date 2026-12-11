
fn surf(uv: vec2f) {
var wu = uv + (vec2f(fbm(uv, vec2f(5.0), 3, 1.0), fbm(uv, vec2f(5.0), 3, 2.0)) - 0.5) * 0.08;
var n = fbm(wu, vec2f(6.0), 7, 3.0);
var fl = fbm(wu, vec2f(11.0), 6, 4.0);
var tf = fract(fl * 4.0); var layer = floor(fl * 4.0) / 4.0 + smoothstep(0.0, 0.45, tf) * 0.25;
var flakeEdge = (1.0 - smoothstep(0.0, 0.1, tf)) * smoothstep(0.4, 0.6, fbm(uv, vec2f(9.0), 3, 14.0));
var pv = vor(uv * 70.0, vec2f(70.0), 5.0); var pit = step(pv.z, 0.5) * (1.0 - smoothstep(0.03, 0.35 * pv.w + 0.05, pv.x));
var pv2 = vor(uv * 190.0, vec2f(190.0), 15.0); var speck = (1.0 - smoothstep(0.1, 0.35, pv2.x)) * step(pv2.z, 0.4);
var grain = fbm(uv, vec2f(220.0), 3, 6.0);
var scaleI = smoothstep(0.75, 0.8, fbm(wu, vec2f(4.0), 5, 7.0) + (grain - 0.5) * 0.1);
var h = 0.25 + layer * 0.4 + (n - 0.5) * 0.3 + (grain - 0.5) * 0.14 - pit * 0.2 + speck * 0.04;
h = mix(h, 0.8 + (grain - 0.5) * 0.04, scaleI);
var t = sat(layer * 0.5 + n * 0.55 + (grain - 0.5) * 0.35);
var c = mix(L(0.26, 0.17, 0.13), L(0.4, 0.25, 0.16), smoothstep(0.25, 0.6, t));
var bloom = smoothstep(0.55, 0.85, fbm(uv, vec2f(7.0), 5, 8.0));
c = mix(c, L(0.55, 0.34, 0.17), bloom * (0.35 + 0.65 * smoothstep(0.4, 0.7, t)));
c = mix(c, L(0.62, 0.45, 0.25), smoothstep(0.7, 0.95, fbm(uv, vec2f(34.0), 4, 18.0)) * 0.4);
c = mix(c, L(0.2, 0.14, 0.12), sat(flakeEdge * 0.6 + pit * 0.7));
c *= (0.8 + 0.4 * grain) * (0.9 + 0.2 * speck);
var streak = fbm(uv, vec2f(60.0, 2.0), 3, 9.0); c = mix(c, L(0.5, 0.31, 0.17), smoothstep(0.55, 0.8, streak) * 0.2);
c = mix(c, L(0.3, 0.3, 0.33) * (0.8 + 0.4 * grain), scaleI);
var r = 0.9 + (grain - 0.5) * 0.15 - bloom * 0.06; r = mix(r, 0.55, scaleI);
emit(c, 1.0, h, 1.0 - pit * 0.4 - flakeEdge * 0.25, r, scaleI * 0.35);
}
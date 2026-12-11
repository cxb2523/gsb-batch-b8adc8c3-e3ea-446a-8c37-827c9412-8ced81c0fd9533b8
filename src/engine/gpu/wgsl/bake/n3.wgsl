struct N3Out {
  nt: vec3f,
  ta: f32,
  h: f32,
  ao: f32,
  r: f32,
  m: f32,
}

fn evalN3(uv: vec2f, chip: f32, stain: f32, run: f32, shade: f32, baseR: f32) -> N3Out {
  var fine = fbm(uv, vec2f(260.0), 2, 1.0);
  var mid = fbm(uv, vec2f(16.0), 4, 2.0);
  var big = fbm(uv, vec2f(2.0), 4, 3.0);
  var chalk = smoothstep(0.3, 0.8, fbm(uv, vec2f(1.0, 2.0), 4, 4.0));
  var dirt = smoothstep(0.42, 0.85, fbm(uv, vec2f(3.0, 2.0), 5, 5.0));
  var vs1 = fbm(uv, vec2f(70.0, 1.0), 3, 6.0);
  var vs2 = fbm(uv, vec2f(22.0, 1.0), 3, 16.0);
  var vs3 = fbm(uv, vec2f(9.0, 2.0), 3, 17.0);
  var steel = smoothstep(0.55, 0.8, chip);
  var primer = smoothstep(0.15, 0.4, chip) * (1.0 - steel);
  var rustN = fbm(uv, vec2f(60.0), 4, 7.0);
  var fresh = steel * smoothstep(0.78, 0.86, fbm(uv, vec2f(25.0), 3, 8.0));
  var rustC = mix(L(0.2, 0.135, 0.105), L(0.36, 0.23, 0.15), rustN);
  rustC = mix(rustC, L(0.5, 0.33, 0.18), smoothstep(0.7, 0.95, fbm(uv, vec2f(120.0), 2, 9.0)) * 0.5);
  var nt = vec3f(0.0);
  var ta = shade * (0.9 + 0.2 * (mid - 0.5) + 0.2 * (big - 0.5));
  // dirt film: broad grime + fine and broad vertical wash streaks
  var df = sat(
    dirt * 0.3 +
    smoothstep(0.55, 0.85, vs1) * 0.3 * (0.4 + dirt) +
    smoothstep(0.55, 0.8, vs2) * 0.38 * (0.3 + dirt) +
    smoothstep(0.5, 0.8, vs3) * 0.2
  );
  var clean = smoothstep(0.6, 0.85, 1.0 - vs2) * 0.5; // rain-washed lighter streaks
  var rs = sat(stain * 0.7 + run * 0.85);
  ta *= 1.0 + clean * 0.08 - chalk * 0.06;
  OV(&nt, &ta, vec3f(0.72), chalk * 0.075 + clean * 0.02);
  OV(&nt, &ta, L(0.24, 0.22, 0.19), df * 0.42);
  OV(&nt, &ta, mix(L(0.3, 0.2, 0.14), L(0.44, 0.28, 0.16), rustN), rs * 0.5);
  OV(&nt, &ta, mix(L(0.5, 0.25, 0.2), L(0.55, 0.54, 0.5), 0.35), primer);
  OV(&nt, &ta, rustC, steel);
  OV(&nt, &ta, L(0.55, 0.55, 0.57), fresh);
  var h = 0.62 + (fine - 0.5) * 0.05 + (mid - 0.5) * 0.04;
  h = mix(h, 0.5, primer);
  h = mix(h, 0.36 + rustN * 0.14, steel);
  h += rs * 0.02 * rustN;
  var r = baseR + chalk * 0.26 + df * 0.3 - clean * 0.06 + (mid - 0.5) * 0.14 + (big - 0.5) * 0.1;
  r = mix(r, 0.75, primer);
  r = mix(r, 0.92, steel);
  r = mix(r, 0.35, fresh);
  r = mix(r, 0.72, rs * 0.6);
  var m = fresh * 0.95 + (steel - fresh) * 0.15;
  var ao = 1.0 - steel * 0.25 - primer * 0.1;
  return N3Out(nt, ta, h, ao, r, m);
}

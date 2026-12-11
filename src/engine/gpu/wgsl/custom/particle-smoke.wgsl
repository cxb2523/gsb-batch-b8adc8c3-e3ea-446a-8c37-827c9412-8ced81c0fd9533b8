// Fragment stage for smoke, dust, droplets — systems/particles/layer.ts smoke layer, premultiplied alpha.
// Smoke/dust: thin → single scatter (Henyey–Greenstein g 0.55, bright backlit edges); thick → atlas normal diffuse + ambient;
// sun lit in vertex via shadow map. Liquid: Fresnel env reflect + sun specular.
// Env matches scene materials: interior probe indoors, skip while capturing probe (no outdoor sky bleeding through walls).

const SMOKE_G = 0.55;

fn hgPhase(cosT: f32, g: f32) -> f32 {
  let d = 1.0 + g * g - 2.0 * g * cosT;
  return (1.0 - g * g) / (12.566371 * d * sqrt(d));
}

@fragment fn fs_main(in: PartOut) -> @location(0) vec4f {
  let t = textureSample(uTex, uTexSamp, in.uv);
  let toCam = frame.camPos.xyz - in.world;
  let dist = length(toCam);
  var a = t.a * in.tint.a;
  // Ground-hugging puff: fade part below ground height, no hard ground cut
  if (in.info.z < 1.5) { a *= smoothstep(0.0, 0.3 * in.info.w, in.world.y - in.info.y); }
  // Camera inside puff: fade within 0.5 m, no fullscreen smear or near-clip hard cut
  a *= smoothstep(0.2, 0.2 + max(0.3, in.info.w), dist);
  if (a < 0.003) { discard; }
  let V = toCam / max(dist, 1e-4);
  let n2 = t.rg * 2.0 - 1.0;
  let third = select(V, in.face, in.info.z > 1.5);
  let N = normalize(in.tanX * n2.x + in.tanY * n2.y + third * sqrt(max(0.0, 1.0 - dot(n2, n2))));
  let L = frame.sunDir.xyz;
  let interior = frame.env.z > 0.5;
  let envScale = select(frame.env.x * frame.envAux.x, 0.0, frame.envAux.z > 0.5);
  var col: vec3f;
  if (in.info.x > 0.5) {
    // Liquid: water F0 0.02. Transmission: droplet acts like ball lens — inverted surround, use blurriest env mip
    let F = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
    let refl = envSample(reflect(-V, N), 0.05, interior) * envScale;
    let through = envSample(N, 1.0, interior) * envScale * in.tint.rgb;
    let H = normalize(L + V);
    let glint = in.sun * pow(max(dot(N, H), 0.0), 120.0) * 2.0;
    col = mix(through, refl, F) + glint;
  } else {
    // Scatter angle between −L and V; forward scatter when looking toward sun
    let single = hgPhase(dot(-L, V), SMOKE_G);
    let diffuse = max(dot(N, L), 0.0) / 3.14159265;
    let ambient = envSample(N, 1.0, interior) * envScale;
    col = in.tint.rgb * (ambient + in.sun * mix(single, diffuse, t.b));
  }
  return vec4f(col * a, a);
}
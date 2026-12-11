
fn puddleMask(xz: vec2f) -> f32 {
  let a = sin(xz.x * 0.27 + cos(xz.y * 0.23)) * cos(xz.y * 0.31 - sin(xz.x * 0.19));
  let b = sin(xz.x * 0.71 - xz.y * 0.63) * 0.35;
  return smoothstep(-0.18, 0.55, a + b);
}

@fragment fn fs_main(in: V) -> @location(0) vec4f {
  let vUv = in.vUv;
  var col = max(tColorN(vUv).rgb, vec3f(0.0));
  let d = tDepthAt(vUv);
  let z = linZ(d);
  // Compute world position & geometric normal in uniform control flow for WGSL derivative rules.
  let vp = vec3f((vUv * 2.0 - 1.0) * u.cam.xy * z, -z);
  let camRot = mat3x3f(u.camWorld[0].xyz, u.camWorld[1].xyz, u.camWorld[2].xyz);
  let W = u.camPos.xyz + camRot * vp;
  let dWx = dpdx(W);
  let dWy = dpdy(W);
  let cN = cross(dWx, dWy);
  let cLen = length(cN);
  let Nw = select(vec3f(0.0, 1.0, 0.0), cN / max(cLen, 1e-6), cLen > 1e-6);

  if (!isViewmodel(vUv)) {
    let halfRes = u.res.xy;
    let hp = vUv * halfRes - 0.5;
    let f = fract(hp);
    let base = (floor(hp) + 0.5) / halfRes;
    let tx = 1.0 / halfRes;
    var ao = 0.0;
    var cs = 0.0;
    var vol = vec4f(0.0);
    var ws = 0.0;
    let zc = min(z, 300.0);
    for (var k = 0; k < 4; k++) {
      let o = vec2f(f32(k & 1), f32(k >> 1u));
      let uv = base + o * tx;
      let zh = min(tDepthHalfAt(uv).r, 300.0);
      var w = select(1.0 - f.x, f.x, o.x > 0.5) * select(1.0 - f.y, f.y, o.y > 0.5);
      w *= 1.0 / (0.015 + abs(zh - zc) / zc);
      w = max(w, 1e-5);
      let aoSample = tAON(uv);
      ao += aoSample.r * w;
      cs += aoSample.g * w;
      vol += tVolN(uv) * w;
      ws += w;
    }
    ao /= ws;
    cs /= ws;
    vol /= ws;
    if (u.sunCol.w > 0.5 && d < 0.99999) {
      let lit = smoothstep(0.16, 0.85, luma(col) * slExposure());
      let a = mix(1.0, ao, u.boxMax.w * (1.0 - 0.8 * lit));
      let c = mix(1.0, cs, 0.85);
      col *= mix(vec3f(a * c), vec3f(1.0), vec3f(0.0, 0.03, 0.07));
    }

    // Wet-asphalt Screen-Space Reflections (SSR): only when planar reflection is off (medium/low quality),
    // avoiding double-reflecting the apron at full resolution, and excluding all interior boxes.
    let boxCount = min(u32(u.opt.z + 0.5), 4u);
    var indoors = 0.0;
    for (var bi = 0u; bi < boxCount; bi++) {
      let inBox3 = step(u.boxes[bi * 2u].xyz, W) * step(W, u.boxes[bi * 2u + 1u].xyz);
      if (inBox3.x * inBox3.y * inBox3.z > 0.5) {
        indoors = 1.0;
        break;
      }
    }
    if (u.opt.y < 0.5 && d < 0.99999 && z > 0.6 && z < 48.0 && W.y > -0.18 && W.y < 0.16 && abs(Nw.y) > 0.92 && indoors < 0.5) {
      let Vw = normalize(W - u.camPos.xyz);
      let pm = puddleMask(W.xz);
      let rip = vec2f(
        sin(W.x * 11.0 + u.misc.w * 2.2) * cos(W.z * 9.0 - u.misc.w * 1.7),
        cos(W.x * 8.5 - u.misc.w * 1.9) * sin(W.z * 12.0 + u.misc.w * 2.4),
      ) * (0.014 * (1.0 - 0.55 * pm));
      let Nwet = normalize(vec3f(rip.x, 1.0, rip.y));
      let Rw = reflect(Vw, Nwet);
      let Rv = vec3f(dot(camRot[0], Rw), dot(camRot[1], Rw), dot(camRot[2], Rw));
      if (Rw.y > -0.04 && Rv.z < 0.25) {
        let jit = ign(in.clip.xy + vec2f(7.0, 13.0));
        var prevD = 0.0;
        var hitUv = vec2f(-1.0);
        for (var s = 0; s < 12; s++) {
          let frac = (f32(s) + 0.35 + 0.65 * jit) / 12.0;
          let marchD = 0.22 + frac * frac * 22.0;
          let Q = vp + Rv * marchD;
          let qDepth = -Q.z;
          if (qDepth <= 0.15) { break; }
          let qUv = (Q.xy / (u.cam.xy * qDepth)) * 0.5 + 0.5;
          if (qUv.x < 0.0 || qUv.x > 1.0 || qUv.y < 0.0 || qUv.y > 1.0) { break; }
          let hz = tDepthHalfAt(qUv).r;
          let diff = qDepth - hz;
          let stepSpan = max(0.35, (marchD - prevD) * 1.5);
          if (diff > 0.04 && diff < stepSpan && !isViewmodel(qUv)) {
            // 1-step midpoint refinement for cleaner reflection silhouette
            let midD = 0.5 * (prevD + marchD);
            let Qm = vp + Rv * midD;
            let qmDepth = -Qm.z;
            let qmUv = (Qm.xy / (u.cam.xy * max(qmDepth, 0.15))) * 0.5 + 0.5;
            let hm = tDepthHalfAt(clamp(qmUv, vec2f(0.001), vec2f(0.999))).r;
            hitUv = select(qUv, qmUv, qmDepth > hm + 0.02 && !isViewmodel(qmUv));
            break;
          }
          prevD = marchD;
        }
        if (hitUv.x >= 0.0) {
          let edge = min(min(hitUv.x, 1.0 - hitUv.x), min(hitUv.y, 1.0 - hitUv.y));
          let edgeFade = smoothstep(0.0, 0.1, edge);
          let distFade = 1.0 - smoothstep(26.0, 48.0, z);
          let backFade = 1.0 - smoothstep(-0.05, 0.25, Rv.z);
          let ndv = max(dot(-Vw, Nwet), 0.0);
          let fresnel = 0.08 + 0.44 * pow(1.0 - ndv, 3.5);
          let wSsr = fresnel * mix(0.35, 1.0, pm) * edgeFade * distFade * backFade;
          let reflCol = min(max(tColorN(hitUv).rgb, vec3f(0.0)), vec3f(5.0));
          col = col * (1.0 - wSsr * 0.48) + reflCol * (wSsr * 0.85);
        }
      }
    }

    if (u.g1.x > 0.5) {
      if (u.opt.w > 0.5) {
        let isSky = z > u.cam.w * 0.97;
        let rl = length(vec3f((vUv * 2.0 - 1.0) * u.cam.xy, -1.0));
        let dist = z * rl;
        let maxD = select(u.sunRad.w, u.sunRad.w * 0.55, isSky);
        let zSample = min(z, maxD / max(rl, 1e-4));
        let froxelNear = 0.5;
        let froxelFar = max(u.sunRad.w, 1.0);
        let slice = clamp(log(max(zSample, froxelNear) / froxelNear) / log(froxelFar / froxelNear), 0.0, 1.0);
        var fv = textureSampleLevel(tFroxel, linS, vec3f(tuv(vUv), slice), 0.0);
        if (!isSky && dist > u.sunRad.w) {
          let rd = normalize(camRot * vec3f((vUv * 2.0 - 1.0) * u.cam.xy, -1.0));
          let h1 = u.camPos.y + rd.y * u.sunRad.w;
          let h2 = u.camPos.y + rd.y * dist;
          let s1 = 0.30 + 0.70 * exp(-max(h1, 0.0) / 5.5);
          let s2 = 0.30 + 0.70 * exp(-max(h2, 0.0) / 5.5);
          let tau = u.amb.w * u.sunDir.w * (dist - u.sunRad.w) * 0.5 * (s1 + s2);
          let Tf = exp(-tau);
          let hcSky = horizonColorP(rd, u.sunDir.xyz, u.hor.xyz, u.horAway.xyz);
          let ambCol = mix(u.amb.xyz, hcSky * 0.55, 0.28);
          let hc = hcSky * 0.50 + ambCol * 0.6;
          fv = vec4f(fv.rgb + fv.a * hc * (1.0 - Tf), fv.a * Tf);
        }
        col = col * fv.a + fv.rgb;
      } else {
        col = col * vol.a + vol.rgb;
      }
    }
  }
  return vec4f(col, 1.0);
}
// js/sky.js: a nicer sky for high graphics quality (quality.js): a gradient dome (the horizon in the map's sky
// colour, which is also the fog colour, so the land still fades into it, and a deeper colour overhead), low-poly
// clouds drifting with the wind, and the sun where the light comes from. Low quality keeps the plain sky colour.
// Built once and only recoloured when the map or weather changes; the clouds are one instanced mesh.

import * as THREE from 'three';

const CLOUDS = 70, PUFFS = 5;                    // cloud clusters, puffs per cluster
const SPREAD = 6500, ALT = [700, 1300];          // around the middle of the map, height range
const R = Math.random;                           // only looks: never part of the simulation (rand.js)
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color();

export class Sky {
  constructor(scene, sunLight) {
    this.scene = scene;
    this.sunLight = sunLight;
    this.on = false;
    // the dome: a sphere seen from inside, coloured by height
    const geo = new THREE.SphereGeometry(9000, 32, 16);
    this.domeGeo = geo;
    const n = geo.attributes.position.count;
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(Math.max(1, n) * 3), 3));
    this.dome = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    this.dome.renderOrder = -1;
    // the sun and its glow
    this.sun = new THREE.Mesh(new THREE.SphereGeometry(160, 16, 8), new THREE.MeshBasicMaterial({ color: 0xfff4d6, fog: false }));
    this.glow = new THREE.Mesh(new THREE.SphereGeometry(520, 16, 8), new THREE.MeshBasicMaterial({ color: 0xffe9b8, transparent: true, opacity: 0.22, fog: false, depthWrite: false }));
    // clouds: flattened puffs in clusters
    // a little light of their own, so the undersides (lit by the dark ground colour of the sky light) are light grey, not black
    this.cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x8d97a3 });
    this.clouds = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 2), this.cloudMat, CLOUDS * PUFFS);
    this.clouds.frustumCulled = false;
    this.puffs = [];
    for (let c = 0; c < CLOUDS; c++) {
      const cx = (R() * 2 - 1) * SPREAD, cz = (R() * 2 - 1) * SPREAD, cy = ALT[0] + R() * (ALT[1] - ALT[0]), size = 60 + R() * 90;
      for (let k = 0; k < PUFFS; k++) {
        this.puffs.push({ x: cx + (R() - 0.5) * size * 2.2, y: cy + (R() - 0.5) * size * 0.3, z: cz + (R() - 0.5) * size * 1.2,
          s: size * (0.55 + R() * 0.6) });
      }
    }
    this.drift = 0;
    // stars for the Night weather: points high on a sphere around the camera
    const STARS = 700, sp = new Float32Array(STARS * 3);
    for (let i = 0; i < STARS; i++) {
      const u = R() * Math.PI * 2, v = 0.08 + R() * 0.92, r = 8600, c = Math.sqrt(1 - v * v);   // v = height (sine of the elevation)
      sp[i * 3] = Math.cos(u) * c * r; sp[i * 3 + 1] = v * r; sp[i * 3 + 2] = Math.sin(u) * c * r;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xe8eeff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85, depthWrite: false }));
    this.stars.renderOrder = -1;
    for (const o of [this.dome, this.sun, this.glow, this.clouds, this.stars]) { o.visible = false; scene.add(o); }
  }

  // the map's sky colour (also the fog colour) and its weather -> recolour the dome and the clouds
  setLook(skyHex, weather = 'clear') {
    const horizon = new THREE.Color(skyHex);
    const dark = { rain: 0.25, thunderstorm: 0.5, fog: 0, sandstorm: 0.1, night: 0.6 }[weather] || 0;
    // overhead: a clear blue on clear (and gusty) days, deep blue-violet at dusk, near black at night, grey otherwise
    const top = { clear: [0x2f6fc0, 0.55], gusts: [0x2f6fc0, 0.55], dusk: [0x2c2f72, 0.75], night: [0x03060f, 0.8] }[weather] || [0x56657a, 0.35];
    const zenith = new THREE.Color(skyHex).lerp(new THREE.Color(top[0]), top[1]);
    const pos = this.domeGeo.attributes.position, col = this.domeGeo.attributes.color;
    if (pos && col && col.array) {
      for (let i = 0; i < pos.count; i++) {
        const h = Math.max(0, pos.getY ? pos.getY(i) / 9000 : 0);       // 0 at the horizon, 1 straight up
        _c.copy(horizon).lerp(zenith, Math.pow(h, 0.6));
        col.array[i * 3] = _c.r; col.array[i * 3 + 1] = _c.g; col.array[i * 3 + 2] = _c.b;
      }
      col.needsUpdate = true;
    }
    // clouds: white on a clear day, greyer in rain, dark in a storm; the sun only on clear days
    const night = weather === 'night';                // night clouds: dark shapes against the stars
    if (this.cloudMat.color && this.cloudMat.color.setHex) this.cloudMat.color.setHex(night ? 0x2c3445 : dark > 0.4 ? 0x6c7480 : dark > 0 ? 0xb4bcc6 : 0xffffff);
    if (this.cloudMat.emissive && this.cloudMat.emissive.setHex) this.cloudMat.emissive.setHex(night ? 0x151a24 : dark > 0.4 ? 0x3a4048 : dark > 0 ? 0x6c747e : 0x8d97a3);
    this.sunVisible = weather === 'clear' || weather === 'gusts' || weather === 'dusk' || weather === 'night';
    // the sun: orange and big at dusk, a small pale moon at night
    const look = { dusk: [0xffb066, 0xff8a3c, 0.35, 1.3], night: [0xe4ebff, 0xa9bfff, 0.08, 0.55] }[weather] || [0xfff4d6, 0xffe9b8, 0.22, 1];
    if (this.sun.material.color && this.sun.material.color.setHex) this.sun.material.color.setHex(look[0]);
    if (this.glow.material.color && this.glow.material.color.setHex) this.glow.material.color.setHex(look[1]);
    this.glow.material.opacity = look[2];
    if (this.sun.scale && this.sun.scale.setScalar) { this.sun.scale.setScalar(look[3]); this.glow.scale.setScalar(look[3]); }
    this.starsVisible = weather === 'night';
    this.weather = weather;
    this.apply();
  }
  setEnabled(on) { this.on = on; this.apply(); }
  apply() {
    this.dome.visible = this.on;
    this.clouds.visible = this.on && this.weather !== 'fog';
    this.sun.visible = this.glow.visible = this.on && !!this.sunVisible;
    this.stars.visible = this.on && !!this.starsVisible;
  }

  // every frame: the dome and the sun stay around the camera; the clouds drift slowly
  update(dt, camera) {
    if (!this.on) return;
    this.dome.position.copy(camera.position);
    if (this.stars.visible) this.stars.position.copy(camera.position);
    const dir = _p.copy(this.sunLight.position).normalize();
    this.sun.position.copy(camera.position).addScaledVector(dir, 8000);
    this.glow.position.copy(this.sun.position);
    if (!this.clouds.visible) return;
    this.drift += dt * (this.weather === 'thunderstorm' ? 18 : 8);
    for (let i = 0; i < this.puffs.length; i++) {
      const p = this.puffs[i];
      let x = p.x + this.drift;
      x = ((x + SPREAD) % (2 * SPREAD) + 2 * SPREAD) % (2 * SPREAD) - SPREAD;     // wrap around the map
      _m.compose(_p.set(x, p.y, p.z), _q, _s.set(p.s, p.s * 0.45, p.s * 0.7));
      this.clouds.setMatrixAt(i, _m);
    }
    this.clouds.instanceMatrix.needsUpdate = true;
  }
}

import type { Material, Object3D, Scene } from 'three';
import { Group, Mesh, MeshStandardMaterial, SphereGeometry } from '../three/binds';
import { readDefined, addChildMesh, makeRibbonGeometry, makeBoxGeometry } from '../core/prelude';

interface ShowcasePost {
  damage: number;
  lowHealth: number;
  ads: number;
  flash: number;
  fade: number;
}
interface ShowcaseHost {
  mats: {
    get(name: string): Material | Material[];
    emissive(color: number, intensity: number): Material;
  };
  scene: Scene;
  camera: { position: { y: number } };
  render: { post: ShowcasePost };
}

const createRenderShowcase = function createRenderShowcase(ctx: ShowcaseHost) {
  const root = new Group();
  root.name = 'render-showcase';
  const addToRoot = (obj: Object3D) => (root.add(obj), obj),
    sphereGeo = new SphereGeometry(0.42, 48, 24);
  for (let row = 0; row < 2; row += 1) {
    for (let col = 0; col < 7; col += 1) {
      const sphereMat = new MeshStandardMaterial({
          color: row ? 12_170_408 : 8_006_172,
          roughness: 0.06 + col * 0.15,
          metalness: row ? 1 : 0,
        }),
        sphere = new Mesh(sphereGeo, sphereMat);
      sphere.position.set(-3.6 + col * 1.2, 0.42 + row * 1.05, row * -1.1);
      sphere.castShadow = sphere.receiveShadow = true;
      addToRoot(sphere);
    }
  }
  const materialBoxes: [string, number, number, number, number, number][] = [
    ['paint_orange', -5.2, 1.4, 1.3, 1.2, 2.2],
    ['steel_worn', 4.6, 1, 0.9, 1, 1.6],
    ['paint_teal', 5.6, 0.6, 2.4, 0.9, 3.6],
    ['concrete', -2.2, 0.5, 0.5, 2.6, 3.2],
  ];
  for (const [materialName, boxX, boxWidth, boxHeight, boxDepth, boxZ] of materialBoxes) {
    const mesh = addChildMesh(
      makeRibbonGeometry(boxWidth, boxHeight, boxDepth, 0.03, 'bottom'),
      ctx.mats.get(materialName),
    );
    mesh.position.set(boxX, 0, boxZ);
    mesh.rotation.y = boxX * 0.2;
    addToRoot(mesh);
  }
  for (let i = 0; i < 5; i += 1) {
    const crate = addChildMesh(
      makeRibbonGeometry(0.5, 0.5, 0.5, 0.02, 'bottom'),
      ctx.mats.get('wood_pallet'),
    );
    crate.position.set(0.5 + i * 0.52, 0, 3.4 + (i % 2) * 0.04);
    addToRoot(crate);
  }
  {
    const crate = addChildMesh(
      makeRibbonGeometry(0.5, 0.5, 0.5, 0.02, 'bottom'),
      ctx.mats.get('wood_pallet'),
    );
    crate.position.set(1.3, 0.5, 3.42);
    crate.rotation.y = 0.3;
    addToRoot(crate);
  }
  const wallMat = ctx.mats.get('concrete_dirty'),
    wallX = 9,
    wallHeight = 7.5,
    wallSpans = [
      [-14, -5.2],
      [-4.7, -1.6],
      [-1.1, 1.9],
      [2.4, 5.6],
      [6.3, 14],
    ];
  for (const [spanStartZ, spanEndZ] of wallSpans) {
    const wallSegment = addChildMesh(
      makeBoxGeometry(0.4, wallHeight, readDefined(spanEndZ) - readDefined(spanStartZ), 'bottom'),
      wallMat,
    );
    wallSegment.position.set(wallX, 0, (readDefined(spanStartZ) + readDefined(spanEndZ)) / 2);
    addToRoot(wallSegment);
  }
  {
    const wallBeam = addChildMesh(makeBoxGeometry(0.4, 1.2, 28, 'bottom'), wallMat);
    wallBeam.position.set(wallX, wallHeight, 0);
    addToRoot(wallBeam);
  }
  const shedBoxes = [
    [-12, 0, -9, 6, 4, 0.3],
    [-12, 0, -3, 6, 4, 0.3],
    [-15, 0, -6, 0.3, 4, 6.3],
    [-12, 4, -6, 6.6, 0.3, 6.6],
  ];
  for (const [partX, partY, partZ, partWidth, partHeight, partDepth] of shedBoxes) {
    const shedPart = addChildMesh(
      makeBoxGeometry(readDefined(partWidth), readDefined(partHeight), partDepth, 'bottom'),
      ctx.mats.get('steel_dark'),
    );
    shedPart.position.set(readDefined(partX), readDefined(partY), readDefined(partZ));
    addToRoot(shedPart);
  }
  {
    const lightBar = new Mesh(makeBoxGeometry(2.4, 0.06, 0.06), ctx.mats.emissive(16_756_832, 14));
    lightBar.position.set(-12, 3.6, -6);
    addToRoot(lightBar);
  }
  {
    const glowBulb = new Mesh(new SphereGeometry(0.06, 12, 8), ctx.mats.emissive(16_726_560, 30));
    glowBulb.position.set(4.6, 1.02, 1.6);
    addToRoot(glowBulb);
  }
  return (
    ctx.scene.add(root),
    {
      cam: [-8.5, 1.7, 4.2],
      target: [3, 1.5, 0.4],
      update: (): void => {
        const post = ctx.render.post,
          previewMode = Math.round(ctx.camera.position.y * 1e3) % 10;
        post.damage = previewMode === 1 ? 0.8 : 0;
        post.lowHealth = previewMode === 2 ? 0.85 : 0;
        post.ads = previewMode === 3 ? 1 : 0;
        post.flash = previewMode === 4 ? 0.35 : 0;
        post.fade = previewMode === 5 ? 0.5 : 0;
      },
    }
  );
};
export { createRenderShowcase };

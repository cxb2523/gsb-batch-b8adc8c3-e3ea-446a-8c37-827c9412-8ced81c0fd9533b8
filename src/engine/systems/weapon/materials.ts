import { Color, Mesh, MeshStandardMaterial } from '../../three/binds';
import type { BufferGeometry, Material } from 'three';
import { rifleDetail } from './viewmodel';
import type { WeaponWorld } from './types';

export const makeWeaponMesh = (geometry: BufferGeometry, material: Material): Mesh => {
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
};

export interface WeaponMaterials {
  matAnodised: MeshStandardMaterial;
  matMatte: MeshStandardMaterial;
  matPhosphate: MeshStandardMaterial;
  matPolymer: MeshStandardMaterial;
  matWood: MeshStandardMaterial;
  matCerakote: MeshStandardMaterial;
  furnitureMat: {
    readonly polymer: MeshStandardMaterial;
    readonly wood: MeshStandardMaterial;
    readonly cerakote: MeshStandardMaterial;
  };
  matBrass: Material;
  gloveMaterial: Material;
  armorMaterial: Material;
  selectorMat: MeshStandardMaterial;
}

export function createWeaponMaterials(mats: WeaponWorld['mats']): WeaponMaterials {
  const matScale: Record<string, number> = {
    anodized_black: 2,
    gunmetal: 2,
    brass: 4,
    glove_fabric: 3,
    rubber: 4,
  };
  const getMat = (materialName: string) =>
    mats.get(materialName, {
      triplanar: true,
      vertexColors: true,
      scale: matScale[materialName] ?? 1,
    });

  // Shared PBR weapon materials with procedural rifleDetail surface breakup.
  const matAnodised = new MeshStandardMaterial({
    color: new Color(0.05, 0.053, 0.06),
    roughness: 0.34,
    metalness: 0.55,
    vertexColors: true,
  });
  matAnodised.name = 'rifle_anodised';
  rifleDetail(matAnodised, 0);

  const matMatte = new MeshStandardMaterial({
    color: 16_777_215,
    roughness: 0.92,
    metalness: 0,
    vertexColors: true,
  });
  matMatte.name = 'rifle_matte';

  const matPhosphate = new MeshStandardMaterial({
    color: new Color(0.065, 0.064, 0.066),
    roughness: 0.46,
    metalness: 0.78,
    vertexColors: true,
  });
  matPhosphate.name = 'rifle_phosphate';
  rifleDetail(matPhosphate, 1);

  const matPolymer = new MeshStandardMaterial({
    color: new Color(0.04, 0.041, 0.043),
    roughness: 0.62,
    metalness: 0,
    vertexColors: true,
  });
  matPolymer.name = 'rifle_polymer';
  rifleDetail(matPolymer, 2);

  // Oiled wood furniture: warmer, glossier, a dielectric whose albedo comes from the vertex tone and the grain
  const matWood = new MeshStandardMaterial({
    color: new Color(0.026, 0.028, 0.034),
    roughness: 0.48,
    metalness: 0,
    vertexColors: true,
  });
  matWood.name = 'rifle_wood';
  rifleDetail(matWood, 3);

  // Cerakote / baked paint over a chassis: satin, a hint of metal flake showing through
  const matCerakote = new MeshStandardMaterial({
    color: new Color(0.05, 0.05, 0.048),
    roughness: 0.55,
    metalness: 0.08,
    vertexColors: true,
  });
  matCerakote.name = 'rifle_cerakote';
  rifleDetail(matCerakote, 4);

  const furnitureMat = { polymer: matPolymer, wood: matWood, cerakote: matCerakote } as const;

  const matBrass = getMat('brass');
  const gloveMaterial = getMat('glove_fabric');
  const armorMaterial = getMat('rubber');
  const selectorMat = new MeshStandardMaterial({
    color: new Color(0.16, 0.16, 0.15),
    roughness: 0.32,
    metalness: 0.8,
  });

  return {
    matAnodised,
    matMatte,
    matPhosphate,
    matPolymer,
    matWood,
    matCerakote,
    furnitureMat,
    matBrass,
    gloveMaterial,
    armorMaterial,
    selectorMat,
  };
}

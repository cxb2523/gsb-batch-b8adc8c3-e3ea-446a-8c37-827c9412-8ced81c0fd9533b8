import { GreaterEqualStencilFunc, KeepStencilOp, ReplaceStencilOp, type Material, type Object3D } from 'three';

/**
 * Draws garments worn over one another in their order, whatever the simulation says. Two cloths
 * (two `addCloth` calls) do not collide with each other, so the one worn underneath can come
 * through the one on top. This hides that in the drawing: wherever a garment is seen, the ones
 * worn under it are not drawn over it, however far through they have come.
 *
 *   const renderer = new THREE.WebGLRenderer({ stencil: true });
 *   layerGarments([skirtSurface.mesh, shirtSurface.mesh, jacketSurface.mesh]); // innermost first
 *   layerGarments([skirtSurface.mesh]); // the shirt is taken off: the skirt is drawn on its own again
 *
 * The outermost garment is drawn first and marks its pixels in the stencil buffer; each one under
 * it is drawn after it and only where no garment above it has been. Everything else in the scene
 * is still sorted by depth, so an arm in front of the shirt covers it as before. It needs a
 * renderer with a stencil buffer, the garments opaque, and one material per garment (the settings
 * are on the material). Call it again when a mesh is replaced (after a cut, a new SmoothSurface)
 * or when a garment is taken off: the call configures exactly the meshes it is given and clears
 * the stencil settings on materials it no longer has, so a removed garment leaves no stencil
 * state behind.
 *
 * What it gets wrong: an inner garment that is rightly in front of an outer one with nothing
 * between them (a skirt blown up over the shirt) is hidden behind it too.
 */
const LAYERED = new Map<Material, Object3D>();

export function layerGarments(meshes: (Object3D & { material: Material | Material[] })[], renderOrder = 1): void {
  const count = meshes.length;
  const present = new Set<Material>();
  meshes.forEach((mesh, index) => {
    const rank = index + 1; // the outermost has the highest
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (count < 2) {
      // A single garment is an ordinary mesh again: no stencil test, normal depth ordering.
      mesh.renderOrder = 0;
      for (const material of materials) {
        material.stencilWrite = false;
        LAYERED.delete(material);
      }
      return;
    }
    mesh.renderOrder = renderOrder + count - rank; // the outermost is drawn first
    for (const material of materials) {
      present.add(material);
      LAYERED.set(material, mesh);
      material.stencilWrite = true;
      material.stencilRef = rank;
      material.stencilFunc = GreaterEqualStencilFunc; // drawn where no garment above it has been; over itself, depth decides
      material.stencilFail = KeepStencilOp;
      material.stencilZFail = KeepStencilOp;
      material.stencilZPass = ReplaceStencilOp;
    }
  });
  // A material this call had set up but no longer has a garment for (the shirt was removed, or
  // its surface was replaced by a cut) is returned to ordinary drawing. The mesh recorded with it
  // may already be detached and disposed; touching its render order is harmless.
  for (const [material, mesh] of LAYERED) {
    if (present.has(material)) continue;
    material.stencilWrite = false;
    mesh.renderOrder = 0;
    LAYERED.delete(material);
  }
}

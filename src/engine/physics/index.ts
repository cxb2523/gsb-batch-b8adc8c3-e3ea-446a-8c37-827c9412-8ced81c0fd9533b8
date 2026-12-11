import { Vector3 } from '../three/binds';
import type { GameContext } from '../context';
import { resolveLevelDef } from '../world/levels';
import { readDefined, createRng } from '../core/prelude';
import { runVariations } from '../core/run-variations';

/** Tallest ledge a walker steps up without jumping (m): the player capsule and the enemy nav grid. */
const PLAYER_STEP_HEIGHT = 0.42;

/**
 * Max A* nodes expanded. Measured after the map grew to 140 × 170 m (2026-11-23): full-width paths 5.6–11 ms,
 * paths within enemy sight (45 m) ~1 ms. 30k covers all existing routes; worst case ~12 ms.
 */
const NAV_MAX_EXPANDED = 30_000;
/** Nav grid cell size (m). */
const NAV_CELL = 0.5;
/** Obstacle expansion on the nav grid; also the non-walkable margin along the quay edge (m). */
const NAV_CLEARANCE = 0.5;

interface PhysBox {
  min: Vector3;
  max: Vector3;
  surface: string;
  tag: string;
  noNav: boolean;
  bulletOnly: boolean;
  playerOnly: boolean;
}
interface BoxOpts {
  surface?: string;
  tag?: string;
  noNav?: unknown;
  bulletOnly?: unknown;
  playerOnly?: unknown;
}
type VecIn = Vector3 | readonly number[];
interface LevelSurface {
  groundSurfaceAt?: (x: number, z: number) => string;
}
function createPhysics(raw: GameContext) {
  // Nav random points (enemy patrol, repositioning) use a dedicated RNG tied to this run's seed so the same seed walks the same way (eval bench pairs by seed).
  // Do not take from ctx.rng: that would change spawns after the same seed.
  const navRand = createRng(runVariations.seed * 53 + 11);
  const ctx = { level: raw.level as LevelSurface | undefined };
  const terrain = resolveLevelDef(raw.params).terrain;
  const navMinX = terrain.nav.min[0],
    navMinZ = terrain.nav.min[1],
    navCols = Math.round((terrain.nav.max[0] - navMinX) / NAV_CELL),
    navRows = Math.round((terrain.nav.max[1] - navMinZ) / NAV_CELL);
  const boxes: PhysBox[] = [];
  let navDirty = true,
    navBlocked = new Uint8Array(navCols * navRows);
  const physics = {
    boxes: boxes,
    terrain,
    bounds: {
      min: new Vector3(terrain.min[0], 0, terrain.min[1]),
      max: new Vector3(terrain.max[0], 30, terrain.max[1]),
    },
    addBox(cornerA: VecIn, cornerB: VecIn, opts: BoxOpts = {}) {
      const a = asVector3(cornerA),
        b = asVector3(cornerB),
        box = {
          min: new Vector3(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.min(a.z, b.z)),
          max: new Vector3(Math.max(a.x, b.x), Math.max(a.y, b.y), Math.max(a.z, b.z)),
          surface: opts.surface || 'concrete',
          tag: opts.tag || '',
          noNav: Boolean(opts.noNav),
          bulletOnly: Boolean(opts.bulletOnly),
          playerOnly: Boolean(opts.playerOnly),
        };
      return (boxes.push(box), (navDirty = true), box);
    },
    removeBox(box: PhysBox): void {
      const index = boxes.indexOf(box);
      if (index >= 0) {
        boxes.splice(index, 1);
        navDirty = true;
      }
    },
    build(): void {
      rebuildNavGrid();
    },
    raycast(
      origin: { x: number; y: number; z: number },
      dir: { x: number; y: number; z: number },
      maxDist: number = 500,
    ) {
      let tNearest = maxDist,
        hitBox = null,
        hitAxis = -1,
        hitSign = 0,
        planeKind = 0;
      const ox = origin.x,
        oy = origin.y,
        oz = origin.z,
        dx = dir.x,
        dy = dir.y,
        dz = dir.z;
      if (dy < -1e-6) {
        const tGround = (terrain.groundY - oy) / dy;
        if (tGround > 0 && tGround < tNearest) {
          if (ox + dx * tGround <= terrain.quayX) {
            tNearest = tGround;
            planeKind = 1;
          } else {
            const tSea = (terrain.seaY - oy) / dy;
            if (tSea > 0 && tSea < tNearest) {
              tNearest = tSea;
              planeKind = 2;
            }
          }
        }
      }
      const invDx = dx === 0 ? 1 / 0 : 1 / dx,
        invDy = dy === 0 ? 1 / 0 : 1 / dy,
        invDz = dz === 0 ? 1 / 0 : 1 / dz;
      for (let i = 0; i < boxes.length; i += 1) {
        const box = boxes[i];
        if (!box || box.playerOnly) {
          continue;
        }
        let tEnter = 0,
          tExit = tNearest,
          enterAxis = -1,
          enterSign = 0,
          tNear,
          tFar;
        if (dx !== 0) {
          tNear = (box.min.x - ox) * invDx;
          tFar = (box.max.x - ox) * invDx;
          let sign = -1;
          if (tNear > tFar) {
            const swap = tNear;
            tNear = tFar;
            tFar = swap;
            sign = 1;
          }
          if (tNear > tEnter) {
            tEnter = tNear;
            enterAxis = 0;
            enterSign = sign;
          }
          if (tFar < tExit) {
            tExit = tFar;
          }
          if (tEnter > tExit) {
            continue;
          }
        } else if (ox < box.min.x || ox > box.max.x) {
          continue;
        }
        if (dy !== 0) {
          tNear = (box.min.y - oy) * invDy;
          tFar = (box.max.y - oy) * invDy;
          let sign = -1;
          if (tNear > tFar) {
            const swap = tNear;
            tNear = tFar;
            tFar = swap;
            sign = 1;
          }
          if (tNear > tEnter) {
            tEnter = tNear;
            enterAxis = 1;
            enterSign = sign;
          }
          if (tFar < tExit) {
            tExit = tFar;
          }
          if (tEnter > tExit) {
            continue;
          }
        } else if (oy < box.min.y || oy > box.max.y) {
          continue;
        }
        if (dz !== 0) {
          tNear = (box.min.z - oz) * invDz;
          tFar = (box.max.z - oz) * invDz;
          let sign = -1;
          if (tNear > tFar) {
            const swap = tNear;
            tNear = tFar;
            tFar = swap;
            sign = 1;
          }
          if (tNear > tEnter) {
            tEnter = tNear;
            enterAxis = 2;
            enterSign = sign;
          }
          if (tFar < tExit) {
            tExit = tFar;
          }
          if (tEnter > tExit) {
            continue;
          }
        } else if (oz < box.min.z || oz > box.max.z) {
          continue;
        }
        if (!(enterAxis < 0)) {
          tNearest = tEnter;
          hitBox = box;
          hitAxis = enterAxis;
          hitSign = enterSign;
          planeKind = 0;
        }
      }
      if (!hitBox && !planeKind) {
        return null;
      }
      const point = new Vector3(ox + dx * tNearest, oy + dy * tNearest, oz + dz * tNearest);
      if (planeKind) {
        return {
          dist: tNearest,
          point: point,
          normal: new Vector3(0, 1, 0),
          surface:
            planeKind === 2
              ? 'water'
              : ctx.level && ctx.level.groundSurfaceAt
                ? ctx.level.groundSurfaceAt(point.x, point.z)
                : 'concrete',
          box: null,
        };
      }
      if (!hitBox) {
        return null;
      }
      const normal = new Vector3();
      return (
        normal.setComponent(hitAxis, hitSign),
        {
          dist: tNearest,
          point: point,
          normal: normal,
          surface: hitBox.surface,
          box: hitBox,
        }
      );
    },
    lineOfSight(fromIn: VecIn, toIn: VecIn): boolean {
      const ox = 'x' in fromIn ? fromIn.x : (fromIn[0] ?? 0);
      const oy = 'x' in fromIn ? fromIn.y : (fromIn[1] ?? 0);
      const oz = 'x' in fromIn ? fromIn.z : (fromIn[2] ?? 0);
      const tx = 'x' in toIn ? toIn.x : (toIn[0] ?? 0);
      const ty = 'x' in toIn ? toIn.y : (toIn[1] ?? 0);
      const tz = 'x' in toIn ? toIn.z : (toIn[2] ?? 0);
      const rx = tx - ox;
      const ry = ty - oy;
      const rz = tz - oz;
      const dist = Math.hypot(rx, ry, rz);
      if (dist < 1e-4) return true;
      const maxDist = dist - 0.05;
      if (maxDist <= 0) return true;
      const invLen = 1 / dist;
      const dx = rx * invLen;
      const dy = ry * invLen;
      const dz = rz * invLen;
      if (dy < -1e-6) {
        const tGround = (terrain.groundY - oy) / dy;
        if (tGround > 0 && tGround < maxDist) {
          if (ox + dx * tGround <= terrain.quayX) return false;
          const tSea = (terrain.seaY - oy) / dy;
          if (tSea > 0 && tSea < maxDist) return false;
        }
      }
      const invDx = dx === 0 ? Infinity : 1 / dx;
      const invDy = dy === 0 ? Infinity : 1 / dy;
      const invDz = dz === 0 ? Infinity : 1 / dz;
      for (let i = 0; i < boxes.length; i += 1) {
        const box = boxes[i];
        if (!box || box.playerOnly) continue;
        let tEnter = 0;
        let tExit = maxDist;
        let entered = false;
        if (dx !== 0) {
          let tNear = (box.min.x - ox) * invDx;
          let tFar = (box.max.x - ox) * invDx;
          if (tNear > tFar) {
            const s = tNear;
            tNear = tFar;
            tFar = s;
          }
          if (tNear > tEnter) {
            tEnter = tNear;
            entered = true;
          }
          if (tFar < tExit) tExit = tFar;
          if (tEnter > tExit) continue;
        } else if (ox < box.min.x || ox > box.max.x) {
          continue;
        }
        if (dy !== 0) {
          let tNear = (box.min.y - oy) * invDy;
          let tFar = (box.max.y - oy) * invDy;
          if (tNear > tFar) {
            const s = tNear;
            tNear = tFar;
            tFar = s;
          }
          if (tNear > tEnter) {
            tEnter = tNear;
            entered = true;
          }
          if (tFar < tExit) tExit = tFar;
          if (tEnter > tExit) continue;
        } else if (oy < box.min.y || oy > box.max.y) {
          continue;
        }
        if (dz !== 0) {
          let tNear = (box.min.z - oz) * invDz;
          let tFar = (box.max.z - oz) * invDz;
          if (tNear > tFar) {
            const s = tNear;
            tNear = tFar;
            tFar = s;
          }
          if (tNear > tEnter) {
            tEnter = tNear;
            entered = true;
          }
          if (tFar < tExit) tExit = tFar;
          if (tEnter > tExit) continue;
        } else if (oz < box.min.z || oz > box.max.z) {
          continue;
        }
        if (entered) return false;
      }
      return true;
    },
    groundHeight(x: number, z: number, maxY: number = 50): number {
      let topY = x <= terrain.quayX ? terrain.groundY : terrain.seaY;
      for (let i = 0; i < boxes.length; i += 1) {
        const box = boxes[i];
        if (!box) {
          continue;
        }
        if (!box.bulletOnly) {
          if (
            x >= box.min.x &&
            x <= box.max.x &&
            z >= box.min.z &&
            z <= box.max.z &&
            box.max.y <= maxY &&
            box.max.y > topY
          ) {
            topY = box.max.y;
          }
        }
      }
      return topY;
    },
    moveCapsule(
      pos: { x: number; y: number; z: number },
      vel: { x: number; y: number; z: number },
      dt: number,
      radius: number = 0.32,
      height: number = 1.8,
      canStep: boolean = true,
    ) {
      const result = {
          onGround: false,
          hitWall: false,
          hitCeil: false,
          surface: 'concrete',
        },
        moveX = vel.x * dt,
        moveZ = vel.z * dt,
        steps = Math.max(1, Math.ceil(Math.hypot(moveX, moveZ) / (radius * 0.6))),
        startY = pos.y;
      for (let step = 0; step < steps; step += 1) {
        pos.x += moveX / steps;
        pos.z += moveZ / steps;
        for (let pass = 0; pass < 3; pass += 1) {
          let pushed = false;
          for (let i = 0; i < boxes.length; i += 1) {
            const box = boxes[i];
            if (!box) {
              continue;
            }
            if (
              box.bulletOnly ||
              box.max.y <= pos.y + (canStep ? PLAYER_STEP_HEIGHT : 0.08) ||
              box.min.y >= pos.y + height
            ) {
              continue;
            }
            const nearestX = Math.max(box.min.x, Math.min(box.max.x, pos.x)),
              nearestZ = Math.max(box.min.z, Math.min(box.max.z, pos.z));
            let pushX = pos.x - nearestX,
              pushZ = pos.z - nearestZ;
            const distSq = pushX * pushX + pushZ * pushZ;
            if (!(distSq >= radius * radius)) {
              if (distSq > 1e-10) {
                const dist = Math.sqrt(distSq),
                  depth = radius - dist;
                pushX /= dist;
                pushZ /= dist;
                pos.x += pushX * depth;
                pos.z += pushZ * depth;
                const velAlongNormal = vel.x * pushX + vel.z * pushZ;
                if (velAlongNormal < 0) {
                  vel.x -= pushX * velAlongNormal;
                  vel.z -= pushZ * velAlongNormal;
                }
              } else {
                const toMinX = pos.x - box.min.x,
                  toMaxX = box.max.x - pos.x,
                  toMinZ = pos.z - box.min.z,
                  toMaxZ = box.max.z - pos.z,
                  nearestFaceDist = Math.min(toMinX, toMaxX, toMinZ, toMaxZ);
                if (nearestFaceDist === toMinX) {
                  pos.x = box.min.x - radius;
                  if (vel.x > 0) {
                    vel.x = 0;
                  }
                } else {
                  if (nearestFaceDist === toMaxX) {
                    pos.x = box.max.x + radius;
                    if (vel.x < 0) {
                      vel.x = 0;
                    }
                  } else {
                    if (nearestFaceDist === toMinZ) {
                      pos.z = box.min.z - radius;
                      if (vel.z > 0) {
                        vel.z = 0;
                      }
                    } else {
                      pos.z = box.max.z + radius;
                      if (vel.z < 0) {
                        vel.z = 0;
                      }
                    }
                  }
                }
              }
              pushed = true;
              result.hitWall = true;
            }
          }
          if (!pushed) {
            break;
          }
        }
      }
      const nextY = pos.y + vel.y * dt,
        footRadius = radius * 0.7;
      let floorY = pos.x <= terrain.quayX + footRadius ? terrain.groundY : -50,
        floorSurface = null,
        ceilY = 1 / 0;
      const stepTop = startY + (canStep ? PLAYER_STEP_HEIGHT : 0.08) + 1e-4;
      for (let i = 0; i < boxes.length; i += 1) {
        const box = boxes[i];
        if (!box) {
          continue;
        }
        if (
          !(
            box.bulletOnly ||
            pos.x + footRadius < box.min.x ||
            pos.x - footRadius > box.max.x ||
            pos.z + footRadius < box.min.z ||
            pos.z - footRadius > box.max.z
          )
        ) {
          if (box.max.y <= stepTop && box.max.y > floorY) {
            floorY = box.max.y;
            floorSurface = box.surface;
          }
          if (box.min.y >= startY + height - 0.05 && box.min.y < ceilY) {
            ceilY = box.min.y;
          }
        }
      }
      return (
        vel.y > 0 && nextY + height > ceilY
          ? ((pos.y = ceilY - height), (vel.y = 0), (result.hitCeil = true))
          : nextY <= floorY
            ? ((pos.y = floorY), vel.y < 0 && (vel.y = 0), (result.onGround = true))
            : canStep && vel.y <= 0 && nextY - floorY < PLAYER_STEP_HEIGHT
              ? ((pos.y = floorY), (vel.y = 0), (result.onGround = true))
              : (pos.y = nextY),
        result.onGround &&
          (result.surface =
            floorSurface ||
            (ctx.level && ctx.level.groundSurfaceAt
              ? ctx.level.groundSurfaceAt(pos.x, pos.z)
              : 'concrete')),
        result
      );
    },
    nav: {
      cell: NAV_CELL,
      isWalkable(x: number, z: number): boolean {
        ensureNavGrid();
        const cell = cellAt(x, z);
        return cell >= 0 && !navBlocked[cell];
      },
      findPath(from: { x: number; z: number }, to: { x: number; z: number }) {
        ensureNavGrid();
        const startCell = nearestWalkable(from.x, from.z),
          goalCell = nearestWalkable(to.x, to.z);
        if (startCell < 0 || goalCell < 0) {
          return null;
        }
        if (startCell === goalCell) {
          return [new Vector3(to.x, 0, to.z)];
        }
        const cells = findCellPath(startCell, goalCell);
        if (!cells) {
          return null;
        }
        const waypoints = [];
        let anchor = 0;
        for (; anchor < cells.length - 1;) {
          let next = anchor + 1;
          for (let probe = cells.length - 1; probe > anchor + 1; probe -= 1) {
            if (gridLineClear(readDefined(cells[anchor]), readDefined(cells[probe]))) {
              next = probe;
              break;
            }
          }
          waypoints.push(cellCenter(readDefined(cells[next])));
          anchor = next;
        }
        return (
          cellAt(to.x, to.z) === goalCell &&
            waypoints.length &&
            readDefined(waypoints[waypoints.length - 1]).set(to.x, 0, to.z),
          waypoints
        );
      },
      randomPoint(center: { x: number; z: number }, radius: number): Vector3 {
        ensureNavGrid();
        for (let attempt = 0; attempt < 24; attempt += 1) {
          const angle = navRand() * 6.2832,
            r = Math.sqrt(navRand()) * radius,
            x = center.x + Math.cos(angle) * r,
            z = center.z + Math.sin(angle) * r,
            cell = cellAt(x, z);
          if (cell >= 0 && !navBlocked[cell]) {
            return new Vector3(x, 0, z);
          }
        }
        const fallback = nearestWalkable(center.x, center.z);
        return fallback >= 0 ? cellCenter(fallback) : new Vector3(center.x, 0, center.z);
      },
      clearLine(from: { x: number; z: number }, to: { x: number; z: number }): boolean {
        ensureNavGrid();
        const fromCell = cellAt(from.x, from.z),
          toCell = cellAt(to.x, to.z);
        return fromCell >= 0 && toCell >= 0 && gridLineClear(fromCell, toCell);
      },
      _grid: () => (
        ensureNavGrid(),
        {
          blocked: navBlocked,
          w: navCols,
          h: navRows,
          minX: navMinX,
          minZ: navMinZ,
          cell: NAV_CELL,
        }
      ),
    },
  };
  function ensureNavGrid(): void {
    if (navDirty) {
      rebuildNavGrid();
    }
  }
  function rebuildNavGrid(): void {
    navBlocked = new Uint8Array(navCols * navRows);
    navDirty = false;
    for (const box of boxes) {
      if (box.noNav || box.bulletOnly || box.max.y < PLAYER_STEP_HEIGHT + 0.05 || box.min.y > 1.5) {
        continue;
      }
      const col0 = Math.max(0, Math.floor((box.min.x - NAV_CLEARANCE - navMinX) / NAV_CELL)),
        col1 = Math.min(navCols - 1, Math.floor((box.max.x + NAV_CLEARANCE - navMinX) / NAV_CELL)),
        row0 = Math.max(0, Math.floor((box.min.z - NAV_CLEARANCE - navMinZ) / NAV_CELL)),
        row1 = Math.min(navRows - 1, Math.floor((box.max.z + NAV_CLEARANCE - navMinZ) / NAV_CELL));
      for (let row = row0; row <= row1; row += 1) {
        for (let col = col0; col <= col1; col += 1) {
          navBlocked[row * navCols + col] = 1;
        }
      }
    }
    for (let row = 0; row < navRows; row += 1) {
      for (let col = 0; col < navCols; col += 1) {
        if (
          navMinX + (col + 0.5) * NAV_CELL > terrain.quayX - NAV_CLEARANCE ||
          col === 0 ||
          row === 0 ||
          col === navCols - 1 ||
          row === navRows - 1
        ) {
          navBlocked[row * navCols + col] = 1;
        }
      }
    }
  }
  function cellAt(x: number, z: number): number {
    const col = Math.floor((x - navMinX) / NAV_CELL),
      row = Math.floor((z - navMinZ) / NAV_CELL);
    return col < 0 || row < 0 || col >= navCols || row >= navRows ? -1 : row * navCols + col;
  }
  function cellCenter(cell: number): Vector3 {
    return new Vector3(
      navMinX + ((cell % navCols) + 0.5) * NAV_CELL,
      0,
      navMinZ + (Math.floor(cell / navCols) + 0.5) * NAV_CELL,
    );
  }
  function nearestWalkable(x: number, z: number): number {
    let col = Math.floor((x - navMinX) / NAV_CELL),
      row = Math.floor((z - navMinZ) / NAV_CELL);
    col = Math.max(0, Math.min(navCols - 1, col));
    row = Math.max(0, Math.min(navRows - 1, row));
    if (!navBlocked[row * navCols + col]) {
      return row * navCols + col;
    }
    for (let ring = 1; ring <= 12; ring += 1) {
      let best = -1,
        bestDistSq = 1e9;
      for (let dRow = -ring; dRow <= ring; dRow += 1) {
        for (let dCol = -ring; dCol <= ring; dCol += 1) {
          if (Math.max(Math.abs(dCol), Math.abs(dRow)) !== ring) {
            continue;
          }
          const nCol = col + dCol,
            nRow = row + dRow;
          if (
            !(nCol < 0 || nRow < 0 || nCol >= navCols || nRow >= navRows) &&
            !navBlocked[nRow * navCols + nCol]
          ) {
            const distSq = dCol * dCol + dRow * dRow;
            if (distSq < bestDistSq) {
              bestDistSq = distSq;
              best = nRow * navCols + nCol;
            }
          }
        }
      }
      if (best >= 0) {
        return best;
      }
    }
    return -1;
  }
  function gridLineClear(fromCell: number, toCell: number): boolean {
    let col = fromCell % navCols,
      row = Math.floor(fromCell / navCols);
    const endCol = toCell % navCols,
      endRow = Math.floor(toCell / navCols),
      spanCol = Math.abs(endCol - col),
      spanRow = Math.abs(endRow - row),
      stepCol = col < endCol ? 1 : -1,
      stepRow = row < endRow ? 1 : -1;
    let err = spanCol - spanRow;
    for (let guard = 0; guard < 600; guard += 1) {
      if (navBlocked[row * navCols + col]) {
        return false;
      }
      if (col === endCol && row === endRow) {
        return true;
      }
      const err2 = 2 * err;
      if (err2 > -spanRow && err2 < spanCol) {
        if (
          navBlocked[row * navCols + col + stepCol] ||
          navBlocked[(row + stepRow) * navCols + col]
        ) {
          return false;
        }
        err += spanCol - spanRow;
        col += stepCol;
        row += stepRow;
      } else {
        if (err2 > -spanRow) {
          err -= spanRow;
          col += stepCol;
        } else {
          err += spanCol;
          row += stepRow;
        }
      }
    }
    return false;
  }
  const gScore = new Float32Array(navCols * navRows),
    cameFrom = new Int32Array(navCols * navRows),
    gStamp = new Uint32Array(navCols * navRows),
    closedStamp = new Uint32Array(navCols * navRows);
  let searchId = 0;
  const heapNodes: number[] = [],
    heapPrios: number[] = [];
  const heapPush = function heapPush(node: number, prio: number): void {
    let i = heapNodes.length;
    for (heapNodes.push(node), heapPrios.push(prio); i > 0;) {
      const parent = (i - 1) >> 1;
      if ((heapPrios[parent] ?? 0) <= prio) {
        break;
      }
      heapNodes[i] = heapNodes[parent] ?? 0;
      heapPrios[i] = heapPrios[parent] ?? 0;
      i = parent;
    }
    heapNodes[i] = node;
    heapPrios[i] = prio;
  };
  const heapPop = function heapPop(): undefined | number {
    const top = heapNodes[0],
      lastNode = heapNodes.pop(),
      lastPrio = heapPrios.pop(),
      size = heapNodes.length;
    if (size) {
      let i = 0;
      for (;;) {
        let child = 2 * i + 1;
        if (
          child >= size ||
          (child + 1 < size &&
            (heapPrios[child + 1] ?? 0) < (heapPrios[child] ?? 0) &&
            (child += 1),
          (heapPrios[child] ?? 0) >= (lastPrio ?? 0))
        ) {
          break;
        }
        heapNodes[i] = heapNodes[child] ?? 0;
        heapPrios[i] = heapPrios[child] ?? 0;
        i = child;
      }
      if (lastNode !== undefined && lastPrio !== undefined) {
        heapNodes[i] = lastNode;
        heapPrios[i] = lastPrio;
      }
    }
    return top;
  };
  function findCellPath(from: number, to: number) {
    searchId += 1;
    heapNodes.length = 0;
    heapPrios.length = 0;
    const goalCol = to % navCols,
      goalRow = Math.floor(to / navCols),
      heuristic = (cell: number): number => {
        const dc = Math.abs((cell % navCols) - goalCol),
          dr = Math.abs(Math.floor(cell / navCols) - goalRow);
        return dc + dr + (Math.SQRT2 - 2) * Math.min(dc, dr);
      };
    gScore[from] = 0;
    gStamp[from] = searchId;
    cameFrom[from] = -1;
    heapPush(from, heuristic(from));
    let expanded = 0;
    for (; heapNodes.length;) {
      const current = heapPop();
      if (current === undefined || current === to) {
        break;
      }
      if (closedStamp[current] === searchId) {
        continue;
      }
      closedStamp[current] = searchId;
      if ((expanded += 1) > NAV_MAX_EXPANDED) {
        return null;
      }
      const curCol = current % navCols,
        curRow = Math.floor(current / navCols);
      for (let dRow = -1; dRow <= 1; dRow += 1) {
        for (let dCol = -1; dCol <= 1; dCol += 1) {
          if (!dCol && !dRow) {
            continue;
          }
          const nCol = curCol + dCol,
            nRow = curRow + dRow;
          if (nCol < 0 || nRow < 0 || nCol >= navCols || nRow >= navRows) {
            continue;
          }
          const neighbor = nRow * navCols + nCol;
          if (
            navBlocked[neighbor] ||
            closedStamp[neighbor] === searchId ||
            (dCol &&
              dRow &&
              (navBlocked[curRow * navCols + nCol] || navBlocked[nRow * navCols + curCol]))
          ) {
            continue;
          }
          const tentative = readDefined(gScore[current]) + (dCol && dRow ? Math.SQRT2 : 1);
          if (gStamp[neighbor] !== searchId || tentative < readDefined(gScore[neighbor])) {
            gScore[neighbor] = tentative;
            gStamp[neighbor] = searchId;
            cameFrom[neighbor] = current;
            heapPush(neighbor, tentative + heuristic(neighbor));
          }
        }
      }
    }
    if (gStamp[to] !== searchId) {
      return null;
    }
    const path = [];
    for (let cell = to; cell !== -1; cell = readDefined(cameFrom[cell])) {
      path.push(cell);
    }
    return path.toReversed();
  }
  return physics;
}
function asVector3(value: VecIn): Vector3 {
  return value instanceof Vector3
    ? value.clone()
    : new Vector3(value[0] ?? 0, value[1] ?? 0, value[2] ?? 0);
}
const propSizes = {
    container20: [6.06, 2.59, 2.44, 'paint_red', 'metal'],
    container40: [12.19, 2.59, 2.44, 'paint_blue', 'metal'],
    container40hc: [12.19, 2.9, 2.44, 'paint_green', 'metal'],
    jersey_barrier: [3, 0.81, 0.6, 'concrete', 'concrete'],
    light_mast: [0.5, 14, 0.5, 'steel_galv', 'metal'],
    fence_panel: [3, 2.4, 0.08, 'chainlink', 'metal'],
    guard_booth: [2.6, 2.7, 2.2, 'paint_white', 'metal'],
    gate_arm: [5, 1.1, 0.3, 'hazard_stripes', 'metal'],
    bollard_mooring: [0.7, 0.6, 0.7, 'steel_dark', 'metal'],
    bollard_post: [0.17, 1, 0.17, 'paint_yellow', 'metal'],
    relay_node: [1.2, 2.4, 0.8, 'paint_grey', 'metal'],
    rail_track: [12, 0.34, 3.1, 'steel_rust', 'concrete'],
    boxcar: [14, 4.4, 2.9, 'paint_red', 'metal'],
    flatcar: [14, 1.4, 2.8, 'paint_grey', 'metal'],
    tank_car: [13, 4.2, 2.9, 'paint_white', 'metal'],
    buffer_stop: [2, 1.25, 3, 'paint_red', 'metal'],
    keycard_case: [0.62, 1.06, 0.46, 'paint_grey', 'metal'],
    rail_gate: [11, 3.8, 0.5, 'steel_galv', 'metal'],
    power_feed: [1.1, 1.95, 0.75, 'paint_grey', 'metal'],
    signal_mast: [2.8, 15.7, 2.8, 'steel_galv', 'metal'],
    shelf_rack: [2.7, 4.2, 1.1, 'paint_orange', 'metal'],
    stairs_metal: [3, 2.6, 1, 'diamond_plate', 'metal'],
    catwalk: [3, 1.1, 1.2, 'diamond_plate', 'metal'],
    reefer_unit: [0.5, 2.3, 2.3, 'paint_white', 'metal'],
    barrel: [0.6, 0.9, 0.6, 'paint_blue', 'metal'],
    pallet: [1.2, 0.144, 1, 'wood_pallet', 'wood'],
    pallet_stack: [1.2, 1.15, 1, 'wood_pallet', 'wood'],
    crate_wood: [1.1, 1, 0.9, 'wood_pallet', 'wood'],
    crate_stack: [1.2, 1.9, 1, 'wood_pallet', 'wood'],
    ibc_tote: [1.2, 1.16, 1, 'plastic_grey', 'metal'],
    forklift: [3.4, 2.2, 1.25, 'paint_yellow', 'metal'],
    cable_reel: [1.3, 1.3, 0.8, 'wood_dark', 'wood'],
    tire_stack: [0.8, 1, 0.8, 'tire', 'rubber'],
    dumpster: [1.9, 1.35, 1.1, 'paint_green', 'metal'],
    generator: [2.2, 1.4, 1, 'paint_yellow', 'metal'],
    jerry_can: [0.35, 0.47, 0.17, 'paint_green', 'metal'],
    traffic_cone: [0.36, 0.7, 0.36, 'plastic_red', 'rubber'],
    gas_cylinders: [0.9, 1.6, 0.5, 'steel_dark', 'metal'],
    tarp_cargo: [2.4, 1.5, 1.4, 'tarp', 'dirt'],
    sandbags: [2, 0.9, 0.6, 'tarp', 'dirt'],
    toolbox_cart: [0.9, 0.95, 0.5, 'plastic_red', 'metal'],
    floodlight_stand: [1, 2.2, 1, 'paint_yellow', 'metal'],
    cardboard_boxes: [1, 0.8, 0.8, 'cardboard', 'wood'],
    pipe_stack: [6, 0.9, 1.2, 'steel_rust', 'metal'],
    sign_post: [0.6, 2.4, 0.08, 'paint_white', 'metal'],
    slide_gate: [8.5, 2.4, 0.4, 'steel_galv', 'metal'],
    gate_post: [0.6, 3.2, 0.6, 'steel_dark', 'metal'],
  },
  physicsXg: Record<string, unknown> = {};
const registerPropPhysics = function registerPropPhysics(name: string, builder: unknown): void {
  physicsXg[name] = builder;
};
export { createPhysics, propSizes, physicsXg, registerPropPhysics, asVector3 };

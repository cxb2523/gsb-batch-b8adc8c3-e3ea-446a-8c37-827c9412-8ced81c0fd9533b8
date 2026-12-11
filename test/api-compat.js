// Public API compatibility and boundary-routing determinism checks.
const syngen = require('./harness')

let failures = 0
function assert(label, condition, detail) {
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`)
  if (!condition) {
    failures++
  }
}

// ---------------------------------------------------------------------------
// Geometry fields and defaults remain present for filter()/intersects()
// ---------------------------------------------------------------------------
{
  const q = syngen.tool.quadtree.create()
  assert('2D: default geometry fields present',
    q.width === syngen.const.maxSafeFloat * 2
    && q.height === syngen.const.maxSafeFloat * 2
    && q.x === -syngen.const.maxSafeFloat
    && q.y === -syngen.const.maxSafeFloat
    && Array.isArray(q.items) && Array.isArray(q.nodes))

  const o = syngen.tool.octree.create()
  assert('3D: default geometry and precomputed center/radius present',
    o.depth === syngen.const.maxSafeFloat * 2
    && o.center.x === 0 && o.center.y === 0 && o.center.z === 0
    && typeof o.radius === 'number' && isFinite(o.radius))
}

// ---------------------------------------------------------------------------
// from(), clear(), destroy()
// ---------------------------------------------------------------------------
{
  const items2 = [{x: 1, y: 1}, {x: -2, y: -2}, {x: 5, y: 5}]
  const q = syngen.tool.quadtree.from(items2, {x: -10, y: -10, width: 20, height: 20, maxItems: 2})
  assert('2D: from() inserts all items', q.retrieve({x: -10, y: -10, width: 20, height: 20}).length === 3)
  q.clear()
  assert('2D: clear() empties the tree', q.retrieve({x: -10, y: -10, width: 20, height: 20}).length === 0 && q.nodes.length === 0)
  assert('2D: destroy() returns the tree', q.destroy() === q)

  const items3 = [{x: 1, y: 1, z: 1}, {x: -2, y: -2, z: -2}]
  const o = syngen.tool.octree.from(items3, {x: -10, y: -10, z: -10, width: 20, height: 20, depth: 20, maxItems: 1})
  assert('3D: from() inserts all items', o.retrieve({x: -10, y: -10, z: -10, width: 20, height: 20, depth: 20}).length === 2)
  o.clear()
  assert('3D: clear() empties the tree', o.retrieve({x: -10, y: -10, z: -10, width: 20, height: 20, depth: 20}).length === 0)
}

// ---------------------------------------------------------------------------
// filter() still works with center/radius callbacks
// ---------------------------------------------------------------------------
{
  const q = syngen.tool.quadtree.from(
    [{x: 1, y: 1, v: 'near'}, {x: 8, y: 8, v: 'far'}],
    {x: 0, y: 0, width: 10, height: 10, maxItems: 1},
  )
  const onlyNear = q.filter(
    (center, radius) => true,
    (item) => item.v === 'near',
  )
  assert('2D: filter() applies both node and item filters', onlyNear.length === 1 && onlyNear[0].v === 'near')

  const pruned = q.filter(() => false)
  assert('2D: filter() honors node filter pruning', pruned.length === 0)

  const o = syngen.tool.octree.from(
    [{x: 1, y: 1, z: 1, v: 'near'}, {x: 8, y: 8, z: 8, v: 'far'}],
    {x: 0, y: 0, z: 0, width: 10, height: 10, depth: 10, maxItems: 1},
  )
  const onlyNear3 = o.filter(() => true, (item) => item.v === 'near')
  assert('3D: filter() applies both node and item filters', onlyNear3.length === 1 && onlyNear3[0].v === 'near')
}

// ---------------------------------------------------------------------------
// Midpoint boundary routing is deterministic across depths
// ---------------------------------------------------------------------------
{
  // Bounds 0..10, midpoint 5; enough items at midpoints to force deep splits.
  const q = syngen.tool.quadtree.create({x: 0, y: 0, width: 10, height: 10, maxItems: 1})
  const onMid = []
  for (let i = 0; i < 20; i++) {
    const item = {id: `m${i}`, x: 5, y: 5}
    onMid.push(item)
    q.insert(item)
  }
  const got = q.retrieve({x: 0, y: 0, width: 10, height: 10})
  assert('2D: items exactly on midpoints remain reachable and unique',
    got.length === 20 && new Set(got).size === 20)

  // Items on either side of the midpoint are routed consistently.
  const left = {id: 'left', x: 4.999, y: 5}
  const right = {id: 'right', x: 5.001, y: 5}
  q.insert(left); q.insert(right)
  assert('2D: boundary neighbors query correctly',
    q.retrieve({x: 0, y: 4, width: 5, height: 2}).includes(left)
    && !q.retrieve({x: 0, y: 4, width: 5, height: 2}).includes(right))

  const o = syngen.tool.octree.create({x: 0, y: 0, z: 0, width: 10, height: 10, depth: 10, maxItems: 1})
  const onMid3 = []
  for (let i = 0; i < 30; i++) {
    const item = {id: `o${i}`, x: 5, y: 5, z: 5}
    onMid3.push(item)
    o.insert(item)
  }
  const got3 = o.retrieve({x: 0, y: 0, z: 0, width: 10, height: 10, depth: 10})
  assert('3D: items exactly on midpoints remain reachable and unique',
    got3.length === 30 && new Set(got3).size === 30)
}

// ---------------------------------------------------------------------------
// update() relocates across many quadrants under repeated movement
// ---------------------------------------------------------------------------
{
  const q = syngen.tool.quadtree.create({x: -10, y: -10, width: 20, height: 20, maxItems: 2})
  const movers = []
  for (let i = 0; i < 40; i++) {
    const item = {id: i, x: (i % 5) - 2, y: Math.floor(i / 5) - 2}
    movers.push(item)
    q.insert(item)
  }

  for (let turn = 0; turn < 200; turn++) {
    for (const item of movers) {
      // Wrap into [-4, 4] without relying on JavaScript's negative modulo.
      item.x = (((item.x * 7 + turn) % 9) + 9) % 9 - 4
      item.y = (((item.y * 3 + turn) % 9) + 9) % 9 - 4
      assert('2D: update() returns true while stored', q.update(item) === true)
    }

    const all = q.retrieve({x: -10, y: -10, width: 20, height: 20})
    if (all.length !== 40 || new Set(all).size !== 40) {
      assert('2D: repeated moves preserve exactly one entry per item', false, `got ${all.length}`)
      break
    }
  }
  assert('2D: repeated moves preserve exactly one entry per item', true)

  const o = syngen.tool.octree.create({x: -10, y: -10, z: -10, width: 20, height: 20, depth: 20, maxItems: 4})
  const item = {id: 'z', x: 0, y: 0, z: 0}
  o.insert(item)
  for (let i = 0; i < 100; i++) {
    item.x = ((i % 3) - 1)
    item.y = ((((i * 5) % 3) + 3) % 3) - 1
    item.z = ((((i * 7) % 3) + 3) % 3) - 1
    o.update(item)
  }
  const found = o.retrieve({
    x: item.x - 0.5, y: item.y - 0.5, z: item.z - 0.5,
    width: 1, height: 1, depth: 1,
  })
  assert('3D: moved item queryable at its final coordinates', found.length === 1 && found[0] === item)
}

// ---------------------------------------------------------------------------
// Items missing coordinates are rejected; empty queries return empty arrays
// ---------------------------------------------------------------------------
{
  const q = syngen.tool.quadtree.create({x: -10, y: -10, width: 20, height: 20})
  q.insert({id: 'no-coords'})
  assert('2D: items without coordinates are not stored',
    q.retrieve({x: -10, y: -10, width: 20, height: 20}).length === 0)
  assert('2D: non-intersecting retrieve returns an empty array',
    Array.isArray(q.retrieve({x: 50, y: 50, width: 1, height: 1}))
    && q.retrieve({x: 50, y: 50, width: 1, height: 1}).length === 0)
  assert('2D: find() with bad query returns undefined', q.find({}) === undefined)

  const o = syngen.tool.octree.create({x: -10, y: -10, z: -10, width: 20, height: 20, depth: 20})
  o.insert({id: 'no-coords'})
  assert('3D: items without coordinates are not stored',
    o.retrieve({x: -10, y: -10, z: -10, width: 20, height: 20, depth: 20}).length === 0)
  assert('3D: find() with bad query returns undefined', o.find({x: 1, y: 1}) === undefined)
}

console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL API CHECKS PASSED')
process.exit(failures ? 1 : 0)

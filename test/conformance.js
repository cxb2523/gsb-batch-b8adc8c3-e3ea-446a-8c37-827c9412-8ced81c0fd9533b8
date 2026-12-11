// Comprehensive conformance suite for quadtree and octree.
//
// Every operation sequence is replayed against both the tree and a trivial
// brute-force reference (a plain array), and all observable results must agree.
// A deterministic PRNG makes runs reproducible.
const syngen = require('./harness')

let failures = 0

function assert(label, condition, detail) {
  if (condition) {
    console.log(`PASS  ${label}`)
  } else {
    failures++
    console.log(`FAIL  ${label}${detail ? `  (${detail})` : ''}`)
  }
}

function assertEqualSet(label, treeItems, referenceItems) {
  const a = new Set(treeItems)
  const b = new Set(referenceItems)

  const missing = referenceItems.filter((i) => !a.has(i))
  const unexpected = treeItems.filter((i) => !b.has(i))
  const duplicates = treeItems.length !== a.size

  assert(
    label,
    !missing.length && !unexpected.length && !duplicates,
    `missing=${missing.length} unexpected=${unexpected.length} duplicates=${duplicates}`,
  )
}

// Deterministic PRNG (mulberry32) so replay is reproducible.
function prng(seed) {
  let state = seed >>> 0
  return () => {
    state |= 0
    state = (state + 0x6D2B79F5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function makeSuite({name, dimensions, createTree, makePoint, pointInRect}) {
  const BOUND = 100

  function bruteForceRetrieve(live, rect) {
    return live.filter((item) => pointInRect(item, rect))
  }

  // -------------------------------------------------------------------------
  // 1. Randomized replay: insert / update (move) / remove against a reference
  // -------------------------------------------------------------------------
  function replay(seed) {
    const rand = prng(seed)
    const tree = createTree()
    const live = [] // brute-force reference of currently stored items

    const randomRect = () => {
      const rect = {}
      const span = () => 1 + Math.floor(rand() * 60)

      rect.x = (rand() * 2 * BOUND) - BOUND
      rect.y = (rand() * 2 * BOUND) - BOUND
      rect.width = span()
      rect.height = span()

      if (dimensions === 3) {
        rect.z = (rand() * 2 * BOUND) - BOUND
        rect.depth = span()
      }

      return rect
    }

    for (let step = 0; step < 8000; step++) {
      const roll = rand()
      const item = live.length ? live[Math.floor(rand() * live.length)] : null

      if (roll < 0.5 || !item) {
        // Insert a new item (small chance of reinserting an existing one to
        // exercise the duplicate guard).
        if (item && rand() < 0.1) {
          tree.insert(item)
        } else {
          const fresh = makePoint(rand, BOUND, step)
          tree.insert(fresh)
          live.push(fresh)
        }
      } else if (roll < 0.8) {
        // Move via update(): change coordinates, then tell the tree.
        const next = makePoint(rand, BOUND, step)
        item.x = next.x
        item.y = next.y
        if (dimensions === 3) {
          item.z = next.z
        }

        const reported = tree.update(item)
        if (reported !== true) {
          assert(`${name} seed=${seed}: update reports true for stored item`, false, `step ${step}`)
          return
        }
      } else {
        // Remove
        tree.remove(item)
        live.splice(live.indexOf(item), 1)
      }

      // Every few steps, compare a random range query with brute force.
      if (step % 37 === 0) {
        const rect = randomRect()
        assertEqualSet(
          `${name} seed=${seed}: retrieve matches brute force at step ${step}`,
          tree.retrieve(rect),
          bruteForceRetrieve(live, rect),
        )
      }

      // Periodically compare a full-bounds sweep, which must enumerate every
      // live item exactly once.
      if (step % 503 === 0) {
        const full = {
          x: -BOUND, y: -BOUND, width: BOUND * 2, height: BOUND * 2,
          ...(dimensions === 3 ? {z: -BOUND, depth: BOUND * 2} : {}),
        }
        assertEqualSet(
          `${name} seed=${seed}: full sweep enumerates all live items at step ${step}`,
          tree.retrieve(full),
          live,
        )
      }
    }

    // Final full comparison.
    const full = {
      x: -BOUND, y: -BOUND, width: BOUND * 2, height: BOUND * 2,
      ...(dimensions === 3 ? {z: -BOUND, depth: BOUND * 2} : {}),
    }
    assertEqualSet(`${name} seed=${seed}: final state matches reference`, tree.retrieve(full), live)

    return {tree, live}
  }

  for (const seed of [1, 2, 3, 42, 1337]) {
    replay(seed)
  }

  // -------------------------------------------------------------------------
  // 2. Determinism: the same operation sequence must yield identical sets
  // -------------------------------------------------------------------------
  {
    const build = () => {
      const rand = prng(99)
      const tree = createTree()
      const items = []

      for (let i = 0; i < 500; i++) {
        const item = makePoint(rand, BOUND, i)
        items.push(item)
        tree.insert(item)

        if (i % 3 === 0 && items.length > 1) {
          const target = items[Math.floor(rand() * items.length)]
          const next = makePoint(rand, BOUND, i)
          target.x = next.x
          target.y = next.y
          if (dimensions === 3) {
            target.z = next.z
          }
          tree.update(target)
        }

        if (i % 5 === 0 && items.length > 2) {
          const target = items.splice(Math.floor(rand() * items.length), 1)[0]
          tree.remove(target)
        }
      }

      const rect = {x: -40, y: -40, width: 80, height: 80,
        ...(dimensions === 3 ? {z: -40, depth: 80} : {})}
      return tree.retrieve(rect).map((i) => i.id).sort().join(',')
    }

    const first = build()
    const second = build()
    assert(`${name}: repeated operation batches produce identical query sets`, first === second,
      `lengths ${first.length} vs ${second.length}`)
  }

  // -------------------------------------------------------------------------
  // 3. Long-run stability: query time and node count must not grow with history
  // -------------------------------------------------------------------------
  {
    const rand = prng(7)
    const tree = createTree()
    const live = []

    const countNodes = (node) => 1 + node.nodes.reduce((sum, child) => sum + countNodes(child), 0)
    const countEntries = (node) =>
      node.items.length + node.nodes.reduce((sum, child) => sum + countEntries(child), 0)

    // Reach a steady population.
    for (let i = 0; i < 400; i++) {
      const item = makePoint(rand, BOUND, i)
      tree.insert(item)
      live.push(item)
    }

    const rect = {x: -30, y: -30, width: 60, height: 60,
      ...(dimensions === 3 ? {z: -30, depth: 60} : {})}

    const measure = () => {
      const start = process.hrtime.bigint()
      let sink = 0
      for (let i = 0; i < 200; i++) {
        sink += tree.retrieve(rect).length
      }
      return {elapsed: Number(process.hrtime.bigint() - start), sink}
    }

    const early = measure()
    const earlyNodes = countNodes(tree)

    // Heavy churn while keeping the population roughly steady.
    for (let cycle = 0; cycle < 20000; cycle++) {
      const item = makePoint(rand, BOUND, 100000 + cycle)
      tree.insert(item)
      live.push(item)

      const victim = live.splice(Math.floor(rand() * live.length), 1)[0]
      tree.remove(victim)

      if (cycle % 97 === 0 && live.length) {
        const target = live[Math.floor(rand() * live.length)]
        const next = makePoint(rand, BOUND, cycle)
        target.x = next.x
        target.y = next.y
        if (dimensions === 3) {
          target.z = next.z
        }
        tree.update(target)
      }
    }

    const late = measure()
    const lateNodes = countNodes(tree)

    // Node count must stay in the same order of magnitude as the steady-state
    // tree rather than accumulating with the 20k historical operations.
    assert(`${name}: node count stays bounded after heavy churn`,
      lateNodes <= earlyNodes * 4,
      `early=${earlyNodes} late=${lateNodes}`)

    // Every live item is still reachable exactly once.
    const full = {
      x: -BOUND, y: -BOUND, width: BOUND * 2, height: BOUND * 2,
      ...(dimensions === 3 ? {z: -BOUND, depth: BOUND * 2} : {}),
    }
    assertEqualSet(`${name}: no entries lost or duplicated after churn`, tree.retrieve(full), live)
    assert(`${name}: stored entry count equals live reference count`,
      countEntries(tree) === live.length,
      `tree=${countEntries(tree)} live=${live.length}`)

    // Query time must not grow unboundedly: allow a generous 3x headroom for
    // scheduler noise, but a structural leak would dwarf it.
    assert(`${name}: per-query time does not grow with operation history`,
      late.elapsed <= early.elapsed * 3 + 5_000_000,
      `early=${early.elapsed}ns late=${late.elapsed}ns`)
  }

  // -------------------------------------------------------------------------
  // 4. Dense region: heavy insert/remove in one tiny spot stays consistent
  // -------------------------------------------------------------------------
  {
    const rand = prng(31337)
    const tree = createTree()
    const live = []
    let serial = 0

    for (let round = 0; round < 30; round++) {
      for (let i = 0; i < 25; i++) {
        // All items pile into essentially the same tiny region.
        const item = makePoint(rand, BOUND, serial++)
        item.x = 1 + (i % 2) * 1e-9
        item.y = 1
        if (dimensions === 3) {
          item.z = 1
        }
        tree.insert(item)
        live.push(item)
      }

      // Remove half of what's present.
      for (let i = 0; i < 12; i++) {
        const victim = live.splice(Math.floor((i * 7 + round) % live.length), 1)[0]
        tree.remove(victim)
      }
    }

    const full = {
      x: -BOUND, y: -BOUND, width: BOUND * 2, height: BOUND * 2,
      ...(dimensions === 3 ? {z: -BOUND, depth: BOUND * 2} : {}),
    }
    assertEqualSet(`${name}: dense repeated insert/remove matches reference`, tree.retrieve(full), live)
  }

  // -------------------------------------------------------------------------
  // 5. Edge semantics: removed items vanish, moved items only hit new position
  // -------------------------------------------------------------------------
  {
    const tree = createTree()
    const item = makePoint(() => 0.5, BOUND, 0)
    item.x = -50; item.y = -50
    if (dimensions === 3) {
      item.z = -50
    }
    tree.insert(item)

    // Move far away, including the old-style "mutate then remove" path.
    item.x = 50; item.y = 50
    if (dimensions === 3) {
      item.z = 50
    }
    tree.remove(item)
    assert(`${name}: item moved before remove is gone everywhere`, !tree.has(item))

    tree.insert(item)
    const oldRect = {x: -60, y: -60, width: 20, height: 20,
      ...(dimensions === 3 ? {z: -60, depth: 20} : {})}
    const newRect = {x: 40, y: 40, width: 20, height: 20,
      ...(dimensions === 3 ? {z: 40, depth: 20} : {})}
    assert(`${name}: item found at current location`, tree.retrieve(newRect).includes(item))
    assert(`${name}: item not found at old location`, !tree.retrieve(oldRect).includes(item))

    tree.remove(item)
    assert(`${name}: removed item never appears in results`,
      !tree.retrieve(newRect).includes(item) && !tree.has(item))
    assert(`${name}: removing an absent item is a harmless no-op`, tree.remove(item) === tree)
    assert(`${name}: updating an absent item reports false`, tree.update(item) === false)
  }

  // -------------------------------------------------------------------------
  // 6. find(): nearest neighbor correctness against brute force
  // -------------------------------------------------------------------------
  {
    const rand = prng(2024)
    const tree = createTree()
    const items = []
    for (let i = 0; i < 300; i++) {
      const item = makePoint(rand, BOUND, i)
      items.push(item)
      tree.insert(item)
    }

    let nearestOk = true
    for (let i = 0; i < 100; i++) {
      const query = makePoint(rand, BOUND, `q${i}`)
      const radius = 10 + rand() * 80

      const expected = items
        .filter((item) => pointInRect(item, boundingCube(query, radius)))
        .map((item) => ({item, d: dist2(query, item)}))
        .filter((entry) => entry.d <= radius * radius)
        .sort((a, b) => a.d - b.d)[0]

      const got = tree.find(query, radius)

      if ((expected && got !== expected.item) || (!expected && got !== undefined)) {
        nearestOk = false
        break
      }
    }
    assert(`${name}: find() matches brute-force nearest neighbor`, nearestOk)
  }
}

function boundingCube(query, radius) {
  const rect = {
    x: query.x - radius,
    y: query.y - radius,
    width: radius * 2,
    height: radius * 2,
  }
  if ('z' in query) {
    rect.z = query.z - radius
    rect.depth = radius * 2
  }
  return rect
}

function dist2(a, b) {
  let d = ((a.x - b.x) ** 2) + ((a.y - b.y) ** 2)
  if ('z' in a || 'z' in b) {
    d += ((a.z || 0) - (b.z || 0)) ** 2
  }
  return d
}

// ---------------------------------------------------------------------------
// 2D configuration
// ---------------------------------------------------------------------------
makeSuite({
  name: '2D quadtree',
  dimensions: 2,
  createTree: () => syngen.tool.quadtree.create({
    x: -100, y: -100, width: 200, height: 200, maxItems: 8,
  }),
  makePoint: (rand, bound, id) => ({
    id: `p${id}`,
    x: (rand() * 2 * bound) - bound,
    y: (rand() * 2 * bound) - bound,
  }),
  pointInRect: (item, rect) =>
    item.x >= rect.x && item.x <= rect.x + rect.width
    && item.y >= rect.y && item.y <= rect.y + rect.height,
})

// ---------------------------------------------------------------------------
// 3D configuration
// ---------------------------------------------------------------------------
makeSuite({
  name: '3D octree',
  dimensions: 3,
  createTree: () => syngen.tool.octree.create({
    x: -100, y: -100, z: -100, width: 200, height: 200, depth: 200, maxItems: 16,
  }),
  makePoint: (rand, bound, id) => ({
    id: `p${id}`,
    x: (rand() * 2 * bound) - bound,
    y: (rand() * 2 * bound) - bound,
    z: (rand() * 2 * bound) - bound,
  }),
  pointInRect: (item, rect) =>
    item.x >= rect.x && item.x <= rect.x + rect.width
    && item.y >= rect.y && item.y <= rect.y + rect.height
    && item.z >= rect.z && item.z <= rect.z + rect.depth,
})

console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL TESTS PASSED')
process.exit(failures ? 1 : 0)

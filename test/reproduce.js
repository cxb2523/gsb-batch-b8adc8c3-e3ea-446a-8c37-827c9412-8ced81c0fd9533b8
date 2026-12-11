// Reproduces the spatial-tree consistency defects against the current implementation.
const syngen = require('./harness')

function check(label, condition, detail) {
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`)
  return condition
}

let failures = 0
function expect(label, condition, detail) {
  if (!check(label, condition, detail)) {
    failures++
  }
}

// ---------------------------------------------------------------------------
// 2D quadtree
// ---------------------------------------------------------------------------
{
  const tree = syngen.tool.quadtree.create({x: -100, y: -100, width: 200, height: 200, maxItems: 4})
  const item = {x: 10, y: 10, id: 'a'}
  tree.insert(item)

  // Move without a tree update: remove uses the *new* position to route.
  item.x = -90
  item.y = -90
  tree.remove(item)

  const hits = tree.retrieve({x: -100, y: -100, width: 200, height: 200})
  expect('2D: moved item can actually be removed (no stale entry)', !hits.includes(item),
    `stale item still returned after remove; tree holds ${hits.length} item(s)`)
}

// Dense coincident points: repeated halving underflows the node size to zero
// and getIndex keeps routing forever, so insertion either stack-overflows or
// the items become unreachable.
{
  const tree = syngen.tool.quadtree.create({x: -10, y: -10, width: 20, height: 20, maxItems: 2})
  let crashed = null
  try {
    for (let i = 0; i < 50; i++) {
      tree.insert({x: 1, y: 1, id: i})
    }
    const got = tree.retrieve({x: -10, y: -10, width: 20, height: 20})
    expect('2D: dense insertions are all reachable (no infinite split/loss)', got.length === 50,
      `retrieved ${got.length} of 50`)
  } catch (err) {
    crashed = err
  }
  expect('2D: dense insertions do not overflow the stack', !crashed, crashed && crashed.message)
}

// Re-inserting the same object must not create duplicate entries.
{
  const tree = syngen.tool.quadtree.create({x: -10, y: -10, width: 20, height: 20, maxItems: 4})
  const item = {x: 0, y: 0}
  tree.insert(item)
  tree.insert(item)
  const got = tree.retrieve({x: -10, y: -10, width: 20, height: 20})
  expect('2D: duplicate insert of the same object is ignored', got.length === 1,
    `got ${got.length} entries`)
}

// ---------------------------------------------------------------------------
// 3D octree — the same defect classes
// ---------------------------------------------------------------------------
{
  const tree = syngen.tool.octree.create({x: -100, y: -100, z: -100, width: 200, height: 200, depth: 200, maxItems: 8})
  const item = {x: 10, y: 10, z: 10, id: 'a'}
  tree.insert(item)

  item.x = -90
  item.y = -90
  item.z = -90
  tree.remove(item)

  const hits = tree.retrieve({x: -100, y: -100, z: -100, width: 200, height: 200, depth: 200})
  expect('3D: moved item can actually be removed (no stale entry)', !hits.includes(item),
    `stale item still returned after remove; tree holds ${hits.length} item(s)`)
}

{
  const tree = syngen.tool.octree.create({x: -10, y: -10, z: -10, width: 20, height: 20, depth: 20, maxItems: 4})
  let crashed = null
  try {
    for (let i = 0; i < 80; i++) {
      tree.insert({x: 1, y: 1, z: 1, id: i})
    }
    const got = tree.retrieve({x: -10, y: -10, z: -10, width: 20, height: 20, depth: 20})
    expect('3D: dense insertions are all reachable (no infinite split/loss)', got.length === 80,
      `retrieved ${got.length} of 80`)
  } catch (err) {
    crashed = err
  }
  expect('3D: dense insertions do not overflow the stack', !crashed, crashed && crashed.message)
}

{
  const tree = syngen.tool.octree.create({x: -10, y: -10, z: -10, width: 20, height: 20, depth: 20, maxItems: 8})
  const item = {x: 0, y: 0, z: 0}
  tree.insert(item)
  tree.insert(item)
  const got = tree.retrieve({x: -10, y: -10, z: -10, width: 20, height: 20, depth: 20})
  expect('3D: duplicate insert of the same object is ignored', got.length === 1,
    `got ${got.length} entries`)
}

console.log(failures ? `\n${failures} failure(s)` : '\nall checks passed')
process.exit(failures ? 1 : 0)

const syngen = require('./harness')

// 2D: force a split, then move an item across quadrants and remove it.
const tree = syngen.tool.quadtree.create({x: -100, y: -100, width: 200, height: 200, maxItems: 2})
const a = {id: 'a', x: -50, y: -50}
const b = {id: 'b', x: 50, y: -50}
const c = {id: 'c', x: -50, y: 50}
tree.insert(a); tree.insert(b); tree.insert(c)
a.x = 50; a.y = 50
tree.remove(a)
const all = tree.retrieve({x: -100, y: -100, width: 200, height: 200})
console.log('2D items after move+remove:', all.map((i) => i.id).join(','))
console.log('2D stale a still present:', all.includes(a))

// 3D
const ot = syngen.tool.octree.create({x: -100, y: -100, z: -100, width: 200, height: 200, depth: 200, maxItems: 2})
const p = {id: 'p', x: -50, y: -50, z: -50}
const q = {id: 'q', x: 50, y: -50, z: -50}
const r = {id: 'r', x: -50, y: 50, z: -50}
const s = {id: 's', x: -50, y: -50, z: 50}
ot.insert(p); ot.insert(q); ot.insert(r); ot.insert(s)
p.x = 50; p.y = 50; p.z = 50
ot.remove(p)
const oall = ot.retrieve({x: -100, y: -100, z: -100, width: 200, height: 200, depth: 200})
console.log('3D items after move+remove:', oall.map((i) => i.id).join(','))
console.log('3D stale p still present:', oall.includes(p))

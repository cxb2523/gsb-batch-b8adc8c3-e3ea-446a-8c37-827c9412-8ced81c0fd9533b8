// End-to-end checks for streamer2d/streamer3d move semantics.
// syngen.position and the pubsub decorator are stubbed so the streamer modules
// can run headlessly.
const path = require('path')
const fs = require('fs')
const vm = require('vm')

global.syngen = {
  const: {},
  fn: {},
  position: {
    _v: {
      x: 0,
      y: 0,
      z: 0,
      distance(other) {
        return Math.sqrt(
          ((this.x - other.x) ** 2)
          + ((this.y - other.y) ** 2)
          + ((this.z - (other.z || 0)) ** 2),
        )
      },
    },
    getVector() {
      return this._v
    },
  },
  tool: {},
}

const src = path.resolve(__dirname, '..', 'src', 'syngen')
for (const rel of [
  'const.js',
  'fn.js',
  'tool/quadtree.js',
  'tool/octree.js',
  'tool/pubsub.js',
  'tool/streamer2d.js',
  'tool/streamer3d.js',
]) {
  vm.runInThisContext(fs.readFileSync(path.join(src, rel), 'utf8'), {filename: rel})
}

const syngen = global.syngen
let failures = 0
function assert(label, condition, detail) {
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`)
  if (!condition) {
    failures++
  }
}

function exercise(name, createStreamer, makeItem, moveAway, moveClose) {
  const streamer = createStreamer()
  const events = []
  streamer.on('load', (item) => events.push(`load:${item.id}`))
  streamer.on('unload', (item) => events.push(`unload:${item.id}`))

  const item = makeItem('a')
  streamer.add(item)
  streamer.update()
  assert(`${name}: nearby item loads`, streamer.loaded.includes(item))

  // Move it out of range and notify the streamer before the next pull.
  moveAway(item)
  streamer.move(item)
  streamer.update()
  assert(`${name}: moved-away item unloads`, !streamer.loaded.includes(item))
  assert(`${name}: unload event fired`, events.includes('unload:a'))

  // A range query through the underlying tree must not return the stale spot.
  moveClose(item)
  streamer.move(item)
  streamer.update()
  assert(`${name}: item moved back loads again`, streamer.loaded.includes(item))

  streamer.remove(item)
  streamer.update()
  assert(`${name}: removed item stays unloaded`, !streamer.loaded.includes(item))
}

exercise(
  '2D streamer',
  () => syngen.tool.streamer2d.create({radius: 5}),
  (id) => ({id, x: 1, y: 0}),
  (item) => { item.x = 50; item.y = 50 },
  (item) => { item.x = 1; item.y = 0 },
)

exercise(
  '3D streamer',
  () => syngen.tool.streamer3d.create({radius: 5}),
  (id) => ({id, x: 1, y: 0, z: 0}),
  (item) => { item.x = 50; item.y = 50; item.z = 50 },
  (item) => { item.x = 1; item.y = 0; item.z = 0 },
)

console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL STREAMER CHECKS PASSED')
process.exit(failures ? 1 : 0)

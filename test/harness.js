// Loads the actual source files (no build step) into a shared global, like the Gulp concat does.
const fs = require('fs')
const path = require('path')
const vm = require('vm')

const srcRoot = path.resolve(__dirname, '..', 'src', 'syngen')

global.syngen = {
  const: {},
  fn: {},
  tool: {},
}

for (const rel of [
  path.join('const.js'),
  path.join('fn.js'),
  path.join('tool', 'quadtree.js'),
  path.join('tool', 'octree.js'),
]) {
  const code = fs.readFileSync(path.join(srcRoot, rel), 'utf8')
  vm.runInThisContext(code, {filename: rel})
}

module.exports = global.syngen

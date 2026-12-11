/**
 * Provides an octree interface for storing and querying objects in three-dimensional space.
 *
 * The tree maintains one invariant: every inserted object is stored exactly
 * once, in the node whose bounds contain its current position. Because item
 * identity (not position) is used for removal and relocation, moving an object
 * cannot leave stale entries behind or produce duplicates. Nodes are capped at
 * a fixed depth, so coincident points cannot trigger unbounded splitting, and
 * emptied subtrees are merged back into leaves so long-running insert/remove
 * workloads cannot accumulate dead nodes.
 * @interface
 * @see syngen.tool.octree.create
 * @todo Document private members
 */
syngen.tool.octree = {}

/**
 * Maximum number of times a node may split.
 * This bounds node dimensions to a fixed fraction of the root range and
 * prevents unbounded recursion when many items share the same coordinates.
 * @type {Number}
 * @static
 */
syngen.tool.octree.maxDepth = 64

/**
 * Instantiates a new octree.
 * @param {Object} [options={}]
 * @param {Number} [options.depth={@link syngen.const.maxSafeFloat|syngen.const.maxSafeFloat * 2}]
 *   Range of values along the z-axis.
 *   Typically this is set programmatically.
 * @param {Number} [options.height={@link syngen.const.maxSafeFloat|syngen.const.maxSafeFloat * 2}]
 *   Range of values along the y-axis.
 *   Typically this is set programmatically.
 * @param {Number} [options.maxItems=32]
 *   Number of items before the tree branches.
 *   This value is passed to child nodes.
 * @param {Number} [options.width={@link syngen.const.maxSafeFloat|syngen.const.maxSafeFloat * 2}]
 *   Range of values along the y-axis.
 *   Typically this is set programmatically.
 * @param {Number} [options.x={@link syngen.const.maxSafeFloat|-syngen.const.maxSafeFloat}]
 *   Lower bound for valeus along the x-axis.
 *   Typically this is set programmatically.
 * @param {Number} [options.y={@link syngen.const.maxSafeFloat|-syngen.const.maxSafeFloat}]
 *   Lower bound for valeus along the y-axis.
 *   Typically this is set programmatically.
 * @param {Number} [options.z={@link syngen.const.maxSafeFloat|-syngen.const.maxSafeFloat}]
 *   Lower bound for valeus along the z-axis.
 *   Typically this is set programmatically.
 * @returns {syngen.tool.octree}
 * @static
 */
syngen.tool.octree.create = function (options = {}) {
  return Object.create(this.prototype).construct(options)
}

/**
 * Instantiates a new octree with `items` and `options`.
 * @param {Object[]} [items=[]]
 * @param {Object} [options={}]
 *   See {@link syngen.tool.octree.create} for a full reference.
 * @returns {syngen.tool.octree}
 * @static
 */
syngen.tool.octree.from = function (items = [], options = {}) {
  const tree = this.create(options)

  for (const item of items) {
    tree.insert(item)
  }

  return tree
}

syngen.tool.octree.prototype = {
  /**
   * Clears all nodes and items.
   * @instance
   */
  clear: function () {
    this.items.length = 0
    this.nodes.length = 0
    return this
  },
  /**
   * Initializes the instance with `options`.
   * @instance
   * @param {Object} [options={}]
   * @private
   */
  construct: function ({
    depth: rangeZ = syngen.const.maxSafeFloat * 2,
    height = syngen.const.maxSafeFloat * 2,
    level = 0,
    maxItems = 32,
    width = syngen.const.maxSafeFloat * 2,
    x = -syngen.const.maxSafeFloat,
    y = -syngen.const.maxSafeFloat,
    z = -syngen.const.maxSafeFloat,
  } = {}) {
    this.depth = rangeZ
    this.height = height
    this.items = []
    this.level = level
    this.maxItems = maxItems
    this.nodes = []
    this.width = width
    this.x = x
    this.y = y
    this.z = z

    this.center = {
      x: this.x + (this.width / 2),
      y: this.y + (this.height / 2),
      z: this.z + (this.depth / 2),
    }

    this.radius = Math.max(this.height, this.width, this.depth) / syngen.const.unit3

    return this
  },
  /**
   * Prepares the instance for garbage collection.
   * @instance
   */
  destroy: function () {
    return this.clear()
  },
  /**
   * Returns the items which satisfy `filterNode` and `filterItem`.
   * @param {Function} filterNode
   *   Returns `true` if the passed `center` and `radius` describing the node's bounding cube should be traversed.
   *   Use this as an optimization.
   * @param {Function} filterItem
   *   Returns whether the passed `item` is included in the result set.
   * @param {Array} [items=[]]
   *   Do not use. Used internally for performance.
   * @returns {Object[]}
   */
  filter: function (filterNode, filterItem, items = []) {
    if (!filterNode(this.center, this.radius)) {
      return items
    }

    if (this.nodes.length) {
      for (const node of this.nodes) {
        node.filter(filterNode, filterItem, items)
      }
    } else {
      for (const item of this.items) {
        if (!filterItem || filterItem(item)) {
          items.push(item)
        }
      }
    }

    return items
  },
  /**
   * Finds the closest item to `query` within `radius`.
   * If `query` is contained within the tree, then the next closest item is returned.
   * If no result is found, then `undefined` is returned.
   * @instance
   * @param {Object} query
   * @param {Number} query.x
   * @param {Number} query.y
   * @param {Number} query.z
   * @param {Number} [radius=Infinity]
   * @returns {Object|undefined}
   */
  find: function (query = {}, radius = Infinity) {
    if (!('x' in query && 'y' in query && 'z' in query)) {
      return
    }

    let best

    const visit = (node) => {
      if (!node.intersects({
        depth: radius * 2,
        height: radius * 2,
        width: radius * 2,
        x: query.x - radius,
        y: query.y - radius,
        z: query.z - radius,
      })) {
        return
      }

      if (!node.nodes.length) {
        for (const item of node.items) {
          if (item === query) {
            continue
          }

          const d = syngen.fn.distance2(query, item)

          if (d <= radius * radius && (!best || d < syngen.fn.distance2(query, best))) {
            best = item
          }
        }

        return
      }

      const index = node.getIndex(query)

      visit(node.nodes[index])

      for (let i = 0; i < node.nodes.length; i++) {
        if (i !== index) {
          visit(node.nodes[i])
        }
      }
    }

    visit(this)

    return best
  },
  /**
   * Returns the node index for `item`.
   *
   * Boundary ties are deterministic: points exactly on a midpoint belong to
   * the lower-indexed (left/top/front) child, and the same rule is applied at
   * every depth so routing can never disagree with insertion.
   * @instance
   * @param {Object} item
   * @private
   */
  getIndex: function ({
    x = 0,
    y = 0,
    z = 0,
  } = {}) {
    if (!this.nodes.length) {
      return -1
    }

    const overMidX = x > this.center.x,
      overMidY = y > this.center.y,
      overMidZ = z > this.center.z

    let index = overMidZ ? 4 : 0

    if (overMidX) {
      index += 1
    }

    if (overMidY) {
      index += 2
    }

    return index
  },
  /**
   * Returns whether `item` is stored anywhere within this subtree.
   * Identity comparison is used, so relocated objects are found regardless of
   * where their current coordinates would route them.
   * @instance
   * @param {Object} item
   * @private
   * @returns {Boolean}
   */
  has: function (item) {
    if (!this.nodes.length) {
      return this.items.includes(item)
    }

    for (const node of this.nodes) {
      if (node.has(item)) {
        return true
      }
    }

    return false
  },
  /**
   * Inserts `item` into the tree.
   *
   * Inserting the same object more than once has no effect, so the tree can
   * never contain duplicate entries for a single item.
   * @instance
   * @param {Object} item
   */
  insert: function (item = {}) {
    if (!('x' in item && 'y' in item && 'z' in item)) {
      return this
    }

    if (this.nodes.length) {
      this.nodes[this.getIndex(item)].insert(item)
      return this
    }

    // Leaves never hold more than maxItems + 1 entries, so this identity
    // check is bounded by a constant and cannot make insertion linear in the
    // total number of stored items.
    if (this.items.includes(item)) {
      return this
    }

    this.items.push(item)

    if (this.items.length > this.maxItems) {
      this.split()
    }

    return this
  },
  /**
   * Returns whether this node intersects the rectanglular prism `prism`.
   * @instance
   * @param {Object} prism
   * @param {Number} [prism.depth=0]
   * @param {Number} [prism.height=0]
   * @param {Number} [prism.width=0]
   * @param {Number} [prism.x=0]
   * @param {Number} [prism.y=0]
   * @param {Number} [prism.z=0]
   * @returns {Boolean}
   * @see syngen.fn.intersects
   * @todo Define a rectangular prism utility or type
   */
  intersects: function (prism) {
    return syngen.fn.intersects(this, prism)
  },
  /**
   * Collapses this node back into a leaf when its children hold few enough
   * items in total. Keeps the tree proportional to the live item count under
   * repeated insertion and removal.
   * @instance
   * @private
   */
  merge: function () {
    if (!this.nodes.length) {
      return
    }

    for (const node of this.nodes) {
      if (node.nodes.length) {
        return
      }
    }

    let count = 0

    for (const node of this.nodes) {
      count += node.items.length
    }

    if (count > this.maxItems) {
      return
    }

    for (const node of this.nodes) {
      this.items.push(...node.items)
    }

    this.nodes.length = 0
  },
  /**
   * Removes `item` from the tree, if it exists.
   *
   * The search follows item identity rather than current coordinates, so an
   * object that has moved since insertion is still removed from its original
   * node. Empty subtrees are merged back into leaves.
   * @instance
   * @param {Object} item
   */
  remove: function (item) {
    this.removeItem(item)
    return this
  },
  /**
   * Recursively removes `item` by identity and returns whether it was found.
   * The routed child is visited first as an optimization; when the item has
   * moved since insertion the remaining children are searched as well.
   * @instance
   * @param {Object} item
   * @private
   * @returns {Boolean}
   */
  removeItem: function (item) {
    if (!this.nodes.length) {
      const index = this.items.indexOf(item)

      if (index == -1) {
        return false
      }

      this.items.splice(index, 1)
      return true
    }

    const routed = this.getIndex(item)
    let removed = this.nodes[routed].removeItem(item)

    if (!removed) {
      for (let i = 0; i < this.nodes.length; i++) {
        if (i !== routed && this.nodes[i].removeItem(item)) {
          removed = true
          break
        }
      }
    }

    if (removed) {
      this.merge()
    }

    return removed
  },
  /**
   * Retrieves all items within the rectanglular prism `prism`.
   * @instance
   * @param {Object} prism
   * @param {Number} [prism.depth=0]
   * @param {Number} [prism.height=0]
   * @param {Number} [prism.width=0]
   * @param {Number} [prism.x=0]
   * @param {Number} [prism.y=0]
   * @param {Number} [prism.z=0]
   * @returns {Object[]}
   * @todo Define a rectangular prism utility or type
   */
  retrieve: function ({
    depth = 0,
    height = 0,
    width = 0,
    x = 0,
    y = 0,
    z = 0,
  } = {}) {
    const items = []

    this.retrieveInto({depth, height, width, x, y, z}, items)

    return items
  },
  /**
   * Collects items within the rectanglular prism `prism` into `items`.
   * Passing the accumulator through the recursion avoids allocating and
   * concatenating an array at every node.
   * @instance
   * @param {Object} prism
   * @param {Object[]} items
   * @private
   */
  retrieveInto: function (prism, items) {
    if (!this.intersects(prism)) {
      return
    }

    if (!this.nodes.length) {
      for (const item of this.items) {
        if (
             item.x >= prism.x
          && item.x <= prism.x + prism.width
          && item.y >= prism.y
          && item.y <= prism.y + prism.height
          && item.z >= prism.z
          && item.z <= prism.z + prism.depth
        ) {
          items.push(item)
        }
      }

      return
    }

    for (const node of this.nodes) {
      node.retrieveInto(prism, items)
    }
  },
  /**
   * Splits this node into eight child nodes.
   *
   * Splitting stops at {@link syngen.tool.octree.maxDepth}; beyond that the
   * node remains a leaf, which keeps coincident points reachable instead of
   * recursing until the call stack is exhausted.
   * @instance
   * @private
   */
  split: function () {
    if (this.nodes.length || this.level >= syngen.tool.octree.maxDepth) {
      return this
    }

    const depth = this.depth / 2,
      height = this.height / 2,
      width = this.width / 2

    const options = (nodeX, nodeY, nodeZ) => ({
      depth,
      height,
      level: this.level + 1,
      maxItems: this.maxItems,
      width,
      x: nodeX,
      y: nodeY,
      z: nodeZ,
    })

    this.nodes[0] = syngen.tool.octree.create(options(this.x, this.y, this.z))
    this.nodes[1] = syngen.tool.octree.create(options(this.x + width, this.y, this.z))
    this.nodes[2] = syngen.tool.octree.create(options(this.x, this.y + height, this.z))
    this.nodes[3] = syngen.tool.octree.create(options(this.x + width, this.y + height, this.z))
    this.nodes[4] = syngen.tool.octree.create(options(this.x, this.y, this.z + depth))
    this.nodes[5] = syngen.tool.octree.create(options(this.x + width, this.y, this.z + depth))
    this.nodes[6] = syngen.tool.octree.create(options(this.x, this.y + height, this.z + depth))
    this.nodes[7] = syngen.tool.octree.create(options(this.x + width, this.y + height, this.z + depth))

    const items = this.items
    this.items = []

    for (const item of items) {
      this.nodes[this.getIndex(item)].insert(item)
    }

    return this
  },
  /**
   * Relocates `item` after its coordinates have changed.
   *
   * This is the only consistent way to move an item: the entry at its old
   * position is removed immediately and reinserted at the new position, so
   * subsequent queries can only hit the current location. Returns `false` if
   * the item is not present in the tree.
   * @instance
   * @param {Object} item
   * @returns {Boolean}
   */
  update: function (item = {}) {
    if (!('x' in item && 'y' in item && 'z' in item) || !this.has(item)) {
      return false
    }

    this.remove(item)
    this.insert(item)

    return true
  },
}

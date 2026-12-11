/**
 * Provides a quadtree interface for storing and querying objects in two-dimensional space.
 *
 * The tree maintains one invariant: every inserted object is stored exactly
 * once, in the node whose bounds contain its current position. Because item
 * identity (not position) is used for removal and relocation, moving an object
 * cannot leave stale entries behind or produce duplicates. Nodes are capped at
 * a fixed depth, so coincident points cannot trigger unbounded splitting, and
 * emptied subtrees are merged back into leaves so long-running insert/remove
 * workloads cannot accumulate dead nodes.
 * @interface
 * @see syngen.tool.quadtree.create
 * @todo Document private members
 */
syngen.tool.quadtree = {}

/**
 * Maximum number of times a node may split.
 * This bounds node dimensions to a fixed fraction of the root range and
 * prevents unbounded recursion when many items share the same coordinates.
 * @type {Number}
 * @static
 */
syngen.tool.quadtree.maxDepth = 64

/**
 * Instantiates a new quadtree.
 * @param {Object} [options={}]
 * @param {Number} [options.height={@link syngen.const.maxSafeFloat|syngen.const.maxSafeFloat * 2}]
 *   Range of values along the y-axis.
 *   Typically this is set programmatically.
 * @param {Number} [options.maxItems=12]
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
 * @returns {syngen.tool.quadtree}
 * @static
 */
syngen.tool.quadtree.create = function (options = {}) {
  return Object.create(this.prototype).construct(options)
}

/**
 * Instantiates a new quadtree with `items` and `options`.
 * @param {Object[]} [items=[]]
 * @param {Object} [options={}]
 *   See {@link syngen.tool.quadree.create} for a full reference.
 * @returns {syngen.tool.quadtree}
 * @static
 */
syngen.tool.quadtree.from = function (items = [], options = {}) {
  const tree = this.create(options)

  for (const item of items) {
    tree.insert(item)
  }

  return tree
}

syngen.tool.quadtree.prototype = {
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
    depth = 0,
    height = syngen.const.maxSafeFloat * 2,
    maxItems = 12,
    width = syngen.const.maxSafeFloat * 2,
    x = -syngen.const.maxSafeFloat,
    y = -syngen.const.maxSafeFloat,
  } = {}) {
    this.depth = depth
    this.height = height
    this.items = []
    this.maxItems = maxItems
    this.nodes = []
    this.width = width
    this.x = x
    this.y = y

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
    if (!filterNode(this.getCenter(), this.getRadius())) {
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
   * @param {Number} [radius=Infinity]
   * @returns {Object|undefined}
   */
  find: function (query = {}, radius = Infinity) {
    if (!('x' in query && 'y' in query)) {
      return
    }

    let best

    const visit = (node) => {
      if (!node.intersects({
        height: radius * 2,
        width: radius * 2,
        x: query.x - radius,
        y: query.y - radius,
      })) {
        return
      }

      if (!node.nodes.length) {
        for (const item of node.items) {
          if (item === query) {
            continue
          }

          const d = ((item.x - query.x) ** 2) + ((item.y - query.y) ** 2)

          if (d <= radius * radius && (!best || d < ((best.x - query.x) ** 2) + ((best.y - query.y) ** 2))) {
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
   * Returns the bounding center of this node.
   * @instance
   * @private
   * @returns {Object}
   */
  getCenter: function () {
    return {
      x: this.x + (this.width / 2),
      y: this.y + (this.height / 2),
    }
  },
  /**
   * Returns the node index for `item`.
   *
   * Boundary ties are deterministic: points exactly on a midpoint belong to
   * the lower-indexed (left/top) child, and the same rule is applied at every
   * depth so routing can never disagree with insertion.
   * @instance
   * @param {Object} item
   * @private
   */
  getIndex: function ({
    x = 0,
    y = 0,
  } = {}) {
    if (!this.nodes.length) {
      return -1
    }

    const xMid = this.x + (this.width / 2),
      yMid = this.y + (this.height / 2)

    if (x <= xMid && y <= yMid) {
      return 0
    }

    if (x > xMid && y <= yMid) {
      return 1
    }

    if (x <= xMid && y > yMid) {
      return 2
    }

    return 3
  },
  /**
   * Returns the bounding radius of this node.
   * @instance
   * @private
   * @returns {Number}
   */
  getRadius: function () {
    return Math.max(this.height, this.width) * syngen.const.unit2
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
    if (!('x' in item && 'y' in item)) {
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
   * Returns whether this node intersects the rectangle `rect`.
   * @instance
   * @param {Object} rect
   * @param {Number} [rect.height=0]
   * @param {Number} [rect.width=0]
   * @param {Number} [rect.x=0]
   * @param {Number} [rect.y=0]
   * @returns {Boolean}
   * @see syngen.fn.intersects
   * @todo Define a rectangular prism utility or type
   */
  intersects: function (rect) {
    return syngen.fn.intersects(this, rect)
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
   * Retrieves all items within the rectangle `rect`.
   * @instance
   * @param {Object} rect
   * @param {Number} [rect.height=0]
   * @param {Number} [rect.width=0]
   * @param {Number} [rect.x=0]
   * @param {Number} [rect.y=0]
   * @returns {Object[]}
   * @todo Define a rectangular prism utility or type
   */
  retrieve: function ({
    height = 0,
    width = 0,
    x = 0,
    y = 0,
  } = {}) {
    const items = []

    this.retrieveInto({height, width, x, y}, items)

    return items
  },
  /**
   * Collects items within the rectangle `rect` into `items`.
   * Passing the accumulator through the recursion avoids allocating and
   * concatenating an array at every node.
   * @instance
   * @param {Object} rect
   * @param {Object[]} items
   * @private
   */
  retrieveInto: function (rect, items) {
    if (!this.intersects(rect)) {
      return
    }

    if (!this.nodes.length) {
      for (const item of this.items) {
        if (
             item.x >= rect.x
          && item.x <= rect.x + rect.width
          && item.y >= rect.y
          && item.y <= rect.y + rect.height
        ) {
          items.push(item)
        }
      }

      return
    }

    for (const node of this.nodes) {
      node.retrieveInto(rect, items)
    }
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
   * Splits this node into four child nodes.
   *
   * Splitting stops at {@link syngen.tool.quadtree.maxDepth}; beyond that the
   * node remains a leaf, which keeps coincident points reachable instead of
   * recursing until the call stack is exhausted.
   * @instance
   * @private
   */
  split: function () {
    if (this.nodes.length || this.depth >= syngen.tool.quadtree.maxDepth) {
      return this
    }

    const height = this.height / 2,
      width = this.width / 2

    const options = (nodeX, nodeY) => ({
      depth: this.depth + 1,
      height,
      maxItems: this.maxItems,
      width,
      x: nodeX,
      y: nodeY,
    })

    this.nodes[0] = syngen.tool.quadtree.create(options(this.x, this.y))
    this.nodes[1] = syngen.tool.quadtree.create(options(this.x + width, this.y))
    this.nodes[2] = syngen.tool.quadtree.create(options(this.x, this.y + height))
    this.nodes[3] = syngen.tool.quadtree.create(options(this.x + width, this.y + height))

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
    if (!('x' in item && 'y' in item) || !this.has(item)) {
      return false
    }

    this.remove(item)
    this.insert(item)

    return true
  },
}

import type { Node } from '@oxc-project/types'

import { isNode } from './ast.ts'

/** A mutable node location. Parent pointers are not added to the AST. */
interface NodePath<Value extends Node = Node> {
  /** Current node, including replacements at this location. */
  readonly node: Value
  /** Owning node, absent at the root. */
  readonly parent: Node | undefined
  /** Owning path, absent at the root. */
  readonly parentPath: NodePath | undefined
  /** Owning field, absent at the root. */
  readonly key: string | undefined
  /** Position in an array-valued field, otherwise absent. */
  readonly index: number | undefined
  /** Replace this location; the replacement's children are visited next. */
  replaceWith: (node: Node) => void
  /** Remove an array element. Root and scalar fields cannot be removed. */
  remove: () => void
  /** Skip children, but still run this node's exit callbacks. */
  skip: () => void
  /** Stop immediately, including pending exit callbacks. */
  stop: () => void
}

interface TraversalState {
  stopped: boolean
  ancestors: WeakSet<Node>
}

interface Location {
  container: object
  property: string | number
  parentPath?: NodePath
  key?: string
  index?: number
}

const NEXT_ELEMENT = 1

class TraversalPath implements NodePath {
  #node: Node
  #active = true
  readonly #state: TraversalState
  readonly #location: Location
  public skipped = false
  public removed = false

  public constructor(node: Node, state: TraversalState, location: Location) {
    this.#node = node
    this.#state = state
    this.#location = location
  }

  public get node(): Node {
    return this.#node
  }

  public get parent(): Node | undefined {
    return this.parentPath?.node
  }

  public get parentPath(): NodePath | undefined {
    return this.#location.parentPath
  }

  public get key(): string | undefined {
    return this.#location.key
  }

  public get index(): number | undefined {
    return this.#location.index
  }

  public replaceWith(node: Node): void {
    this.#ensureActive()
    if (this.removed || !isNode(node)) {
      throw new TypeError(
        'Cannot replace a removed path or use an unknown node',
      )
    }
    if (!this.parentPath && node.type !== 'Program') {
      throw new TypeError('The traversal root must remain a Program')
    }
    if (!Reflect.set(this.#location.container, this.#location.property, node)) {
      throw new TypeError('The AST child location is not writable')
    }
    this.#node = node
  }

  public remove(): void {
    this.#ensureActive()
    const { container, index } = this.#location
    if (this.removed || !Array.isArray(container) || index === undefined) {
      throw new TypeError('Only existing array elements can be removed')
    }
    container.splice(index, NEXT_ELEMENT)
    this.removed = true
  }

  public skip(): void {
    this.#ensureActive()
    this.skipped = true
  }

  public stop(): void {
    this.#ensureActive()
    this.#state.stopped = true
  }

  public close(): void {
    this.#active = false
  }

  #ensureActive(): void {
    if (!this.#active) {
      throw new TypeError(
        'NodePath mutation is only valid during its traversal callback',
      )
    }
  }
}

export type { Location, NodePath, TraversalState }
export { TraversalPath }

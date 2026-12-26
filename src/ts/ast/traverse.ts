import type { Node, Program } from '@oxc-project/types'

import { isNode, isRecord, visitorKeys } from './nodes.ts'
import type { NodeOf } from './nodes.ts'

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

/** Synchronous visitor; returned thenables are rejected. */
type VisitorCallback<Value extends Node = Node> = (
  path: NodePath<Value>,
) => void

/** Type-specific entry and exit callbacks. */
interface VisitorHooks<Value extends Node = Node> {
  enter?: VisitorCallback<Value>
  exit?: VisitorCallback<Value>
}

/** Global hooks and callbacks narrowed by each Oxc node discriminator. */
type Visitor = VisitorHooks & {
  [Type in Node['type']]?:
    | VisitorCallback<NodeOf<Type>>
    | VisitorHooks<NodeOf<Type>>
}

function isVisit(value: unknown): value is (path: NodePath) => unknown {
  return typeof value === 'function'
}

function invoke(visit: unknown, path: NodePath): void {
  if (!isVisit(visit)) {
    return
  }
  const result = visit(path)
  if (isRecord(result) && typeof result.then === 'function') {
    throw new TypeError(
      'Visitors must be synchronous; use a plugin run hook instead',
    )
  }
}

function dispatch(
  handler: unknown,
  phase: 'enter' | 'exit',
  path: NodePath,
): void {
  if (isVisit(handler)) {
    if (phase === 'enter') {
      invoke(handler, path)
    }
  } else if (isRecord(handler)) {
    invoke(handler[phase], path)
  }
}

/**
 * Mutate a Program in Oxc child-field order. Returns the possibly replaced
 * root.
 */
function traverse(program: Program, visitor: Visitor): Program {
  const state: TraversalState = { stopped: false, ancestors: new WeakSet() }
  const root = { program }

  const walker = {
    walkArray(values: unknown[], parent: NodePath, key: string): void {
      let index = 0
      while (index < values.length && !state.stopped) {
        const node: unknown = values[index]
        if (isNode(node)) {
          const path = new TraversalPath(node, state, {
            container: values,
            property: index,
            parentPath: parent,
            key,
            index,
          })
          this.walk(path)
          if (!path.removed) {
            index += NEXT_ELEMENT
          }
        } else {
          index += NEXT_ELEMENT
        }
      }
    },

    walkChildren(path: NodePath): void {
      for (const key of visitorKeys[path.node.type] ?? []) {
        if (state.stopped) {
          return
        }
        const value: unknown = Reflect.get(path.node, key)
        if (Array.isArray(value)) {
          this.walkArray(value, path, key)
        } else if (isNode(value)) {
          this.walk(
            new TraversalPath(value, state, {
              container: path.node,
              property: key,
              parentPath: path,
              key,
            }),
          )
        }
      }
    },

    walk(path: TraversalPath): void {
      try {
        this.visit(path)
      } finally {
        path.close()
      }
    },

    visit(path: TraversalPath): void {
      invoke(visitor.enter, path)
      if (state.stopped || path.removed) {
        return
      }
      dispatch(visitor[path.node.type], 'enter', path)
      if (state.stopped || path.removed) {
        return
      }
      const { node } = path
      if (state.ancestors.has(node)) {
        throw new TypeError('Cyclic AST child graph')
      }
      state.ancestors.add(node)
      if (!path.skipped) {
        this.walkChildren(path)
      }
      state.ancestors.delete(node)
      if (!state.stopped && !path.removed) {
        dispatch(visitor[path.node.type], 'exit', path)
        if (!state.stopped && !path.removed) {
          invoke(visitor.exit, path)
        }
      }
    },
  }

  walker.walk(
    new TraversalPath(program, state, { container: root, property: 'program' }),
  )
  return root.program
}

export type { NodePath, Visitor, VisitorCallback, VisitorHooks }
export { traverse }

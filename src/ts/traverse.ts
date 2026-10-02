import type { Node, Program } from '@oxc-project/types'

import { isNode, isRecord, visitorKeys } from './ast.ts'
import type { NodeOf } from './ast.ts'
import { TraversalPath } from './path.ts'
import type { NodePath, TraversalState } from './path.ts'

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

const NEXT_ELEMENT = 1

class Traversal {
  readonly #visitor: Visitor
  readonly #state: TraversalState = { stopped: false, ancestors: new WeakSet() }

  public constructor(visitor: Visitor) {
    this.#visitor = visitor
  }

  public run(program: Program): Program {
    const root = { program }
    this.#walk(
      new TraversalPath(program, this.#state, {
        container: root,
        property: 'program',
      }),
    )
    return root.program
  }

  #walkArray(values: unknown[], parent: NodePath, key: string): void {
    let index = 0
    while (index < values.length && !this.#state.stopped) {
      const node: unknown = values[index]
      if (isNode(node)) {
        const path = new TraversalPath(node, this.#state, {
          container: values,
          property: index,
          parentPath: parent,
          key,
          index,
        })
        this.#walk(path)
        if (!path.removed) {
          index += NEXT_ELEMENT
        }
      } else {
        index += NEXT_ELEMENT
      }
    }
  }

  #walkChildren(path: NodePath): void {
    for (const key of visitorKeys[path.node.type] ?? []) {
      if (this.#state.stopped) {
        return
      }
      const value: unknown = Reflect.get(path.node, key)
      if (Array.isArray(value)) {
        this.#walkArray(value, path, key)
      } else if (isNode(value)) {
        this.#walk(
          new TraversalPath(value, this.#state, {
            container: path.node,
            property: key,
            parentPath: path,
            key,
          }),
        )
      }
    }
  }

  #walk(path: TraversalPath): void {
    try {
      this.#visit(path)
    } finally {
      path.close()
    }
  }

  #visit(path: TraversalPath): void {
    invoke(this.#visitor.enter, path)
    if (this.#state.stopped || path.removed) {
      return
    }
    dispatch(this.#visitor[path.node.type], 'enter', path)
    if (this.#state.stopped || path.removed) {
      return
    }
    const { node } = path
    if (this.#state.ancestors.has(node)) {
      throw new TypeError('Cyclic AST child graph')
    }
    this.#state.ancestors.add(node)
    if (!path.skipped) {
      this.#walkChildren(path)
    }
    this.#state.ancestors.delete(node)
    if (!this.#state.stopped && !path.removed) {
      dispatch(this.#visitor[path.node.type], 'exit', path)
      if (!this.#state.stopped && !path.removed) {
        invoke(this.#visitor.exit, path)
      }
    }
  }
}

/**
 * Mutate a Program in Oxc child-field order. Returns the possibly replaced
 * root.
 */
function traverse(program: Program, visitor: Visitor): Program {
  return new Traversal(visitor).run(program)
}

export type { NodePath } from './path.ts'
export type { Visitor, VisitorCallback, VisitorHooks }
export { traverse }

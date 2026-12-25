import type {
  IdentifierReference,
  Node,
  Program,
  Span,
} from '@oxc-project/types'

import keys from './visitor-keys.json'

/** Child-field order from Oxc 0.164.0, excluding metadata and parent pointers. */
const visitorKeys: Readonly<Record<string, readonly string[]>> = Object.freeze(
  Object.fromEntries(
    Object.entries(keys).map(([type, children]) => [
      type,
      Object.freeze(children),
    ]),
  ),
)

/** Oxc ESTree node types sharing a discriminator. */
type NarrowNode<
  Value extends Node,
  Type extends Node['type'],
> = Value extends Node
  ? Type extends Value['type']
    ? Value & { type: Type }
    : never
  : never

type NodeOf<Type extends Node['type']> = NarrowNode<Node, Type>

type Fields<Value> = Value extends Node
  ? Omit<Value, 'type' | 'start' | 'end' | 'range' | 'parent'> & Partial<Span>
  : never

/** Recognize supported Oxc nodes without following caller-supplied metadata. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && Boolean(value)
}

function isNode(value: unknown): value is Node {
  return (
    isRecord(value)
    && typeof value.type === 'string'
    && Object.hasOwn(visitorKeys, value.type)
  )
}

/** Build a typed Oxc node. Synthetic spans default to zero. */
function createNode(
  type: 'Identifier',
  fields: Fields<IdentifierReference>,
): IdentifierReference
function createNode<Type extends Node['type']>(
  type: Type,
  fields: Fields<NodeOf<Type>>,
): NodeOf<Type>
function createNode(type: Node['type'], fields: Partial<Node>): Node {
  const value = { start: 0, end: 0, ...fields, type }
  if (!isNode(value)) {
    throw new TypeError('Unsupported Oxc node type')
  }
  return value
}

function reviveLiteral(_key: string, value: unknown): unknown {
  if (!isNode(value) || value.type !== 'Literal') {
    return value
  }
  if ('bigint' in value) {
    value.value = BigInt(value.bigint)
  } else if ('regex' in value) {
    try {
      value.value = new RegExp(value.regex.pattern, value.regex.flags)
    } catch {
      return value
    }
  }
  return value
}

/** Decode Oxc's lossless JSON envelope, including BigInt and RegExp values. */
function deserializeProgram(json: string): Program {
  const value: unknown = JSON.parse(json, reviveLiteral)
  if (
    !isRecord(value)
    || !isNode(value.node)
    || value.node.type !== 'Program'
  ) {
    throw new TypeError('The Oxc binding returned an invalid Program')
  }
  return value.node
}

/**
 * Oxc emits a null raw spelling for synthetic literals. The converter expects
 * it absent.
 */
const MAX_NATIVE_AST_DEPTH = 512
const MAX_NATIVE_AST_NODES = 1_000_000
const ROOT_DEPTH = 0
const CHILD_DEPTH = 1

function normalizeArray(
  nodes: readonly unknown[],
  normalize: (node: Node) => Node,
): readonly unknown[] {
  if (nodes.length > MAX_NATIVE_AST_NODES) {
    return nodes
  }
  let copy: unknown[] | undefined = undefined
  for (const [index, node] of nodes.entries()) {
    let next = node
    if (isNode(node)) {
      next = normalize(node)
    }
    if (next !== node) {
      // Mapping copies the array without turning invalid sparse slots into undefined.
      copy ??= nodes.map((element) => element)
      copy[index] = next
    }
  }
  return copy ?? nodes
}

/** Normalize only the native transport representation, not the actual Program. */
function forNativeProgram(program: Program): object {
  const active = new WeakSet<Node>()
  const converted = new WeakMap<Node, Node>()
  let remaining = MAX_NATIVE_AST_NODES

  function normalizeRaw(node: Node, depth: number): Node {
    if (
      depth > MAX_NATIVE_AST_DEPTH
      || remaining <= ROOT_DEPTH
      || active.has(node)
    ) {
      // Leave invalid structures intact so the converter reports their AST path.
      return node
    }
    const cached = converted.get(node)
    if (cached !== undefined) {
      return cached
    }
    remaining -= CHILD_DEPTH
    active.add(node)
    let copy: Node | undefined = undefined
    if (node.type === 'Literal' && node.raw === null) {
      copy = { ...node }
      Reflect.deleteProperty(copy, 'raw')
    }
    for (const key of visitorKeys[node.type] ?? []) {
      const child: unknown = Reflect.get(node, key)
      const nextDepth = depth + CHILD_DEPTH
      let next = child
      if (Array.isArray(child)) {
        next = normalizeArray(child, (element) =>
          normalizeRaw(element, nextDepth),
        )
      } else if (isNode(child)) {
        next = normalizeRaw(child, nextDepth)
      }
      if (next !== child) {
        copy ??= { ...node }
        Reflect.set(copy, key, next)
      }
    }
    active.delete(node)
    const result = copy ?? node
    converted.set(node, result)
    return result
  }

  return normalizeRaw(program, ROOT_DEPTH)
}

export type { NodeOf }
export {
  createNode,
  deserializeProgram,
  forNativeProgram,
  isNode,
  isRecord,
  visitorKeys,
}

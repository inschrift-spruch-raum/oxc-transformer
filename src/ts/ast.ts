import type {
  IdentifierReference,
  Node,
  Program,
  Span,
} from '@oxc-project/types'

import keys from './visitor-keys.json'

/** Child-field order from Oxc 0.157.0, excluding metadata and parent pointers. */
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

export type { NodeOf }
export { createNode, deserializeProgram, isNode, isRecord, visitorKeys }

import type { IdentifierReference, Node, Span } from '@oxc-project/types'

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

export type { NodeOf }
export { createNode, isNode, isRecord, visitorKeys }

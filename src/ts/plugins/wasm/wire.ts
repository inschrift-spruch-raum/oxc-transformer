import { isNode, isRecord } from '#src/ast/nodes'
import { decodePluginOutput } from '#src/plugins/contract'
import type { PluginInput, PluginOutput } from '#src/plugins/contract'

/** Maximum UTF-8 encoded plugin request or response size (16 MiB). */
const MAX_PLUGIN_BYTES = 16_777_216
const MAX_DEPTH = 128
const MAX_VALUES = 1_000_000
const ROOT_DEPTH = 0
const STEP = 1
const JSON_NULL: unknown = JSON.parse('null')
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

interface Budget {
  count: number
}

interface Location {
  readonly depth: number
  readonly program: boolean
}

const root: Location = { depth: ROOT_DEPTH, program: false }

function child(location: Location, key?: string): Location {
  return {
    depth: location.depth + STEP,
    program:
      location.program || (location.depth === ROOT_DEPTH && key === 'program'),
  }
}

function checkDepth(depth: number): void {
  if (depth > MAX_DEPTH) {
    throw new TypeError('Plugin payload exceeds maximum depth')
  }
}

function checkCount(count: number): void {
  if (count > MAX_VALUES) {
    throw new TypeError('Plugin payload exceeds maximum value count')
  }
}

function account(budget: Budget, location: Location): void {
  checkDepth(location.depth)
  budget.count += STEP
  checkCount(budget.count)
}

function checkSize(size: number): void {
  if (size > MAX_PLUGIN_BYTES) {
    throw new TypeError('Plugin payload exceeds maximum byte size')
  }
}

function checkNumber(value: unknown): void {
  if (typeof value === 'number' && !Number.isFinite(value)) {
    throw new TypeError('Plugin payload contains a non-finite number')
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && !Array.isArray(value)
}

function readOwn(value: object, key: PropertyKey): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key)
  if (descriptor !== undefined && Object.hasOwn(descriptor, 'value')) {
    return descriptor.value as unknown
  }
  throw new TypeError('Plugin payload contains an accessor or sparse array')
}

function readBigInt(value: unknown): bigint {
  if (
    typeof value !== 'string'
    || !/^-?\d+$/u.test(value)
    || value.trim() !== value
  ) {
    throw new TypeError('Plugin BigInt literal requires a decimal string')
  }
  return BigInt(value)
}

function readRegExp(value: unknown): RegExp {
  if (
    !isObject(value)
    || typeof value.pattern !== 'string'
    || typeof value.flags !== 'string'
  ) {
    throw new TypeError(
      'Plugin RegExp literal requires pattern and flags strings',
    )
  }
  try {
    return new RegExp(value.pattern, value.flags)
  } catch {
    throw new TypeError('Plugin RegExp literal has an invalid pattern or flags')
  }
}

function normalizeBigInt(fields: Record<string, unknown>, value: bigint): void {
  if (Object.hasOwn(fields, 'regex')) {
    throw new TypeError('Plugin BigInt literal cannot have RegExp metadata')
  }
  if (Object.hasOwn(fields, 'bigint')) {
    if (readBigInt(fields.bigint) !== value) {
      throw new TypeError('Plugin BigInt metadata does not match its value')
    }
  } else {
    fields.bigint = String(value)
  }
  fields.value = JSON_NULL
}

function normalizeRegExp(fields: Record<string, unknown>, value: RegExp): void {
  if (Object.hasOwn(fields, 'bigint')) {
    throw new TypeError('Plugin RegExp literal cannot have BigInt metadata')
  }
  if (Object.hasOwn(fields, 'regex')) {
    const metadata = readRegExp(fields.regex)
    if (metadata.source !== value.source || metadata.flags !== value.flags) {
      throw new TypeError('Plugin RegExp metadata does not match its value')
    }
  } else {
    fields.regex = { pattern: value.source, flags: value.flags }
  }
  fields.value = JSON_NULL
}

function readWireLiteral(
  fields: Record<string, unknown>,
): bigint | RegExp | undefined {
  const bigint = Object.hasOwn(fields, 'bigint')
  const regex = Object.hasOwn(fields, 'regex')
  if (!bigint && !regex) {
    return undefined
  }
  if (fields.value !== JSON_NULL || (bigint && regex)) {
    throw new TypeError(
      'Plugin special literal requires a null value and one metadata field',
    )
  }
  if (bigint) {
    return readBigInt(fields.bigint)
  }
  return readRegExp(fields.regex)
}

function normalizeLiteral(fields: Record<string, unknown>): void {
  const { value } = fields
  if (typeof value === 'bigint') {
    normalizeBigInt(fields, value)
  } else if (value instanceof RegExp) {
    normalizeRegExp(fields, value)
  } else {
    readWireLiteral(fields)
  }
}

function getFields(value: object, location: Location): Record<string, unknown> {
  const prototype: unknown = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError('Plugin payload contains a non-JSON object')
  }
  const node = location.program && isNode(value)
  const fields = Object.fromEntries(
    Object.keys(value)
      .filter((key) => !(node && key === 'parent'))
      .map((key): [string, unknown] => [key, readOwn(value, key)])
      .filter(([, field]) => field !== undefined),
  )
  if (node && value.type === 'Literal') {
    normalizeLiteral(fields)
  }
  return fields
}

function serializeRequest(request: object): Uint8Array {
  const budget: Budget = { count: ROOT_DEPTH }
  const ancestors = new WeakSet<object>()

  function visit(value: unknown, location: Location): unknown {
    account(budget, location)
    checkNumber(value)
    if (
      value === null
      || typeof value === 'string'
      || typeof value === 'boolean'
      || typeof value === 'number'
    ) {
      return value
    }
    if (typeof value !== 'object') {
      throw new TypeError('Plugin payload contains an unsupported value')
    }
    if (ancestors.has(value)) {
      throw new TypeError('Plugin payload contains a cycle')
    }
    ancestors.add(value)
    try {
      if (Array.isArray(value)) {
        checkCount(budget.count + value.length)
        const children: unknown[] = []
        const locationInArray = child(location)
        for (let index = ROOT_DEPTH; index < value.length; index += STEP) {
          children.push(visit(readOwn(value, index), locationInArray))
        }
        return children
      }
      const fields = getFields(value, location)
      return Object.fromEntries(
        Object.entries(fields).map(([key, field]): [string, unknown] => [
          key,
          visit(field, child(location, key)),
        ]),
      )
    } finally {
      ancestors.delete(value)
    }
  }

  const text = JSON.stringify(visit(request, root))
  checkSize(text.length)
  const bytes = encoder.encode(text)
  checkSize(bytes.byteLength)
  return bytes
}

/** Check container depth before JSON.parse allocates an arbitrarily deep tree. */
function checkJsonNesting(text: string): void {
  let depth = ROOT_DEPTH
  let quoted = false
  for (let index = ROOT_DEPTH; index < text.length; index += STEP) {
    const character = text[index]
    if (character === '"') {
      quoted = !quoted
    } else if (quoted && character === '\\') {
      index += STEP
    } else if (!quoted) {
      if (character === '{' || character === '[') {
        checkDepth(depth)
        depth += STEP
      } else if (character === '}' || character === ']') {
        depth -= STEP
      }
    }
  }
}

function parseResponse(bytes: Uint8Array): unknown {
  if (!(bytes instanceof Uint8Array)) {
    throw new TypeError('Plugin payload must be a Uint8Array')
  }
  checkSize(bytes.byteLength)
  let text = ''
  try {
    text = decoder.decode(bytes)
  } catch {
    throw new TypeError('Plugin payload is not valid UTF-8')
  }
  checkJsonNesting(text)
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new TypeError('Plugin payload is not valid JSON')
  }
}

function visitResponse(
  value: unknown,
  budget: Budget,
  location: Location,
): void {
  account(budget, location)
  checkNumber(value)
  if (Array.isArray(value)) {
    checkCount(budget.count + value.length)
    const locationInArray = child(location)
    const items: readonly unknown[] = value
    for (const item of items) {
      visitResponse(item, budget, locationInArray)
    }
  } else if (isObject(value)) {
    for (const [key, item] of Object.entries(value)) {
      visitResponse(item, budget, child(location, key))
    }
    if (location.program && isNode(value)) {
      Reflect.deleteProperty(value, 'parent')
      if (value.type === 'Literal') {
        const literal = readWireLiteral(value)
        if (literal !== undefined) {
          Object.assign(value, { value: literal })
        }
      }
    }
  }
}

function encodePluginRequest(
  input: PluginInput,
  options?: unknown,
): Uint8Array {
  if (
    !isObject(input)
    || typeof input.filename !== 'string'
    || typeof input.sourceText !== 'string'
  ) {
    throw new TypeError(
      'Plugin request requires filename and sourceText strings',
    )
  }
  const { filename, sourceText, comments, program, semantic } = input
  if (
    !Array.isArray(comments)
    || !isObject(semantic)
    || !isNode(program)
    || program.type !== 'Program'
    || !Array.isArray(program.body)
  ) {
    throw new TypeError(
      'Plugin request contains invalid comments, Program, or semantic data',
    )
  }
  return serializeRequest({
    filename,
    sourceText,
    comments,
    program,
    semantic,
    options,
  })
}

function decodePluginResponse(bytes: Uint8Array): PluginOutput {
  const value = parseResponse(bytes)
  if (!isObject(value)) {
    throw new TypeError('Plugin response must be an object')
  }
  visitResponse(value, { count: ROOT_DEPTH }, root)
  return decodePluginOutput(value)
}

export { MAX_PLUGIN_BYTES, decodePluginResponse, encodePluginRequest }

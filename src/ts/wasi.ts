import type { Node, Program } from '@oxc-project/types'

import {
  analyzeAstSync,
  bindingTarget as bindingTargetWasi,
  generateAstSync,
  parseSync as parseSyncWasi,
  parse as parseWasi,
  targetFeaturesSync,
  transformAstSync,
} from '#wasm/transformer.wasi'
import type {
  AnalyzeResult,
  CodegenOptions,
  OfficialTargetFeatures,
  OfficialTransformOptions,
  ParseOptions,
  ParseResult as WasiParseResult,
} from '#wasm/transformer.wasi'

import { isNode, isRecord, visitorKeys } from './ast/nodes.ts'
import type { PluginStage, ScopedResult } from './plugins/contract.ts'

/** Binding flavor used by every supported runtime. */
type BindingTarget = 'wasm32-wasi'

/** Report which WASI artifact was loaded. */
function bindingTarget(): BindingTarget {
  const target = bindingTargetWasi()
  if (target !== 'wasm32-wasi') {
    throw new Error(`Unsupported oxc-transformer binding target: ${target}`)
  }
  return target
}

const MAX_NATIVE_AST_DEPTH = 512
const MAX_NATIVE_AST_NODES = 1_000_000
const ROOT_DEPTH = 0
const CHILD_DEPTH = 1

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

/** Normalize native transport without mutating the Program. */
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
    // Oxc emits null raw spellings for synthetic literals; the converter wants them absent.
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

/** Oxc ESTree parsing result. All offsets use UTF-16 code units. */
interface ParseResult extends Omit<WasiParseResult, 'astJson'> {
  /** Mutable AST with the official Oxc node types. */
  program: Program
}

function decodeParseResult(result: WasiParseResult): ParseResult {
  const { astJson, ...metadata } = result
  return { ...metadata, program: deserializeProgram(astJson) }
}

/** Internal synchronous parser for tests and AST fixtures. */
function parseSync(
  filename: string,
  sourceText: string,
  options?: ParseOptions,
): ParseResult {
  return decodeParseResult(parseSyncWasi(filename, sourceText, options))
}

/** Internal pipeline stage: parse on a WASI worker into a JavaScript AST. */
async function parse(
  filename: string,
  sourceText: string,
  options?: ParseOptions,
): Promise<ParseResult> {
  return decodeParseResult(await parseWasi(filename, sourceText, options))
}

/** Analyze the current Program rather than reparsing the original source. */
function analyzeProgram(input: PluginStage): AnalyzeResult {
  const { filename, sourceText, program, comments, sourceMode } = input
  return analyzeAstSync(
    filename,
    sourceText,
    forNativeProgram(program),
    comments,
    sourceMode,
  )
}

/** Select one Oxc pass and let WASI analyze and transform the same Program. */
function applyBuiltinPass(
  input: PluginStage,
  name: string,
  options?: OfficialTransformOptions,
): ScopedResult {
  const { filename, sourceText, program, comments, sourceMode } = input
  const result = transformAstSync(
    filename,
    sourceText,
    forNativeProgram(program),
    comments,
    sourceMode,
    name,
    options,
  )
  return {
    program: deserializeProgram(result.astJson),
    sourceMode: result.sourceType,
    diagnostics: result.errors,
  }
}

/** Oxc feature gates for the requested target; not a runnable plugin sequence. */
function getOxcTargetFeatures(
  targets: string | readonly string[],
): OfficialTargetFeatures {
  if (typeof targets === 'string') {
    return targetFeaturesSync([targets])
  }
  return targetFeaturesSync([...targets])
}

const SOURCE_MAP_VERSION = 3

/** Original-source version 3 map emitted by native Oxc Codegen. */
interface SourceMap {
  version: typeof SOURCE_MAP_VERSION
  sources: (string | null)[]
  names: string[]
  mappings: string
  file?: string
  sourceRoot?: string
  sourcesContent?: (string | null)[]
  ignoreList?: number[]
}

/** Generated code and an optional original-source map. */
interface GenerateResult {
  code: string
  map?: SourceMap
}

function isString(value: unknown): value is string {
  return typeof value === 'string'
}

function isNullableStringArray(value: unknown): value is (string | null)[] {
  return (
    Array.isArray(value)
    && value.every((entry: unknown) => entry === null || isString(entry))
  )
}

function isSourceMap(value: unknown): value is SourceMap {
  return (
    isRecord(value)
    && value.version === SOURCE_MAP_VERSION
    && isString(value.mappings)
    && Array.isArray(value.names)
    && value.names.every(isString)
    && isNullableStringArray(value.sources)
    && (value.sourcesContent === undefined
      || isNullableStringArray(value.sourcesContent))
    && (value.file === undefined || isString(value.file))
    && (value.sourceRoot === undefined || isString(value.sourceRoot))
    && (value.ignoreList === undefined
      || (Array.isArray(value.ignoreList)
        && value.ignoreList.every(Number.isSafeInteger)))
  )
}

/** Internal stage: generate from the current Oxc Program and original source. */
function generate(
  input: PluginStage,
  options?: CodegenOptions,
): GenerateResult {
  const { filename, sourceText, program, comments, sourceMode } = input
  const { code, map } = generateAstSync(
    filename,
    sourceText,
    forNativeProgram(program),
    comments,
    sourceMode,
    options,
  )
  if (map === undefined) {
    return { code }
  }
  const parsed: unknown = JSON.parse(map)
  if (!isSourceMap(parsed)) {
    throw new TypeError('The Oxc binding returned an invalid source map')
  }
  return { code, map: parsed }
}

export type { CodegenOptions, ParseOptions } from '#wasm/transformer.wasi'
export type { BindingTarget, GenerateResult, ParseResult, SourceMap }
export {
  analyzeProgram,
  applyBuiltinPass,
  bindingTarget,
  generate,
  getOxcTargetFeatures,
  parse,
  parseSync,
}

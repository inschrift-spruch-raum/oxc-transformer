import type { Program } from '@oxc-project/types'

import { generateAstSync } from '#wasm/transformer.wasi'
import type { NativeCodegenOptions } from '#wasm/transformer.wasi'

import { forNativeProgram, isRecord } from './ast.ts'
import type { Comment } from './parse.ts'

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

/** Oxc ESTree plus the original text and metadata to which its offsets refer. */
interface GenerateInput {
  readonly filename: string
  readonly sourceText: string
  readonly program: Program
  readonly comments: readonly Comment[]
  readonly sourceType: string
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

/** Generate directly from the supplied Oxc Program with native Oxc Codegen. */
function generate(
  input: GenerateInput,
  options?: NativeCodegenOptions,
): GenerateResult {
  const { filename, sourceText, program, comments, sourceType } = input
  const { code, map } = generateAstSync(
    filename,
    sourceText,
    forNativeProgram(program),
    comments,
    sourceType,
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

export type { GenerateInput, GenerateResult, SourceMap }
export type {
  NativeCodegenOptions,
  NativeCodegenOptions as CodegenOptions,
} from '#wasm/transformer.wasi'
export { generate }

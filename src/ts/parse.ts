import type { Program } from '@oxc-project/types'

import {
  parseSync as parseSyncWasi,
  parse as parseWasi,
} from '#wasm/transformer.wasi'
import type {
  ParseOptions,
  ParseResult as WasiParseResult,
} from '#wasm/transformer.wasi'

import { deserializeProgram } from './ast.ts'
import type { Diagnostic } from './types.ts'

/** Oxc ESTree parsing result. All offsets use UTF-16 code units. */
interface ParseResult extends Omit<WasiParseResult, 'astJson' | 'errors'> {
  /** Mutable AST with the official Oxc node types. */
  program: Program
  /** Parser diagnostics in the same shape as oxc-semantic. */
  errors: Diagnostic[]
}

function decode(result: WasiParseResult): ParseResult {
  const { astJson, ...metadata } = result
  return { ...metadata, program: deserializeProgram(astJson) }
}

/** Parse on the current thread. Filename and options follow oxc-parser. */
function parseSync(
  filename: string,
  sourceText: string,
  options?: ParseOptions,
): ParseResult {
  return decode(parseSyncWasi(filename, sourceText, options))
}

/** Parse on a WASI worker. The returned AST belongs to JavaScript. */
async function parse(
  filename: string,
  sourceText: string,
  options?: ParseOptions,
): Promise<ParseResult> {
  return decode(await parseWasi(filename, sourceText, options))
}

export type { ParseResult }
export type { Comment, ParseOptions } from '#wasm/transformer.wasi'
export { parse, parseSync }

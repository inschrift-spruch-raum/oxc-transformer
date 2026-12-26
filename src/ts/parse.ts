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

/** Oxc ESTree parsing result. All offsets use UTF-16 code units. */
interface ParseResult extends Omit<WasiParseResult, 'astJson'> {
  /** Mutable AST with the official Oxc node types. */
  program: Program
}

function decode(result: WasiParseResult): ParseResult {
  const { astJson, ...metadata } = result
  return { ...metadata, program: deserializeProgram(astJson) }
}

/** Internal synchronous parser for tests and AST fixtures. */
function parseSync(
  filename: string,
  sourceText: string,
  options?: ParseOptions,
): ParseResult {
  return decode(parseSyncWasi(filename, sourceText, options))
}

/** Internal pipeline stage: parse on a WASI worker into a JavaScript AST. */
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

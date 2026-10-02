import type { Program } from '@oxc-project/types'

import { analyze } from '#wasm/transformer.wasi'

import { generate } from './generate.ts'
import type { CodegenOptions, GenerateResult } from './generate.ts'
import { lower } from './lower.ts'
import type { LowerOptions } from './lower.ts'
import { parse } from './parse.ts'
import type { Comment, ParseOptions, ParseResult } from './parse.ts'
import { traverse } from './traverse.ts'
import type { Visitor } from './traverse.ts'
import type { AnalyzeResult } from './types.ts'

/**
 * Original-source context. Semantic IDs and offsets are a snapshot, not live
 * handles.
 */
interface TransformContext {
  readonly filename: string
  readonly sourceText: string
  readonly comments: readonly Comment[]
  /** Available when semantic is enabled. Invalidated by AST/source edits. */
  readonly semantic?: AnalyzeResult
}

/** Plugins run sequentially: run hook first, then this plugin's visitor. */
interface TransformPlugin {
  name?: string
  /** Mutate the Program. Async work is allowed here, but not in visitors. */
  run?: (program: Program, context: TransformContext) => void | Promise<void>
  visitor?: Visitor
}

/** Configure parsing, ordered JS plugins, printing and optional native lowering. */
interface TransformOptions extends ParseOptions {
  /** Global visitor runs before the plugins. */
  visitor?: Visitor
  plugins?: readonly TransformPlugin[]
  /** Analyze the original source for plugin run hooks. Defaults to false. */
  semantic?: boolean
  /** Source text/filename default to the original input. */
  codegen?: CodegenOptions
  /** Apply native lowering after the JS edits have been printed. */
  lower?: Omit<LowerOptions, 'sourcemap'>
}

/** Program is the edited, pre-lowering AST; errors are Oxc diagnostics. */
interface TransformResult
  extends GenerateResult, Omit<ParseResult, 'sourceType'> {}

const NO_ERRORS = 0

async function runPlugins(
  parsed: ParseResult,
  options: TransformOptions,
  context: TransformContext,
): Promise<Program> {
  let { program } = parsed
  if (options.visitor) {
    program = traverse(program, options.visitor)
  }
  const iterator = (options.plugins ?? []).values()
  async function runNext(): Promise<Program> {
    const current = iterator.next()
    if (current.done === true) {
      return program
    }
    const { value: plugin } = current
    await plugin.run?.(program, context)
    if (plugin.visitor) {
      program = traverse(program, plugin.visitor)
    }
    return runNext()
  }
  const result = await runNext()
  return result
}

async function createContext(
  input: { filename: string; sourceText: string },
  options: TransformOptions,
  comments: readonly Comment[],
): Promise<TransformContext> {
  const context = { ...input, comments }
  if (options.semantic !== true) {
    return context
  }
  return {
    ...context,
    semantic: await analyze(input.filename, input.sourceText, options),
  }
}

function nativeOptions(
  options: TransformOptions,
  parsed: ParseResult,
): LowerOptions {
  const result: LowerOptions = { ...options.lower }
  if (!result.lang && options.lang) {
    result.lang = options.lang
  }
  if (!result.sourceType) {
    result.sourceType = parsed.program.sourceType
    if (parsed.sourceType.endsWith('/commonjs')) {
      result.sourceType = 'commonjs'
    }
  }
  return result
}

/** Parse, run JavaScript plugins, print, and optionally lower with native Oxc. */
async function transform(
  filename: string,
  sourceText: string,
  options: TransformOptions = {},
): Promise<TransformResult> {
  if (options.lower && options.codegen?.sourcemap === true) {
    throw new TypeError(
      'Source maps cannot yet be composed across custom edits and native lowering',
    )
  }
  const parsed = await parse(filename, sourceText, options)
  if (parsed.errors.length > NO_ERRORS) {
    return {
      code: '',
      program: parsed.program,
      comments: parsed.comments,
      errors: parsed.errors,
    }
  }
  const context = await createContext(
    { filename, sourceText },
    options,
    parsed.comments,
  )
  if (context.semantic && context.semantic.diagnostics.length > NO_ERRORS) {
    return {
      code: '',
      program: parsed.program,
      comments: parsed.comments,
      errors: context.semantic.diagnostics,
    }
  }
  const program = await runPlugins(parsed, options, context)
  const generated = await generate(program, {
    sourceText,
    sourceFilename: filename,
    jsx: parsed.sourceType.startsWith('tsx'),
    ...options.codegen,
  })
  if (options.lower) {
    const lowered = await lower(
      filename,
      generated.code,
      nativeOptions(options, parsed),
    )
    return {
      code: lowered.code,
      program,
      comments: parsed.comments,
      errors: lowered.errors,
    }
  }
  return {
    ...generated,
    program,
    comments: parsed.comments,
    errors: parsed.errors,
  }
}

export type {
  TransformContext,
  TransformOptions,
  TransformPlugin,
  TransformResult,
}
export { transform }

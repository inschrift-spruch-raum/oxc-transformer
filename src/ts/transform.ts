import { analyzeAstSync } from '#wasm/transformer.wasi'

import { forNativeProgram } from './ast.ts'
import { generate } from './generate.ts'
import type { CodegenOptions, GenerateResult } from './generate.ts'
import { parse } from './parse.ts'
import type { ParseOptions, ParseResult } from './parse.ts'
import { dispatchPlugins } from './plugin-dispatch.ts'
import type { TransformPlugin } from './plugin-dispatch.ts'

/** Configure parsing, the sole ordered plugin sequence and native codegen. */
interface TransformOptions extends Omit<
  ParseOptions,
  'astType' | 'showSemanticErrors'
> {
  /** Plugins run exactly in array order. No transforms are added implicitly. */
  plugins?: readonly TransformPlugin[]
  /** Settings for the final native Oxc code generation stage. */
  codegen?: CodegenOptions
}

/**
 * Native output, original comments and diagnostics, and the final ESTree
 * Program and source mode. The Program is never reconstructed from output
 * code.
 */
interface TransformResult extends GenerateResult, ParseResult {}

const NO_ERRORS = 0

/**
 * Parse source, run the caller’s plugins in order, and generate native Oxc
 * code. JavaScript plugins can inspect and edit the current AST and read its
 * semantic snapshot through their `run` input.
 */
async function transform(
  filename: string,
  sourceText: string,
  options: TransformOptions = {},
): Promise<TransformResult> {
  const { plugins = [], codegen, ...parseOptions } = options
  const sequence = [...plugins]
  // Keep all converter fields even if an untyped caller passes parser-only options.
  Reflect.deleteProperty(parseOptions, 'astType')
  const parsed = await parse(filename, sourceText, {
    ...parseOptions,
    showSemanticErrors: false,
  })
  if (parsed.errors.length > NO_ERRORS) {
    return { ...parsed, code: '' }
  }

  const { comments } = parsed
  const { program, sourceMode, diagnostics } = await dispatchPlugins(
    {
      filename,
      sourceText,
      comments,
      program: parsed.program,
      sourceMode: parsed.sourceType,
    },
    sequence,
    (current, mode) =>
      analyzeAstSync(
        filename,
        sourceText,
        forNativeProgram(current),
        comments,
        mode,
      ),
  )
  const generated = generate(
    { filename, sourceText, program, comments, sourceType: sourceMode },
    codegen,
  )
  return {
    ...generated,
    program,
    comments,
    sourceType: sourceMode,
    errors: diagnostics,
  }
}

export type { TransformOptions, TransformResult }
export { transform }

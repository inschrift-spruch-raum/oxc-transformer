import type { Program } from '@oxc-project/types'

import { isRecord } from './ast.ts'
import type { Comment } from './parse.ts'
import type { AnalyzeResult, Diagnostic, DiagnosticLabel } from './types.ts'

type ReadonlySnapshot<Value> = Value extends object
  ? { readonly [Key in keyof Value]: ReadonlySnapshot<Value[Key]> }
  : Value

/** A fresh semantic snapshot of the Program passed to this invocation. */
type SemanticSnapshot = ReadonlySnapshot<AnalyzeResult>

/** Original source retained alongside the evolving plugin Program. */
interface PluginSource {
  readonly filename: string
  readonly sourceText: string
  readonly comments: readonly Comment[]
}

/** A bridge input carries the full Oxc language and module mode separately. */
interface PluginStage extends PluginSource {
  readonly program: Program
  readonly sourceMode: string
}

/** One invocation, for either JavaScript or a WASM adapter. */
interface PluginInput extends PluginSource {
  /** Mutable ESTree Program; replace it by returning another Program. */
  readonly program: Program
  /** Snapshot for this invocation, invalidated when Program is edited. */
  readonly semantic: SemanticSnapshot
}

/** Keep the input Program when no replacement is returned. */
interface PluginOutput {
  readonly program?: Program
  readonly diagnostics?: readonly Diagnostic[]
}

/** Direct JavaScript or caller-resolved standalone WASM plugin. */
interface CallbackPlugin {
  readonly name: string
  readonly kind: 'js' | 'wasm'
  readonly run: (input: PluginInput) => PluginOutput | Promise<PluginOutput>
}

const nativeTransaction = Symbol('Oxc official plugin transaction')

interface NativePluginResult {
  readonly program: Program
  readonly sourceMode: string
  readonly diagnostics: readonly Diagnostic[]
}

/** A bundled pass analyzes and transforms one arena-backed Program. */
interface OfficialTransformPlugin {
  readonly name: string
  readonly kind: 'wasm'
  readonly [nativeTransaction]: (input: PluginStage) => NativePluginResult
}

type TransformPlugin = CallbackPlugin | OfficialTransformPlugin

/** Supply native analysis of exactly the Program this plugin will receive. */
type PrepareSemantic = (
  program: Program,
  sourceMode: string,
) => SemanticSnapshot | Promise<SemanticSnapshot>

interface PluginSequenceResult {
  readonly program: Program
  readonly sourceMode: string
  readonly diagnostics: Diagnostic[]
}

function isProgram(value: unknown): value is Program {
  return (
    isRecord(value) && value.type === 'Program' && Array.isArray(value.body)
  )
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string'
}

function isDiagnosticLabel(value: unknown): boolean {
  return (
    isRecord(value)
    && typeof value.start === 'number'
    && Number.isSafeInteger(value.start)
    && typeof value.end === 'number'
    && Number.isSafeInteger(value.end)
    && value.start <= value.end
    && isOptionalString(value.message)
  )
}

function isDiagnostic(value: unknown): value is Diagnostic {
  return (
    isRecord(value)
    && (value.severity === 'Error'
      || value.severity === 'Warning'
      || value.severity === 'Advice')
    && typeof value.message === 'string'
    && Array.isArray(value.labels)
    && value.labels.every(isDiagnosticLabel)
    && isOptionalString(value.helpMessage)
    && isOptionalString(value.codeframe)
  )
}

function appendDiagnostics(diagnostics: Diagnostic[], output: unknown): void {
  if (!Array.isArray(output)) {
    throw new TypeError('Plugin diagnostics must be an array')
  }
  const incoming: readonly unknown[] = output
  for (const diagnostic of incoming) {
    if (!isDiagnostic(diagnostic)) {
      throw new TypeError('Plugin returned an invalid diagnostic')
    }
    diagnostics.push(diagnostic)
  }
}

/** Validate and normalize the result of a JavaScript or WASM plugin. */
function decodePluginOutput(value: unknown): PluginOutput {
  if (!isRecord(value) || Array.isArray(value)) {
    throw new TypeError('Plugin must return a result object')
  }
  const { program, diagnostics: incoming } = value
  const diagnostics: Diagnostic[] = []
  if (incoming !== undefined) {
    appendDiagnostics(diagnostics, incoming)
  }
  if (program === undefined) {
    return { diagnostics }
  }
  if (!isProgram(program)) {
    throw new TypeError('Plugin returned an invalid Program')
  }
  return { program, diagnostics }
}

function collectSemanticDiagnostics(
  diagnostics: Diagnostic[],
  semantic: SemanticSnapshot,
): void {
  for (const diagnostic of semantic.diagnostics) {
    const labels: DiagnosticLabel[] = []
    for (const label of diagnostic.labels) {
      labels.push({ ...label })
    }
    diagnostics.push({ ...diagnostic, labels })
  }
}

/** Internal execution core, independent of parser, resolver, and codegen. */
async function dispatchPlugins(
  source: PluginStage,
  plugins: readonly TransformPlugin[],
  prepareSemantic: PrepareSemantic,
): Promise<PluginSequenceResult> {
  const entries = [...plugins].entries()
  const diagnostics: Diagnostic[] = []

  async function invoke(
    stage: PluginStage,
    plugin: TransformPlugin,
    index: number,
  ): Promise<PluginStage> {
    try {
      if (nativeTransaction in plugin) {
        const result = plugin[nativeTransaction](stage)
        for (const diagnostic of result.diagnostics) {
          diagnostics.push(diagnostic)
        }
        return {
          ...stage,
          program: result.program,
          sourceMode: result.sourceMode,
        }
      }

      const { filename, sourceText, comments, program, sourceMode } = stage
      const semantic = await prepareSemantic(program, sourceMode)
      collectSemanticDiagnostics(diagnostics, semantic)
      const output = decodePluginOutput(
        await plugin.run({ filename, sourceText, comments, program, semantic }),
      )
      for (const diagnostic of output.diagnostics ?? []) {
        diagnostics.push(diagnostic)
      }
      return { ...stage, program: output.program ?? program }
    } catch (error) {
      throw new Error(`Plugin ${plugin.name} at index ${index} failed`, {
        cause: error,
      })
    }
  }

  async function advance(stage: PluginStage): Promise<PluginStage> {
    const entry = entries.next()
    if (entry.done === true) {
      return stage
    }
    const [index, plugin] = entry.value
    const next = await invoke(stage, plugin, index)
    return advance(next)
  }

  const { program, sourceMode } = await advance(source)
  return { program, sourceMode, diagnostics }
}

export type {
  CallbackPlugin,
  NativePluginResult,
  OfficialTransformPlugin,
  PluginInput,
  PluginOutput,
  SemanticSnapshot,
  TransformPlugin,
}
export { decodePluginOutput, dispatchPlugins, nativeTransaction }

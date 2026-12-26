import type { Program } from '@oxc-project/types'

import { isRecord } from '#src/ast/nodes'
import type { AnalyzeResult, Comment, Diagnostic } from '#wasm/transformer.wasi'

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

/** Input to one invocation of any plugin. */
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

/** One entry in the ordered pipeline, regardless of how it was created. */
interface TransformPlugin {
  readonly name: string
  readonly kind: 'js' | 'wasm'
  readonly run: (input: PluginInput) => PluginOutput | Promise<PluginOutput>
}

interface ScopedResult {
  readonly program: Program
  readonly sourceMode: string
  readonly diagnostics: readonly Diagnostic[]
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

export type {
  PluginInput,
  PluginOutput,
  PluginStage,
  ScopedResult,
  SemanticSnapshot,
  TransformPlugin,
}
export { decodePluginOutput }

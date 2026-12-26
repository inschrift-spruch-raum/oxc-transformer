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

interface Invocation {
  readonly sourceMode: string
}

interface ScopedProgram {
  readonly sourceMode: string
  readonly invocation: Invocation | undefined
}

// Fused Rust calls already analyze their Program and report its diagnostics.
// Keep preparation hints and language modes out of the public plugin objects.
const scopedRuns = new WeakSet<TransformPlugin['run']>()
const invocations = new WeakMap<PluginInput, Invocation>()
const scopedPrograms = new WeakMap<Program, ScopedProgram>()

/** Adapt a WASI call that owns one Program, semantic analysis and transform. */
function createScopedWasmPlugin(
  name: string,
  transform: (stage: PluginStage) => ScopedResult,
): TransformPlugin {
  function run(input: PluginInput): PluginOutput {
    const { filename, sourceText, comments, program } = input
    const invocation = invocations.get(input)
    const sourceMode = invocation?.sourceMode ?? input.semantic.sourceType
    const { sourceMode: nextMode, ...output } = transform({
      filename,
      sourceText,
      comments,
      program,
      sourceMode,
    })
    // A wrapper can spread the output without losing the Program’s mode.
    scopedPrograms.set(output.program, { sourceMode: nextMode, invocation })
    return output
  }
  scopedRuns.add(run)
  return { name, kind: 'wasm', run }
}

/** Supply native analysis of exactly the Program this plugin will receive. */
type PrepareSemantic = (
  program: Program,
  sourceMode: string,
) => SemanticSnapshot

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
      const { filename, sourceText, comments, program, sourceMode } = stage
      const { run } = plugin
      const semanticDiagnostics: Diagnostic[] = []
      let semantic: SemanticSnapshot | undefined = undefined
      const snapshot = (): SemanticSnapshot => {
        if (semantic === undefined) {
          semantic = prepareSemantic(program, sourceMode)
          collectSemanticDiagnostics(semanticDiagnostics, semantic)
        }
        return semantic
      }
      // Capture the input snapshot before user code can edit the Program.
      if (!scopedRuns.has(run)) {
        snapshot()
      }
      const input: PluginInput = {
        filename,
        sourceText,
        comments,
        program,
        get semantic() {
          return snapshot()
        },
      }
      const invocation: Invocation = { sourceMode }
      invocations.set(input, invocation)
      const output = decodePluginOutput(await run.call(plugin, input))
      const scoped = output.program && scopedPrograms.get(output.program)
      if (scoped?.invocation !== invocation) {
        for (const diagnostic of semanticDiagnostics) {
          diagnostics.push(diagnostic)
        }
      }
      for (const diagnostic of output.diagnostics ?? []) {
        diagnostics.push(diagnostic)
      }
      return {
        ...stage,
        program: output.program ?? program,
        sourceMode: scoped?.sourceMode ?? sourceMode,
      }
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

export type { PluginInput, PluginOutput, SemanticSnapshot, TransformPlugin }
export { createScopedWasmPlugin, decodePluginOutput, dispatchPlugins }

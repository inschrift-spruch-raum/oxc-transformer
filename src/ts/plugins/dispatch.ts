import type { Program } from '@oxc-project/types'

import type { Diagnostic, DiagnosticLabel } from '#wasm/transformer.wasi'

import { decodePluginOutput } from './contract.ts'
import type {
  PluginInput,
  PluginOutput,
  PluginStage,
  ScopedResult,
  SemanticSnapshot,
  TransformPlugin,
} from './contract.ts'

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
type PrepareSemantic = (stage: PluginStage) => SemanticSnapshot

interface PluginSequenceResult {
  readonly program: Program
  readonly sourceMode: string
  readonly diagnostics: Diagnostic[]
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
          semantic = prepareSemantic(stage)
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

export { createScopedWasmPlugin, dispatchPlugins }

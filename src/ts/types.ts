import type { AnalyzeOptions, AnalyzeResult } from '#wasm/transformer.wasi'

/** Binding flavor used by every supported runtime. */
type BindingTarget = 'wasm32-wasi'

/** Public semantic functions using the generated WASI DTO declarations. */
interface SemanticBinding {
  /** Analyze on a WASI worker and return the result asynchronously. */
  analyze: (
    filename: string,
    sourceText: string,
    options?: AnalyzeOptions,
  ) => Promise<AnalyzeResult>
  /** Analyze on the calling thread. */
  analyzeSync: (
    filename: string,
    sourceText: string,
    options?: AnalyzeOptions,
  ) => AnalyzeResult
  /** Report the loaded binding flavor. */
  bindingTarget: () => string
  /** Legacy binding-flavor alias. */
  nativePlatform: () => string
}

// Rust defines the DTOs and their documentation; NAPI generates these declarations.
export type {
  AnalyzeOptions,
  AnalyzeResult,
  Diagnostic,
  DiagnosticLabel,
  Range,
  Reference,
  Scope,
  Symbol as SymbolRecord,
} from '#wasm/transformer.wasi'
export type { BindingTarget, SemanticBinding }

/** Binding flavor used by every supported runtime. */
type BindingTarget = 'wasm32-wasi'

// Rust defines the DTOs and their documentation; NAPI generates these declarations.
export type {
  AnalyzeResult,
  Diagnostic,
  DiagnosticLabel,
  Range,
  Reference,
  Scope,
  Symbol as SymbolRecord,
} from '#wasm/transformer.wasi'
export type { BindingTarget }

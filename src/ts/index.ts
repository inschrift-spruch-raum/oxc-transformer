export type {
  CodegenOptions,
  Comment,
  Diagnostic,
  DiagnosticLabel,
  Range,
  Reference,
  Scope,
  Symbol as SymbolRecord,
} from '#wasm/transformer.wasi'
export type * from '@oxc-project/types'
export type { NodeOf } from './ast/nodes.ts'
export type {
  NodePath,
  Visitor,
  VisitorCallback,
  VisitorHooks,
} from './ast/traverse.ts'
export type {
  PluginInput,
  PluginOutput,
  SemanticSnapshot,
  TransformPlugin,
} from './plugins/contract.ts'
export type {
  PluginSourceResolver,
  WasmPluginArtifact,
  WasmPluginDescriptor,
} from './plugins/wasm/adapter.ts'
export type { TransformOptions, TransformResult } from './transform.ts'
export type { BindingTarget, SourceMap } from './wasi.ts'
export { createNode, isNode, visitorKeys } from './ast/nodes.ts'
export { traverse } from './ast/traverse.ts'
export * from './plugins/builtins.ts'
export { createWasmPlugin } from './plugins/wasm/adapter.ts'
export { transform } from './transform.ts'
export { bindingTarget } from './wasi.ts'

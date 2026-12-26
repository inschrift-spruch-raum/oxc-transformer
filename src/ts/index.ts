import { bindingTarget as bindingTargetWasi } from '#wasm/transformer.wasi'

import type { BindingTarget } from './types.ts'

/** Report which WASI artifact was loaded. */
function bindingTarget(): BindingTarget {
  const target = bindingTargetWasi()
  if (target !== 'wasm32-wasi') {
    throw new Error(`Unsupported oxc-transformer binding target: ${target}`)
  }
  return target
}

export type {
  BindingTarget,
  Diagnostic,
  DiagnosticLabel,
  Range,
  Reference,
  Scope,
  SymbolRecord,
} from './types.ts'
export type * from '@oxc-project/types'
export type { NodeOf } from './ast.ts'
export type { CodegenOptions, SourceMap } from './generate.ts'
export type { Comment } from './parse.ts'
export type {
  CallbackPlugin,
  PluginInput,
  PluginOutput,
  SemanticSnapshot,
  TransformPlugin,
} from './plugin-dispatch.ts'
export type { TransformOptions, TransformResult } from './transform.ts'
export type {
  NodePath,
  Visitor,
  VisitorCallback,
  VisitorHooks,
} from './traverse.ts'
export type {
  PluginSourceResolver,
  WasmPluginArtifact,
  WasmPluginDescriptor,
} from './wasm-plugin.ts'
export { bindingTarget }
export { createNode, isNode, visitorKeys } from './ast.ts'
export * from './official-plugins.ts'
export { transform } from './transform.ts'
export { traverse } from './traverse.ts'
export { createWasmPlugin } from './wasm-plugin.ts'

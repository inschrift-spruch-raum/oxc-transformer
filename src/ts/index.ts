import {
  analyzeSync as analyzeSyncWasi,
  analyze as analyzeWasi,
  bindingTarget as bindingTargetWasi,
  nativePlatform as nativePlatformWasi,
} from '#wasm/transformer.wasi'

import type { BindingTarget, SemanticBinding } from './types.ts'

/** Analyze JavaScript or TypeScript source with Oxc's semantic builder. */
const analyze: SemanticBinding['analyze'] = analyzeWasi

/** Analyze source synchronously on the current thread. */
const analyzeSync: SemanticBinding['analyzeSync'] = analyzeSyncWasi

/** Report which WASI artifact was loaded. */
function bindingTarget(): BindingTarget {
  const target = bindingTargetWasi()
  if (target !== 'wasm32-wasi') {
    throw new Error(`Unsupported oxc-transformer binding target: ${target}`)
  }
  return target
}

/** Legacy binding-flavor alias; every runtime reports `wasm32-wasi`. */
const nativePlatform: SemanticBinding['nativePlatform'] = nativePlatformWasi

export type {
  AnalyzeOptions,
  AnalyzeResult,
  BindingTarget,
  Diagnostic,
  DiagnosticLabel,
  Range,
  Reference,
  Scope,
  SemanticBinding,
  SymbolRecord,
} from './types.ts'
export type * from '@oxc-project/types'
export type { NodeOf } from './ast.ts'
export type {
  CodegenOptions,
  GenerateInput,
  GenerateResult,
  NativeCodegenOptions,
  SourceMap,
} from './generate.ts'
export type { Comment, ParseOptions, ParseResult } from './parse.ts'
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
export { analyze, analyzeSync, bindingTarget, nativePlatform }
export { createNode, isNode, visitorKeys } from './ast.ts'
export { generate } from './generate.ts'
export * from './official-plugins.ts'
export { parse, parseSync } from './parse.ts'
export { transform } from './transform.ts'
export { traverse } from './traverse.ts'
export { createWasmPlugin } from './wasm-plugin.ts'

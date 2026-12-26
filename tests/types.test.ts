import type { Span } from '@oxc-project/types'
import { describe, expectTypeOf, it } from 'vitest'

import type {
  CodegenOptions,
  Diagnostic,
  DiagnosticLabel,
  PluginInput,
  Range,
  Reference,
  Scope,
  SemanticSnapshot,
  SourceMap,
  SymbolRecord,
  TransformOptions,
  TransformPlugin,
  TransformResult,
  createWasmPlugin,
  oxc_transform_typescript,
} from '#src/index'
import type {
  AnalyzeResult as WasiAnalyzeResult,
  CodegenOptions as WasiCodegenOptions,
  Diagnostic as WasiDiagnostic,
  DiagnosticLabel as WasiDiagnosticLabel,
  ParseResult as WasiParseResult,
  Range as WasiRange,
  Reference as WasiReference,
  Scope as WasiScope,
  Symbol as WasiSymbol,
} from '#wasm/transformer.wasi'

function testGeneratedDtoTypes(): void {
  expectTypeOf<CodegenOptions>().toEqualTypeOf<WasiCodegenOptions>()
  expectTypeOf<Diagnostic>().toEqualTypeOf<WasiDiagnostic>()
  expectTypeOf<DiagnosticLabel>().toEqualTypeOf<WasiDiagnosticLabel>()
  expectTypeOf<Range>().toEqualTypeOf<WasiRange>()
  expectTypeOf<Scope>().toEqualTypeOf<WasiScope>()
  expectTypeOf<SymbolRecord>().toEqualTypeOf<WasiSymbol>()
  expectTypeOf<Reference>().toEqualTypeOf<WasiReference>()
}

function testNativeResultTypes(): void {
  expectTypeOf<TransformResult['errors']>().toEqualTypeOf<
    WasiParseResult['errors']
  >()
  expectTypeOf<TransformResult['map']>().toEqualTypeOf<SourceMap | undefined>()
  expectTypeOf<TransformOptions['codegen']>().toEqualTypeOf<
    CodegenOptions | undefined
  >()
  expectTypeOf<PluginInput['semantic']>().toEqualTypeOf<SemanticSnapshot>()
  expectTypeOf<
    ReturnType<typeof createWasmPlugin>
  >().toEqualTypeOf<TransformPlugin>()
  expectTypeOf<
    ReturnType<typeof oxc_transform_typescript>
  >().toEqualTypeOf<TransformPlugin>()
  expectTypeOf<SemanticSnapshot['sourceType']>().toEqualTypeOf<
    WasiAnalyzeResult['sourceType']
  >()
  expectTypeOf<Range>().toEqualTypeOf<Pick<Span, 'start' | 'end'>>()
  expectTypeOf<Diagnostic['severity']>().toEqualTypeOf<
    'Error' | 'Warning' | 'Advice'
  >()
  expectTypeOf<DiagnosticLabel['message']>().toEqualTypeOf<string | undefined>()
  expectTypeOf<Diagnostic['helpMessage']>().toEqualTypeOf<string | undefined>()
  expectTypeOf<Reference['symbolId']>().toEqualTypeOf<number | undefined>()
}

describe('public types derived from the WASI binding', () => {
  it(
    'retains generated fields and the public symbol alias',
    testGeneratedDtoTypes,
  )

  it(
    'preserves native results, official spans and optional state',
    testNativeResultTypes,
  )
})

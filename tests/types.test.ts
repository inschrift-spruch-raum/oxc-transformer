import type { Span } from '@oxc-project/types'
import { describe, expectTypeOf, it } from 'vitest'

import type {
  AnalyzeOptions,
  AnalyzeResult,
  Diagnostic,
  DiagnosticLabel,
  ParseResult,
  Range,
  Reference,
  Scope,
  SymbolRecord,
} from '#src/index'
import type {
  AnalyzeOptions as WasiAnalyzeOptions,
  AnalyzeResult as WasiAnalyzeResult,
  Diagnostic as WasiDiagnostic,
  DiagnosticLabel as WasiDiagnosticLabel,
  ParseResult as WasiParseResult,
  Range as WasiRange,
  Reference as WasiReference,
  Scope as WasiScope,
  Symbol as WasiSymbol,
} from '#wasm/transformer.wasi'

function testGeneratedDtoTypes(): void {
  expectTypeOf<AnalyzeOptions>().toEqualTypeOf<WasiAnalyzeOptions>()
  expectTypeOf<AnalyzeResult>().toEqualTypeOf<WasiAnalyzeResult>()
  expectTypeOf<Diagnostic>().toEqualTypeOf<WasiDiagnostic>()
  expectTypeOf<DiagnosticLabel>().toEqualTypeOf<WasiDiagnosticLabel>()
  expectTypeOf<Range>().toEqualTypeOf<WasiRange>()
  expectTypeOf<Scope>().toEqualTypeOf<WasiScope>()
  expectTypeOf<SymbolRecord>().toEqualTypeOf<WasiSymbol>()
  expectTypeOf<Reference>().toEqualTypeOf<WasiReference>()
}

function testNativeResultTypes(): void {
  expectTypeOf<ParseResult['errors']>().toEqualTypeOf<
    WasiParseResult['errors']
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

import {
  visitorKeys as officialKeys,
  parseSync as officialParse,
} from 'oxc-parser'
import { analyzeSync as semanticAnalyze } from 'oxc-semantic'
import { transformSync as officialTransform } from 'oxc-transform'
import { describe, expect, it } from 'vitest'

import {
  analyzeSync,
  lower,
  lowerSync,
  parse,
  parseSync,
  visitorKeys,
} from '#src/index'

const jsSource =
  '/* 😀 */ const café = 10n; const match = /a+/gi; console.log(café, match)'
const tsSource =
  'interface Box<T> { value: T }; export const box: Box<number> = { value: 42 }'

function testOfficialAst(): void {
  expect.hasAssertions()
  for (const { filename, source } of [
    { filename: 'file.js', source: jsSource },
    { filename: 'file.ts', source: tsSource },
  ]) {
    const ours = parseSync(filename, source, { range: true })
    const official = officialParse(filename, source, { range: true })
    expect(ours.program).toStrictEqual(official.program)
    expect(ours.comments).toStrictEqual(official.comments)
    expect(ours.errors).toStrictEqual([])
  }
  expect(visitorKeys).toStrictEqual(officialKeys)
}

async function testAsyncAst(): Promise<void> {
  expect.hasAssertions()
  const options = { lang: 'ts', sourceType: 'module', astType: 'ts' } as const
  const result = await parse('file.ts', tsSource, options)
  expect(result).toStrictEqual(parseSync('file.ts', tsSource, options))
}

function testDialectOptions(): void {
  expect.hasAssertions()
  const options = { astType: 'js', preserveParens: false, range: true } as const
  const source = 'const café: number = (42)'
  expect(parseSync('file.ts', source, options).program).toStrictEqual(
    officialParse('file.ts', source, options).program,
  )
}

function testSemanticCompatibility(): void {
  expect.hasAssertions()
  const source =
    'const café = "😀"; function fn(café) { return café }; console.log(café, missing)'
  const options = { sourceType: 'module' } as const
  expect(analyzeSync('file.js', source, options)).toStrictEqual(
    semanticAnalyze('file.js', source, options),
  )
}

function testSemanticParseErrors(): void {
  expect.hasAssertions()
  const source = 'let value; let value'
  const options = { showSemanticErrors: true }
  const result = parseSync('file.js', source, options)
  expect(result.errors.map((error) => error.message)).toStrictEqual(
    officialParse('file.js', source, options).errors.map(
      (error) => error.message,
    ),
  )
  expect(result.errors).not.toStrictEqual([])
}

function testOfficialLowering(): void {
  expect.hasAssertions()
  const source = 'export const value: number = input?.answer ?? 42'
  const options = { target: 'es2019', sourceType: 'module' } as const
  const result = lowerSync('file.ts', source, options)
  const official = officialTransform('file.ts', source, options)
  expect(result.code).toBe(official.code)
  expect(result.errors).toStrictEqual([])
}

async function testAsyncLowering(): Promise<void> {
  expect.hasAssertions()
  const source = 'const value: number = 42'
  const result = await lower('file.ts', source, { target: ['es2020'] })
  expect(result).toStrictEqual(
    lowerSync('file.ts', source, { target: 'es2020' }),
  )
}

function testInvalidTargets(): void {
  expect.hasAssertions()
  expect(() =>
    lowerSync('file.js', 'value()', { target: 'not-a-target' }),
  ).toThrow('target')
}

function testNativeSourcemap(): void {
  expect.hasAssertions()
  const source = 'const café: string = "😀"'
  const result = lowerSync('file.ts', source, { sourcemap: true })
  expect(result.errors).toStrictEqual([])
  expect(result.map).toContain('file.ts')
  expect(result.map).toContain('sourcesContent')
}

function testDeclarationLowering(): void {
  expect.hasAssertions()
  expect(lowerSync('file.d.ts', 'declare const value: number').code).toBe('')
}

function testJsxLowering(): void {
  expect.hasAssertions()
  const source = 'const view = <div>{value}</div>'
  expect(lowerSync('view.tsx', source, { jsx: 'automatic' }).code).toContain(
    'react/jsx-runtime',
  )
  expect(lowerSync('view.tsx', source, { jsx: 'classic' }).code).toContain(
    'React.createElement',
  )
  expect(lowerSync('view.tsx', source, { jsx: 'preserve' }).code).toContain(
    '<div>',
  )
}

function testWindowsAndGrammarOptions(): void {
  expect.hasAssertions()
  const filename = String.raw`C:\project\file.cts`
  const source = 'const value: number = 42; module.exports = value'
  expect(parseSync(filename, source).program).toStrictEqual(
    officialParse(filename, source).program,
  )
  expect(
    parseSync('file.js', 'return value', { sourceType: 'commonjs' }).errors,
  ).toStrictEqual([])
}

describe('official Oxc and oxc-semantic interoperability', () => {
  it(
    'matches official JS and TS ASTs, comments, literals and visitor keys',
    testOfficialAst,
  )

  it('matches async and sync parse results', testAsyncAst)

  it('matches AST dialect, parentheses and range options', testDialectOptions)

  it(
    'matches the oxc-semantic source-based contract',
    testSemanticCompatibility,
  )

  it('matches optional semantic parse diagnostics', testSemanticParseErrors)

  it('matches the official native lowering pipeline', testOfficialLowering)

  it('matches async and sync native lowering', testAsyncLowering)

  it('rejects invalid targets', testInvalidTargets)

  it('returns native source maps against its input source', testNativeSourcemap)

  it('strips declaration files', testDeclarationLowering)

  it('lowers or preserves JSX', testJsxLowering)

  it(
    'supports Windows filenames and CommonJS grammar',
    testWindowsAndGrammarOptions,
  )
})

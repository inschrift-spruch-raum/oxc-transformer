import {
  visitorKeys as officialKeys,
  parseSync as officialParse,
} from 'oxc-parser'
import { analyzeSync as semanticAnalyze } from 'oxc-semantic'
import { describe, expect, it } from 'vitest'

import {
  oxc_transform_jsx,
  oxc_transform_typescript,
  transform,
  visitorKeys,
} from '#src/index'
import { parse, parseSync } from '#src/parse'
import { analyzeSync } from '#wasm/transformer.wasi'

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

async function testOfficialTypeScriptPass(): Promise<void> {
  expect.hasAssertions()
  const result = await transform('file.ts', 'export const value: number = 42', {
    plugins: [oxc_transform_typescript()],
  })
  expect(result.errors).toStrictEqual([])
  expect(result.code).toContain('const value = 42')
  expect(result.code).not.toContain(': number')
}

async function testNativeSourcemap(): Promise<void> {
  expect.hasAssertions()
  const source = 'const café: string = "😀"'
  const result = await transform('file.ts', source, {
    plugins: [oxc_transform_typescript()],
    codegen: { sourcemap: true },
  })
  expect(result.errors).toStrictEqual([])
  expect(result.map?.sources).toStrictEqual(['file.ts'])
  expect(result.map?.sourcesContent).toStrictEqual([source])
}

async function testDeclarationTransform(): Promise<void> {
  expect.hasAssertions()
  const result = await transform('file.d.ts', 'declare const value: number', {
    plugins: [oxc_transform_typescript()],
  })
  expect(result.code).toBe('')
}

async function testJsxPassOptions(): Promise<void> {
  expect.hasAssertions()
  const source = 'const view = <div>{value}</div>'
  const automatic = await transform('view.tsx', source, {
    plugins: [oxc_transform_typescript(), oxc_transform_jsx()],
  })
  const classic = await transform('view.tsx', source, {
    plugins: [
      oxc_transform_typescript(),
      oxc_transform_jsx({ jsx: 'classic' }),
    ],
  })
  const preserve = await transform('view.tsx', source, {
    plugins: [
      oxc_transform_typescript(),
      oxc_transform_jsx({ jsx: 'preserve' }),
    ],
  })
  expect(automatic.code).toContain('react/jsx-runtime')
  expect(classic.code).toContain('React.createElement')
  expect(preserve.code).toContain('<div>')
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

  it('runs an explicit official TypeScript plugin', testOfficialTypeScriptPass)

  it('returns native source maps against its input source', testNativeSourcemap)

  it(
    'strips declaration files with the TypeScript plugin',
    testDeclarationTransform,
  )

  it('applies configured JSX plugin options', testJsxPassOptions)

  it(
    'supports Windows filenames and CommonJS grammar',
    testWindowsAndGrammarOptions,
  )
})

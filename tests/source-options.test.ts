import { describe, expect, it } from 'vitest'

import { parseSync } from '#src/parse'
import type { ParseOptions } from '#src/parse'
import { analyzeSync } from '#wasm/transformer.wasi'

interface SourceCase {
  name: string
  filename: string
  source: string
  options: Pick<ParseOptions, 'lang' | 'sourceType'>
  sourceType: string
}

const sourceCases: SourceCase[] = [
  {
    name: 'Windows CommonJS TypeScript filename',
    filename: String.raw`C:\project\entry.cts`,
    source: 'const value: number = 42; value',
    options: {},
    sourceType: 'ts/commonjs',
  },
  {
    name: 'ES module TypeScript filename',
    filename: 'entry.mts',
    source: 'export const value: number = 42',
    options: {},
    sourceType: 'ts/module',
  },
  {
    name: 'JavaScript override preserving the module kind',
    filename: 'entry.mts',
    source: 'export const value = 42',
    options: { lang: 'js' },
    sourceType: 'js/module',
  },
  {
    name: 'TSX override on a CommonJS filename',
    filename: 'entry.cts',
    source: 'const view = <div />',
    options: { lang: 'tsx' },
    sourceType: 'tsx/commonjs',
  },
  {
    name: 'explicit script grammar',
    filename: 'entry.mts',
    source: 'const value: number = 42; value',
    options: { sourceType: 'script' },
    sourceType: 'ts/script',
  },
  {
    name: 'explicit CommonJS grammar permitting top-level return',
    filename: 'entry.mjs',
    source: 'return 42',
    options: { sourceType: 'commonjs' },
    sourceType: 'js/commonjs',
  },
  {
    name: 'declaration-file language override',
    filename: 'entry.js',
    source: 'declare const value: number',
    options: { lang: 'dts' },
    sourceType: 'dts',
  },
  {
    name: 'unambiguous module grammar',
    filename: 'entry.js',
    source: 'export const value = 42',
    options: { sourceType: 'unambiguous' },
    sourceType: 'js/module',
  },
]

function testSharedSourceOptions({
  filename,
  source,
  options,
  sourceType,
}: SourceCase): void {
  expect.hasAssertions()
  const parsed = parseSync(filename, source, options)
  const analyzed = analyzeSync(filename, source, options)
  expect([parsed.errors, analyzed.diagnostics]).toStrictEqual([[], []])
  expect(parsed.sourceType).toBe(sourceType)
  expect(analyzed.sourceType).toBe(sourceType)
}

describe('grammar inference shared by parsing and analysis', () => {
  it.each(sourceCases)('preserves $name', testSharedSourceOptions)
})

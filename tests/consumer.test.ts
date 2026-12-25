import {
  analyzeSync,
  createNode,
  oxc_transform_typescript,
  parseSync,
  transform,
  traverse,
} from 'oxc-transformer'
import type {
  AnalyzeResult,
  Diagnostic,
  IdentifierReference,
  PluginOutput,
  Program,
  SymbolRecord,
  TransformPlugin,
  Visitor,
} from 'oxc-transformer'
import { describe, expect, it } from 'vitest'

async function testPublishedEntry(): Promise<void> {
  expect.hasAssertions()
  const identifier: IdentifierReference = createNode('Identifier', {
    name: 'consumer',
  })
  const program: Program = parseSync(
    'consumer.ts',
    'const answer: number = 42',
  ).program
  const visitor: Visitor = {
    Identifier(path) {
      path.node.name = identifier.name
    },
  }
  const plugin: TransformPlugin = {
    name: 'rename',
    kind: 'js',
    run({ program: current }): PluginOutput {
      traverse(current, visitor)
      return {}
    },
  }
  expect(traverse(program, visitor)).toBe(program)
  const result = await transform('consumer.ts', 'const answer: number = 42', {
    plugins: [plugin, oxc_transform_typescript()],
  })
  expect(result.errors).toStrictEqual([])
  expect(result.code).toContain('const consumer = 42')
}

function testPublishedSemanticTypes(): void {
  expect.hasAssertions()
  const result: AnalyzeResult = analyzeSync(
    'consumer.js',
    'const answer = 42; answer',
  )
  const symbol: SymbolRecord | undefined = result.symbols.find(
    (value) => value.name === 'answer',
  )
  const diagnostic: Diagnostic = {
    severity: 'Error',
    message: 'consumer',
    labels: [],
  }
  expect(symbol?.name).toBe('answer')
  expect(result.diagnostics).toStrictEqual([])
  expect(diagnostic.severity).toBe('Error')
}

describe('published ESM and declaration entry', () => {
  it(
    'supports package self-reference and public typed node construction',
    testPublishedEntry,
  )

  it(
    'resolves generated semantic types and the public symbol alias',
    testPublishedSemanticTypes,
  )
})

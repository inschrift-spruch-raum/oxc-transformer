import {
  createNode,
  oxc_transform_typescript,
  transform,
  traverse,
} from 'oxc-transformer'
import type {
  IdentifierReference,
  PluginOutput,
  TransformPlugin,
  Visitor,
} from 'oxc-transformer'
import { describe, expect, it } from 'vitest'

async function testPublishedEntry(): Promise<void> {
  expect.hasAssertions()
  const identifier: IdentifierReference = createNode('Identifier', {
    name: 'consumer',
  })
  const visitor: Visitor = {
    Identifier(path) {
      path.node.name = identifier.name
    },
  }
  const plugin: TransformPlugin = {
    name: 'rename',
    kind: 'js',
    run({ program, semantic }): PluginOutput {
      expect(semantic.symbols.map((symbol) => symbol.name)).toContain('answer')
      expect(semantic.diagnostics).toStrictEqual([])
      return { program: traverse(program, visitor) }
    },
  }
  const result = await transform('consumer.ts', 'const answer: number = 42', {
    plugins: [plugin, oxc_transform_typescript()],
  })
  expect(result.errors).toStrictEqual([])
  expect(result.code).toContain('const consumer = 42')
}

async function testRemovedExports(): Promise<void> {
  expect.hasAssertions()
  const entry = await import('oxc-transformer')
  for (const name of [
    'parse',
    'parseSync',
    'analyze',
    'analyzeSync',
    'generate',
    'nativePlatform',
  ]) {
    expect(entry).not.toHaveProperty(name)
  }
}

describe('published ESM and declaration entry', () => {
  it(
    'supports AST edits and semantic inspection through transform',
    testPublishedEntry,
  )

  it(
    'does not expose removed stages or the old platform alias',
    testRemovedExports,
  )
})

import { createNode, parseSync, transform, traverse } from 'oxc-transformer'
import type {
  IdentifierReference,
  Program,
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
  const plugin: TransformPlugin = { visitor }
  expect(traverse(program, visitor)).toBe(program)
  const result = await transform('consumer.ts', 'const answer: number = 42', {
    plugins: [plugin],
    lower: { target: 'es2020' },
  })
  expect(result.errors).toStrictEqual([])
  expect(result.code).toContain('const consumer = 42')
}

describe('published ESM and declaration entry', () => {
  it(
    'supports package self-reference and public typed node construction',
    testPublishedEntry,
  )
})

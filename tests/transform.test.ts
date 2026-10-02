import { describe, expect, it } from 'vitest'

import {
  createNode,
  generate,
  parseSync,
  transform,
  traverse,
} from '#src/index'

const SOURCE = 'export const answer: number = 42; console.log(answer)'
const ORIGINAL_LITERAL = 42

async function testCustomVisitor(): Promise<void> {
  expect.hasAssertions()
  const result = await transform('file.ts', SOURCE, {
    visitor: {
      Identifier(path): void {
        if (path.node.name === 'answer') {
          path.node.name = 'result'
        }
      },
      Literal(path) {
        if (path.node.value === ORIGINAL_LITERAL) {
          path.replaceWith(createNode('Literal', { value: 7, raw: '7' }))
        }
      },
    },
    lower: { target: 'es2020' },
  })
  expect(result.code).toContain('const result = 7')
  expect(result.code).toContain('console.log(result)')
  expect(result.code).not.toContain(': number')
  expect(result.errors).toStrictEqual([])
}

async function testDirectAstEdits(): Promise<void> {
  expect.hasAssertions()
  const parsed = parseSync(
    'file.ts',
    'type NumberBox = { value: number }; const café = "😀"',
  )
  const output = await generate(
    traverse(parsed.program, {
      Identifier(path): void {
        if (path.node.name === 'café') {
          path.node.name = 'renamed'
        }
      },
    }),
  )
  expect(output.code).toContain('NumberBox')
  expect(output.code).toContain('renamed')
  expect(parseSync('printed.ts', output.code).errors).toStrictEqual([])
}

async function testOrderedPlugins(): Promise<void> {
  expect.hasAssertions()
  const order: string[] = []
  const result = await transform('file.js', 'const value = 1', {
    semantic: true,
    plugins: [
      {
        async run(program, context): Promise<void> {
          const analysis = await Promise.resolve(context.semantic)
          order.push('first')
          expect(analysis?.symbols.map((symbol) => symbol.name)).toContain(
            'value',
          )
          traverse(program, {
            Identifier(path): void {
              path.node.name = 'changed'
            },
          })
        },
      },
      {
        run(program): void {
          order.push('second')
          traverse(program, {
            Identifier(path): void {
              expect(path.node.name).toBe('changed')
            },
          })
        },
        visitor: {
          Identifier(path): void {
            path.node.name = 'finalValue'
          },
        },
      },
    ],
  })
  expect(order).toStrictEqual(['first', 'second'])
  expect(result.code).toContain('finalValue')
}

async function testParserFailure(): Promise<void> {
  expect.hasAssertions()
  const visits: string[] = []
  const result = await transform('broken.ts', 'const =', {
    visitor: {
      enter(path) {
        visits.push(path.node.type)
      },
    },
  })
  expect(visits).toStrictEqual([])
  expect(result.code).toBe('')
  expect(result.errors).not.toStrictEqual([])
}

async function testPluginErrors(): Promise<void> {
  expect.hasAssertions()
  await expect(
    transform('file.js', 'value()', {
      plugins: [
        {
          run(): void {
            throw new Error('plugin failed')
          },
        },
      ],
    }),
  ).rejects.toThrow('plugin failed')
}

async function testSourceMap(): Promise<void> {
  expect.hasAssertions()
  const source = 'const café = "😀"; console.log(café)'
  const result = await transform('file.js', source, {
    codegen: { sourcemap: true },
  })
  expect(result.map?.sources).toStrictEqual(['file.js'])
  expect(result.map?.sourcesContent).toStrictEqual([source])
  expect(result.map?.mappings).not.toBe('')
}

async function testUncomposedMap(): Promise<void> {
  expect.hasAssertions()
  await expect(
    transform('file.ts', SOURCE, {
      codegen: { sourcemap: true },
      lower: {},
    }),
  ).rejects.toThrow('cannot yet be composed')
}

async function testTsxGeneration(): Promise<void> {
  expect.hasAssertions()
  const source =
    'const identity = <T,>(value: T) => value; const view = <div />'
  const result = await transform('view.tsx', source)
  expect(result.code).toContain('<T,>')
  expect(parseSync('printed.tsx', result.code).errors).toStrictEqual([])
}

async function testLiteralRoundTrip(): Promise<void> {
  expect.hasAssertions()
  const source = String.raw`const big = 0xffn; const re = /a+/gi; const text = "\ud800"`
  const result = await transform('file.js', source)
  expect(result.errors).toStrictEqual([])
  expect(parseSync('file.js', result.code).errors).toStrictEqual([])
  expect(result.code).toContain('255n')
  expect(result.code).toContain('/a+/gi')
}

describe('custom JavaScript transformer', () => {
  it(
    'edits identifiers and replaces nodes before native lowering',
    testCustomVisitor,
  )

  it('prints edited ASTs directly, retaining TypeScript', testDirectAstEdits)

  it(
    'runs async plugin hooks sequentially with original-source semantics',
    testOrderedPlugins,
  )

  it('does not run plugins after a parser failure', testParserFailure)

  it('propagates plugin exceptions', testPluginErrors)

  it('generates original-input source maps', testSourceMap)

  it('rejects unimplemented map composition', testUncomposedMap)

  it('prints TSX without generic-arrow ambiguity', testTsxGeneration)

  it(
    'round-trips BigInt, RegExp and lone-surrogate strings',
    testLiteralRoundTrip,
  )
})

import { describe, expect, it } from 'vitest'

import {
  createNode,
  generate,
  oxc_transform_typescript,
  parseSync,
  transform,
  traverse,
} from '#src/index'
import type { PluginOutput } from '#src/index'

const SOURCE = 'export const answer: number = 42; console.log(answer)'
const ORIGINAL_LITERAL = 42

async function testCustomVisitor(): Promise<void> {
  expect.hasAssertions()
  const result = await transform('file.ts', SOURCE, {
    plugins: [
      {
        name: 'rewrite',
        kind: 'js',
        run({ program }): PluginOutput {
          traverse(program, {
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
          })
          return {}
        },
      },
      oxc_transform_typescript(),
    ],
  })
  expect(result.code).toContain('const result = 7')
  expect(result.code).toContain('console.log(result)')
  expect(result.code).not.toContain(': number')
  expect(result.errors).toStrictEqual([])
  const [declaration] = result.program.body
  expect(declaration?.type).toBe('ExportNamedDeclaration')
}

function testDirectAstEdits(): void {
  expect.hasAssertions()
  const parsed = parseSync(
    'file.ts',
    'type NumberBox = { value: number }; const café = "😀"',
  )
  const output = generate({
    filename: 'file.ts',
    sourceText: 'type NumberBox = { value: number }; const café = "😀"',
    program: traverse(parsed.program, {
      Identifier(path): void {
        if (path.node.name === 'café') {
          path.node.name = 'renamed'
        }
      },
    }),
    comments: parsed.comments,
    sourceType: parsed.sourceType,
  })
  expect(output.code).toContain('NumberBox')
  expect(output.code).toContain('renamed')
  expect(parseSync('printed.ts', output.code).errors).toStrictEqual([])
}

async function testParserFailure(): Promise<void> {
  expect.hasAssertions()
  const visits: string[] = []
  const result = await transform('broken.ts', 'const =', {
    plugins: [
      {
        name: 'should-not-run',
        kind: 'js',
        run({ program }): PluginOutput {
          traverse(program, {
            enter(path) {
              visits.push(path.node.type)
            },
          })
          return {}
        },
      },
    ],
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
          name: 'failure',
          kind: 'js',
          run(): never {
            throw new Error('plugin failed')
          },
        },
      ],
    }),
  ).rejects.toThrow('Plugin failure at index 0 failed')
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

function testModuleAttributes(): void {
  expect.hasAssertions()
  const filename = 'ambient.d.ts'
  const sourceText = 'declare module "x" with { type: "json" };'
  const input = parseSync(filename, sourceText)
  const output = generate({ filename, sourceText, ...input })
  const reparsed = parseSync(filename, output.code)
  const [declaration] = reparsed.program.body
  expect(reparsed.errors).toStrictEqual([])
  if (
    declaration?.type !== 'TSModuleDeclaration'
    || !('attributes' in declaration)
  ) {
    throw new Error('Expected a TypeScript module declaration with attributes')
  }
  expect(declaration.attributes).toBeDefined()
  expect(output.code).toContain('type: "json"')
}

describe('custom JavaScript transformer', () => {
  it(
    'runs a JavaScript edit before the official TypeScript pass',
    testCustomVisitor,
  )

  it('prints edited ASTs directly, retaining TypeScript', testDirectAstEdits)

  it('preserves module attributes during native codegen', testModuleAttributes)

  it('does not run plugins after a parser failure', testParserFailure)

  it('propagates plugin exceptions', testPluginErrors)

  it('generates original-input source maps', testSourceMap)

  it('prints TSX without generic-arrow ambiguity', testTsxGeneration)

  it(
    'round-trips BigInt, RegExp and lone-surrogate strings',
    testLiteralRoundTrip,
  )
})

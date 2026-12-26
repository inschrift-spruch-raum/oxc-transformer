import { describe, expect, it } from 'vitest'

import {
  createWasmPlugin,
  oxc_transform_optional_chaining,
  oxc_transform_typescript,
  transform,
  traverse,
} from '#src/index'
import type { PluginOutput } from '#src/index'

import { createPluginAbiV1 } from './fixtures/plugin-abi-v1.mjs'

const TEST_TIMEOUT = 30_000
const EXPECTED_COMMENTS = 1
const filename = 'plugin.ts'
const sourceText =
  'export const original: number | undefined = input?.answer; // retained'

async function testMixedPublicPipeline(): Promise<void> {
  expect.hasAssertions()
  const order: string[] = []
  const typescript = oxc_transform_typescript()
  const wasm = createWasmPlugin(
    { name: 'identity', kind: 'wasm', source: 'fixture' },
    (source): ReturnType<typeof createPluginAbiV1> => {
      expect(source).toBe('fixture')
      order.push('wasm')
      return createPluginAbiV1()
    },
  )
  const result = await transform(filename, sourceText, {
    plugins: [
      {
        name: 'rename',
        kind: 'js',
        run(input): PluginOutput {
          order.push('before')
          expect(input.filename).toBe(filename)
          expect(input.sourceText).toBe(sourceText)
          expect(input.comments).toHaveLength(EXPECTED_COMMENTS)
          traverse(input.program, {
            Identifier(path) {
              if (path.node.name === 'original') {
                path.node.name = 'changed'
              }
            },
          })
          // Reading after the edit still observes the invocation’s input.
          expect(input.semantic.symbols.map(({ name }) => name)).toContain(
            'original',
          )
          return {}
        },
      },
      wasm,
      {
        ...typescript,
        async run(input): Promise<PluginOutput> {
          order.push('typescript')
          return { ...(await typescript.run(input)) }
        },
      },
      oxc_transform_optional_chaining(),
      {
        name: 'verify-freshness',
        kind: 'js',
        run(input): PluginOutput {
          order.push('after')
          expect(input.semantic.sourceType).toBe('js/module')
          expect(input.semantic.symbols.map(({ name }) => name)).toContain(
            'changed',
          )
          expect(input.semantic.symbols.map(({ name }) => name)).not.toContain(
            'original',
          )
          const annotations: string[] = []
          traverse(input.program, {
            TSTypeAnnotation(path) {
              annotations.push(path.node.type)
            },
          })
          expect(annotations).toStrictEqual([])
          return {}
        },
      },
    ],
  })

  expect(order).toStrictEqual(['before', 'wasm', 'typescript', 'after'])
  expect(result.errors).toStrictEqual([])
  expect(result.code).toContain('const changed =')
  expect(result.code).not.toContain('?.')
  expect(result.code).toContain('// retained')
}

describe('public unified transform plugins', () => {
  it(
    'runs JS, standalone WASM and wrapped built-in plugins through one callback',
    { timeout: TEST_TIMEOUT },
    testMixedPublicPipeline,
  )
})

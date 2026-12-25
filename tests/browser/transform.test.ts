import { describe, expect, it } from 'vitest'

import {
  bindingTarget,
  generate,
  oxc_transform_jsx,
  oxc_transform_typescript,
  parse,
  parseSync,
  transform,
  traverse,
} from '#src/index'
import type { PluginOutput } from '#src/index'

const TEST_TIMEOUT = 30_000

async function testBrowserPipeline(): Promise<void> {
  expect.hasAssertions()
  expect(globalThis).toHaveProperty('crossOriginIsolated', true)
  expect(bindingTarget()).toBe('wasm32-wasi')
  const result = await transform(
    'browser.tsx',
    'const value: number = 42; const view = <div>{value}</div>',
    {
      plugins: [
        {
          name: 'rename',
          kind: 'js',
          run({ program }): PluginOutput {
            traverse(program, {
              Identifier(path) {
                if (path.node.name === 'value') {
                  path.node.name = 'answer'
                }
              },
            })
            return {}
          },
        },
        oxc_transform_typescript(),
        oxc_transform_jsx(),
      ],
    },
  )
  expect(result.errors).toStrictEqual([])
  expect(result.code).toContain('const answer = 42')
  expect(result.code).toContain('react/jsx-runtime')
}

async function testBrowserInterop(): Promise<void> {
  expect.hasAssertions()
  const source = 'const café = 10n; const match = /a+/gi'
  const sync = parseSync('browser.js', source, { range: true })
  const result = await parse('browser.js', source, { range: true })
  expect(result).toStrictEqual(sync)
  const edited = traverse(result.program, {
    Identifier(path) {
      if (path.node.name === 'café') {
        path.node.name = 'value'
      }
    },
  })
  const generated = generate(
    {
      filename: 'browser.js',
      sourceText: source,
      program: edited,
      comments: result.comments,
      sourceType: result.sourceType,
    },
    { sourcemap: true },
  )
  expect(generated.code).toContain('value = 10n')
  expect(generated.map?.sourcesContent).toStrictEqual([source])
  expect(parseSync('browser.js', generated.code).errors).toStrictEqual([])
}

describe('oxc-transformer browser custom plugins', () => {
  it(
    'runs JS callbacks and official transform plugins in Chromium',
    { timeout: TEST_TIMEOUT },
    testBrowserPipeline,
  )

  it(
    'prints edited ASTs and source maps without Node-only APIs',
    { timeout: TEST_TIMEOUT },
    testBrowserInterop,
  )
})

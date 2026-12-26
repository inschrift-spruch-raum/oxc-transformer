import { describe, expect, it } from 'vitest'

import { bindingTarget, transform } from '#src/index'
import type { PluginOutput, SemanticSnapshot } from '#src/index'

const source = 'const answer = 42\nconsole.log(answer, missing)'

describe('oxc-transformer browser binding', () => {
  it('reports an isolated WASI binding', { timeout: 30_000 }, () => {
    expect.hasAssertions()
    expect(globalThis).toHaveProperty('crossOriginIsolated', true)
    expect(bindingTarget()).toBe('wasm32-wasi')
  })

  it(
    'exposes resolved and unresolved references to JavaScript plugins',
    { timeout: 30_000 },
    async () => {
      expect.hasAssertions()
      const snapshots: SemanticSnapshot[] = []
      const result = await transform('browser.ts', source, {
        lang: 'ts',
        sourceType: 'module',
        plugins: [
          {
            name: 'inspect-semantics',
            kind: 'js',
            run({ semantic }): PluginOutput {
              snapshots.push(semantic)
              return {}
            },
          },
        ],
      })

      const [semantic] = snapshots
      expect(result.errors).toStrictEqual([])
      expect(semantic?.diagnostics).toStrictEqual([])
      expect(semantic?.symbols.map((symbol) => symbol.name)).toContain('answer')
      expect(semantic?.references).toContainEqual(
        expect.objectContaining({ name: 'answer', isUnresolved: false }),
      )
      expect(semantic?.references).toContainEqual(
        expect.objectContaining({ name: 'missing', isUnresolved: true }),
      )
    },
  )
})

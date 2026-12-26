import { describe, expect, it } from 'vitest'

import { createNode, traverse } from '#src/index'
import type { NodePath, Visitor } from '#src/index'
import { parseSync } from '#src/parse'

function testVisitOrder(): void {
  expect.hasAssertions()
  const order: string[] = []
  traverse(parseSync('file.js', 'value').program, {
    enter(path) {
      order.push(`enter:${path.node.type}`)
    },
    exit(path) {
      order.push(`exit:${path.node.type}`)
    },
  })
  expect(order).toStrictEqual([
    'enter:Program',
    'enter:ExpressionStatement',
    'enter:Identifier',
    'exit:Identifier',
    'exit:ExpressionStatement',
    'exit:Program',
  ])
}

function testReplacementChildren(): void {
  expect.hasAssertions()
  const seen: string[] = []
  const { program } = parseSync('file.js', 'value')
  traverse(program, {
    Identifier(path) {
      seen.push(path.node.name)
      if (path.node.name === 'value') {
        path.replaceWith(
          createNode('CallExpression', {
            callee: createNode('Identifier', { name: 'make' }),
            arguments: [],
            optional: false,
          }),
        )
      }
    },
  })
  expect(seen).toStrictEqual(['value', 'make'])
}

function testRemoval(): void {
  expect.hasAssertions()
  const seen: string[] = []
  const { program } = parseSync('file.js', 'first; second; third')
  traverse(program, {
    ExpressionStatement(path) {
      const { expression } = path.node
      if (expression.type === 'Identifier' && expression.name === 'first') {
        path.remove()
      }
    },
    Identifier(path) {
      seen.push(path.node.name)
    },
  })
  expect(seen).toStrictEqual(['second', 'third'])
  expect(program.body.map((node) => node.type)).toStrictEqual([
    'ExpressionStatement',
    'ExpressionStatement',
  ])
}

function testSkip(): void {
  expect.hasAssertions()
  const seen: string[] = []
  traverse(parseSync('file.js', 'value').program, {
    ExpressionStatement: {
      enter(path) {
        path.skip()
      },
      exit() {
        seen.push('exit')
      },
    },
    Identifier(path) {
      seen.push(path.node.name)
    },
  })
  expect(seen).toStrictEqual(['exit'])
}

function testStop(): void {
  expect.hasAssertions()
  const seen: string[] = []
  traverse(parseSync('file.js', 'first; second').program, {
    Identifier(path) {
      seen.push(path.node.name)
      path.stop()
    },
    exit() {
      seen.push('exit')
    },
  })
  expect(seen).toStrictEqual(['first'])
}

function testReadonlyLocation(): void {
  expect.hasAssertions()
  const { program } = parseSync('file.js', 'value')
  for (const statement of program.body) {
    Object.freeze(statement)
  }
  expect(() =>
    traverse(program, {
      Identifier(path) {
        path.replaceWith(createNode('Literal', { value: 7, raw: '7' }))
      },
    }),
  ).toThrow('not writable')
}

function testRootReplacement(): void {
  expect.hasAssertions()
  const before = parseSync('file.js', 'before').program
  const after = parseSync('file.js', 'after').program
  const result = traverse(before, {
    Program(path) {
      path.replaceWith(after)
    },
  })
  expect(result).toBe(after)
}

function testRequiredSlots(): void {
  expect.hasAssertions()
  const { program } = parseSync('file.js', 'value')
  expect(() =>
    traverse(program, {
      Identifier(path) {
        path.remove()
      },
    }),
  ).toThrow('Only existing array')
  expect(() =>
    traverse(program, {
      Program(path) {
        path.remove()
      },
    }),
  ).toThrow('Only existing array')
  expect(() =>
    traverse(program, {
      Program(path) {
        path.replaceWith(createNode('Identifier', { name: 'invalid' }))
      },
    }),
  ).toThrow('remain a Program')
}

function testParentMetadata(): void {
  expect.hasAssertions()
  const { program } = parseSync('file.js', 'value')
  const names: string[] = []
  traverse(program, {
    Identifier(path) {
      path.node.parent = program
    },
  })
  traverse(program, {
    Identifier(path) {
      names.push(path.node.name)
    },
  })
  expect(names).toStrictEqual(['value'])
}

function testChildCycles(): void {
  expect.hasAssertions()
  const cyclic = createNode('ParenthesizedExpression', {
    expression: createNode('Identifier', { name: 'cycle' }),
  })
  cyclic.expression = cyclic
  const { program } = parseSync('file.js', '')
  program.body.push(createNode('ExpressionStatement', { expression: cyclic }))
  expect(() => traverse(program, {})).toThrow('Cyclic AST')
}

async function asyncVisit(): Promise<void> {
  await Promise.resolve()
}

function testAsyncVisitors(): void {
  expect.hasAssertions()
  const visitor: Visitor = {}
  const invalidVisit: unknown = asyncVisit
  Object.defineProperty(visitor, 'Identifier', { value: invalidVisit })
  expect(() =>
    traverse(parseSync('file.js', 'value').program, visitor),
  ).toThrow('must be synchronous')
}

function testUnionDiscriminators(): void {
  expect.hasAssertions()
  const seen: string[] = []
  const source =
    'function fn() {} const cb = function named() {}; class Box {} const value = class Inner {}'
  traverse(parseSync('file.js', source).program, {
    FunctionDeclaration(path) {
      seen.push(path.node.id?.name ?? 'anonymous')
    },
    FunctionExpression(path) {
      seen.push(path.node.id?.name ?? 'anonymous')
    },
    ClassDeclaration(path) {
      seen.push(path.node.id?.name ?? 'anonymous')
    },
    ClassExpression(path) {
      seen.push(path.node.id?.name ?? 'anonymous')
    },
  })
  expect(seen).toStrictEqual(['fn', 'named', 'Box', 'Inner'])
}

function testV8IntrinsicChildren(): void {
  expect.hasAssertions()
  const intrinsic = createNode('V8IntrinsicExpression', {
    name: createNode('Identifier', { name: 'DebugPrint' }),
    arguments: [createNode('Identifier', { name: 'value' })],
  })
  const { program } = parseSync('file.js', '')
  program.body.push(
    createNode('ExpressionStatement', { expression: intrinsic }),
  )
  const seen: string[] = []
  traverse(program, {
    V8IntrinsicExpression(path) {
      expect(path.node).toBe(intrinsic)
    },
    Identifier(path) {
      seen.push(path.node.name)
    },
  })
  expect(seen).toStrictEqual(['DebugPrint', 'value'])
}

function testExpiredPath(): void {
  expect.hasAssertions()
  let saved: NodePath | undefined = undefined
  traverse(parseSync('file.js', 'value').program, {
    enter(path) {
      saved = path
    },
  })
  expect(() => saved?.skip()).toThrow('only valid during')
}

describe('mutable Oxc ESTree traversal', () => {
  it(
    'visits children depth-first with balanced enter/exit ordering',
    testVisitOrder,
  )

  it(
    'visits replacement children without re-entering the replaced root',
    testReplacementChildren,
  )

  it('removes array elements without skipping subsequent siblings', testRemoval)

  it('skips children while retaining exit hooks', testSkip)

  it('stops without running pending exit hooks', testStop)

  it('returns a replaced Program root', testRootReplacement)

  it('rejects replacement at a non-writable location', testReadonlyLocation)

  it('rejects removal of scalar fields and invalid roots', testRequiredSlots)

  it('ignores parent metadata', testParentMetadata)

  it('rejects actual child cycles', testChildCycles)

  it('rejects async visitors', testAsyncVisitors)

  it(
    'narrows nodes whose official discriminator is a union',
    testUnionDiscriminators,
  )

  it('visits V8 intrinsic names and arguments', testV8IntrinsicChildren)

  it('rejects mutations through expired paths', testExpiredPath)
})

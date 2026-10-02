import type { Program, Statement } from '@oxc-project/types'
import { print } from 'oxc-codegen-web'
import type { Options as CodegenOptions, SourceMap } from 'oxc-codegen-web'

/** Generated code and an optional original-source map. */
interface GenerateResult {
  code: string
  map?: SourceMap
}

/** Print Oxc ESTree using the Node/web code generator. Printer loading is async. */
async function generate(
  node: Program | Statement,
  options: CodegenOptions = {},
): Promise<GenerateResult> {
  const result = await print(node, { ts: true, ...options })
  if (result.map) {
    return { code: result.code, map: result.map }
  }
  return { code: result.code }
}

export type { GenerateResult }
export type { Options as CodegenOptions, SourceMap } from 'oxc-codegen-web'
export { generate }

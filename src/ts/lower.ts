import {
  lowerSync as lowerSyncWasi,
  lower as lowerWasi,
} from '#wasm/transformer.wasi'
import type {
  LowerOptions as WasiLowerOptions,
  LowerResult as WasiLowerResult,
} from '#wasm/transformer.wasi'

import type { Diagnostic } from './types.ts'

/** Native generated code, optional JSON source map, and Oxc diagnostics. */
interface LowerResult extends Omit<WasiLowerResult, 'errors'> {
  errors: Diagnostic[]
}

/** Built-in Oxc TypeScript, JSX and ECMAScript lowering options. */
interface LowerOptions extends Omit<WasiLowerOptions, 'target'> {
  /** ES/environment target or list, as in oxc-transform. Defaults to esnext. */
  target?: string | readonly string[]
}

function normalize(options: LowerOptions): WasiLowerOptions {
  const { target, ...rest } = options
  if (target === undefined) {
    return rest
  }
  if (typeof target === 'string') {
    return { ...rest, target: [target] }
  }
  return { ...rest, target: [...target] }
}

/** Run native Oxc lowering synchronously, without JS callbacks. */
function lowerSync(
  filename: string,
  sourceText: string,
  options: LowerOptions = {},
): LowerResult {
  return lowerSyncWasi(filename, sourceText, normalize(options))
}

/** Run native Oxc lowering on a WASI worker, without JS callbacks. */
async function lower(
  filename: string,
  sourceText: string,
  options: LowerOptions = {},
): Promise<LowerResult> {
  const result = await lowerWasi(filename, sourceText, normalize(options))
  return result
}

export type { LowerOptions, LowerResult }
export { lower, lowerSync }

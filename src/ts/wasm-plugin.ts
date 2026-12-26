import type {
  PluginInput,
  PluginOutput,
  TransformPlugin,
} from './plugin-dispatch.ts'
import {
  MAX_PLUGIN_BYTES,
  decodePluginResponse,
  encodePluginRequest,
} from './plugin-wire.ts'

const ABI_VERSION = 1
const ALLOC_PARAMETERS = 1
const TRANSFORM_PARAMETERS = 2
const VERSION_PARAMETERS = 0
const NULL_POINTER = 0
const I32_MIN = -2_147_483_648
const I32_MAX = 2_147_483_647
const U32_SPACE = 4_294_967_296
const U32_SPACE_BIG = BigInt(U32_SPACE)
const PACKED_WORD_BITS = 64

/** A caller-provided locator and per-invocation JSON options. */
interface WasmPluginDescriptor<Source> {
  readonly kind: 'wasm'
  readonly name: string
  readonly source: Source
  readonly options?: unknown
}

type WasmPluginArtifact = WebAssembly.Module | Uint8Array | ArrayBuffer

/** No network or filesystem resolution is performed by the host adapter. */
type PluginSourceResolver<Source> = (
  source: Source,
) => WasmPluginArtifact | Promise<WasmPluginArtifact>

type GuestFunction = (...args: number[]) => unknown

function guestFunction(
  exports: WebAssembly.Exports,
  name: string,
  parameters: number,
): GuestFunction {
  const exported = exports[name]
  if (typeof exported !== 'function' || exported.length !== parameters) {
    throw new TypeError(
      `WASM plugin must export ${name} with ${parameters} parameters`,
    )
  }
  return (...args) => {
    const result: unknown = Reflect.apply(exported, undefined, args)
    return result
  }
}

function requestPointer(value: unknown): number {
  if (
    typeof value !== 'number'
    || !Number.isInteger(value)
    || value < I32_MIN
    || value > I32_MAX
  ) {
    throw new TypeError('WASM plugin allocator did not return an i32 pointer')
  }
  if (value < NULL_POINTER) {
    return value + U32_SPACE
  }
  return value
}

function memorySlice(
  memory: WebAssembly.Memory,
  pointer: number,
  length: number,
): Uint8Array {
  const { buffer } = memory
  if (!(buffer instanceof ArrayBuffer)) {
    throw new TypeError('WASM plugin memory must be unshared')
  }
  if (
    pointer === NULL_POINTER
    || length <= NULL_POINTER
    || pointer + length > buffer.byteLength
  ) {
    throw new RangeError('WASM plugin returned an invalid memory range')
  }
  return new Uint8Array(buffer, pointer, length)
}

function responseBytes(
  memory: WebAssembly.Memory,
  result: unknown,
): Uint8Array {
  if (typeof result !== 'bigint') {
    throw new TypeError('WASM plugin transform did not return an i64 range')
  }
  const packed = BigInt.asUintN(PACKED_WORD_BITS, result)
  const pointer = Number(packed / U32_SPACE_BIG)
  const length = Number(packed % U32_SPACE_BIG)
  if (length > MAX_PLUGIN_BYTES) {
    throw new RangeError('WASM plugin response exceeds the byte budget')
  }
  return memorySlice(memory, pointer, length)
}

async function resolveModule(artifact: unknown): Promise<WebAssembly.Module> {
  if (artifact instanceof WebAssembly.Module) {
    return artifact
  }
  if (artifact instanceof Uint8Array) {
    const compiled = await WebAssembly.compile(new Uint8Array(artifact))
    return compiled
  }
  if (!(artifact instanceof ArrayBuffer)) {
    throw new TypeError(
      'WASM plugin resolver must return a module or WASM bytes',
    )
  }
  const compiled = await WebAssembly.compile(artifact)
  return compiled
}

async function invoke<Source>(
  descriptor: WasmPluginDescriptor<Source>,
  resolve: PluginSourceResolver<Source> | undefined,
  input: PluginInput,
): Promise<PluginOutput> {
  const request = encodePluginRequest(input, descriptor.options)
  const { source } = descriptor
  let artifact: unknown = source
  if (resolve !== undefined) {
    artifact = await resolve(source)
  }
  const module = await resolveModule(artifact)
  const [first] = WebAssembly.Module.imports(module)
  if (first !== undefined) {
    throw new TypeError(
      `WASM plugin ABI does not support imports (${first.module}.${first.name})`,
    )
  }

  // Instance and linear memory belong to this invocation only.
  const { exports } = await WebAssembly.instantiate(module)
  const version = guestFunction(
    exports,
    'oxc_plugin_abi_version',
    VERSION_PARAMETERS,
  )()
  if (version !== ABI_VERSION) {
    throw new TypeError('Unsupported WASM plugin ABI version; expected v1')
  }
  const { memory } = exports
  if (!(memory instanceof WebAssembly.Memory)) {
    throw new TypeError('WASM plugin must export memory')
  }
  const alloc = guestFunction(exports, 'oxc_plugin_alloc', ALLOC_PARAMETERS)
  const transform = guestFunction(
    exports,
    'oxc_plugin_transform',
    TRANSFORM_PARAMETERS,
  )
  const pointer = requestPointer(alloc(request.byteLength))
  memorySlice(memory, pointer, request.byteLength).set(request)
  const result = transform(pointer, request.byteLength)
  return decodePluginResponse(responseBytes(memory, result))
}

/**
 * Normalize a caller-resolved standalone WASM v1 module for the shared
 * dispatcher.
 */
function createWasmPlugin(
  descriptor: WasmPluginDescriptor<WasmPluginArtifact>,
): TransformPlugin
function createWasmPlugin<Source>(
  descriptor: WasmPluginDescriptor<Source>,
  resolve: PluginSourceResolver<Source>,
): TransformPlugin
function createWasmPlugin<Source>(
  descriptor: WasmPluginDescriptor<Source>,
  resolve?: PluginSourceResolver<Source>,
): TransformPlugin {
  return {
    name: descriptor.name,
    kind: 'wasm',
    async run(input): Promise<PluginOutput> {
      const output = await invoke(descriptor, resolve, input)
      return output
    },
  }
}

export type { PluginSourceResolver, WasmPluginArtifact, WasmPluginDescriptor }
export { createWasmPlugin }

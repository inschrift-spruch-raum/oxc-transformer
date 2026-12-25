const encoder = new TextEncoder();
const i32 = 0x7f;
const i64 = 0x7e;
const wasmHeader = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00];

function unsignedLeb(value) {
  const bytes = [];
  do {
    const low = value & 0x7f;
    value >>>= 7;
    bytes.push(value === 0 ? low : low | 0x80);
  } while (value !== 0);
  return bytes;
}

function signedLeb(value) {
  const bytes = [];
  let rest = BigInt(value);
  for (;;) {
    const low = Number(rest & 0x7fn);
    rest >>= 7n;
    const done = rest === ((low & 0x40) === 0 ? 0n : -1n);
    bytes.push(done ? low : low | 0x80);
    if (done) return bytes;
  }
}

const section = (id, payload) => [id, ...unsignedLeb(payload.length), ...payload];
const vector = (items) => [...unsignedLeb(items.length), ...items.flat()];
const funcType = (params, result) => [0x60, ...unsignedLeb(params.length), ...params, 1, result];
const funcBody = (instructions) => [
  ...unsignedLeb(instructions.length + 2),
  0, // Local declarations (parameters are separate)
  ...instructions,
  0x0b, // end
];
const i32Const = (value) => [0x41, ...signedLeb(value)];
const i64Const = (value) => [0x42, ...signedLeb(value)];

function exportEntry(name, kind, index) {
  const bytes = encoder.encode(name);
  return [...unsignedLeb(bytes.length), ...bytes, kind, ...unsignedLeb(index)];
}

/**
 * Builds a standalone Wasm plugin. By default, transform returns the request region unchanged.
 * Pass a fixed response to return independent UTF-8 text or raw bytes from the data segment.
 * @param {{ response?: string | Uint8Array, version?: number, exportMemory?: boolean, trap?: boolean }} [options]
 * @returns {Uint8Array<ArrayBuffer>}
 */
export function createPluginAbiV1({ response, version = 1, exportMemory = true, trap = false } = {}) {
  const data = typeof response === "string" ? encoder.encode(response) : response;
  const responsePointer = 16;
  // The fixture uses a single reusable request buffer with at least one page of spare space.
  const requestPointer = responsePointer + (data?.length ?? 0);
  const pages = Math.ceil(requestPointer / 65536) + 1;
  const transform = trap
    ? [0x00] // unreachable
    : data === undefined
      ? [
          0x20, 0, // local.get ptr
          0xad, // i64.extend_i32_u
          ...i64Const(32),
          0x86, // i64.shl
          0x20, 1, // local.get len
          0xad, // i64.extend_i32_u
          0x84, // i64.or
        ]
      : i64Const((BigInt(responsePointer) << 32n) | BigInt(data.length));
  const exports = [
    exportEntry("oxc_plugin_abi_version", 0, 0),
    exportEntry("oxc_plugin_alloc", 0, 1),
    exportEntry("oxc_plugin_transform", 0, 2),
  ];
  if (exportMemory) exports.push(exportEntry("memory", 2, 0));

  return Uint8Array.from([
    ...wasmHeader,
    ...section(1, vector([funcType([], i32), funcType([i32], i32), funcType([i32, i32], i64)])),
    ...section(3, vector([0, 1, 2])), // Function type indices
    ...section(5, vector([[0, ...unsignedLeb(pages)]])), // Memory with a minimum and no maximum
    ...section(7, vector(exports)),
    ...section(10, vector([funcBody(i32Const(version)), funcBody(i32Const(requestPointer)), funcBody(transform)])),
    ...(data === undefined
      ? []
      : section(11, vector([[0, ...i32Const(responsePointer), 0x0b, ...unsignedLeb(data.length), ...data]]))),
  ]);
}

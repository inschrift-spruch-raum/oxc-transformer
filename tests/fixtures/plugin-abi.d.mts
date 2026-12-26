export function createPluginAbiV1(options?: {
  response?: string | Uint8Array;
  version?: number;
  exportMemory?: boolean;
  trap?: boolean;
}): Uint8Array<ArrayBuffer>;

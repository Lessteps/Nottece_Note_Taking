/** The message of a failed module operation, without what Electron and the error class put before it. */
export function moduleMessage(error: unknown): string {
  return (error instanceof Error ? error.message : String(error))
    .replace(/^Error invoking remote method 'nv':\s*/, "")
    .replace(/^(?:ApiError|ModulePackageIntegrityError|Error):\s*/, "");
}

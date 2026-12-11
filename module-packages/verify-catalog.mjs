import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const metadata = JSON.parse(readFileSync(new URL("../frontend/src/api/optionalModuleCatalog.json", import.meta.url), "utf8"));
const source = process.argv[2] ?? new URL(metadata.fileName, import.meta.url);
const bytes = readFileSync(source);
const digest = createHash("sha256").update(bytes).digest("hex");
if (bytes.length !== metadata.byteLength || digest !== metadata.sha256) {
  throw new Error(`${metadata.assetName}: el tamaño o SHA-256 no coincide con el catálogo de NoteVault.`);
}
console.log(`${metadata.assetName}: ${bytes.length} bytes, SHA-256 ${digest}`);

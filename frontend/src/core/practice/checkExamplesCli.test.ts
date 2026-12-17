import { afterEach, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";

let root = "";
afterEach(() => { if (root) fs.rmSync(root, {recursive:true,force:true}); });
function run(code: string) {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "nv-check-examples-"));
  const topic = path.join(root, "2 Example", "2.1 Example");
  fs.mkdirSync(topic, {recursive:true});
  fs.writeFileSync(path.join(topic,"2.1 Example.md"), `# Example\r\n## Examples\r\n### Example 1 — Test\r\n- **Case:**\r\n\`\`\`javascript\r\n${code}\r\n\`\`\`\r\n- **Expected result:** example\r\n`, "utf8");
  return spawnSync(process.execPath, [path.resolve("tools/programming_kb/check_examples.mjs"), "^2\\.1 "], {encoding:"utf8", env:{...process.env, PKB_SPACE:root},timeout:20000});
}
it("executes examples in Windows CRLF notes", () => {
  const result = run('console.log("ok")');
  expect(result.status).toBe(0); expect(result.stdout).toContain("OUT: ok"); expect(result.stdout).toContain("1 code blocks run · 0 failed");
});
it("reports a failing example with a failing exit status", () => {
  const result = run('throw new Error("bad example")');
  expect(result.status).toBe(1); expect(result.stdout).toContain("1 code blocks run · 1 failed");
});

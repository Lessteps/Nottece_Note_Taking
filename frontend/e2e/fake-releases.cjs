// Loaded in the main process before the app (electron -r): module downloads come from a local folder.
// Without the folder there is no connection; while `<folder>-slow` exists, downloads do not finish. Nothing reaches the network.
const { existsSync, readFileSync } = require("node:fs");
const { basename, join } = require("node:path");

const real = globalThis.fetch;
globalThis.fetch = async (url, options = {}) => {
  const { signal } = options;
  // The servers of the tests themselves.
  if (String(url).startsWith("http://127.0.0.1:")) return real(url, options);
  if (!String(url).startsWith("https://github.com/Lessteps/Nottece_Note_Taking/releases/download/")) throw new Error(`Unexpected request: ${url}`);
  while (existsSync(`${process.env.NV_E2E_RELEASES}-slow`)) {
    signal?.throwIfAborted();
    await new Promise((done) => setTimeout(done, 50));
  }
  return new Response(readFileSync(join(process.env.NV_E2E_RELEASES, basename(String(url)))));
};

// Copies the Zama relayer SDK browser bundle (UMD + WASM) into /public.
// The UMD bundle resolves its WASM and worker files from the site root.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const pkgDir = dirname(require.resolve("@zama-fhe/relayer-sdk/package.json"));
const bundle = join(pkgDir, "bundle");
const out = join(process.cwd(), "public");
mkdirSync(out, { recursive: true });
const files = [
  ["relayer-sdk-js.umd.cjs", "relayer-sdk-js.umd.js"],
  ["tfhe_bg.wasm", "tfhe_bg.wasm"],
  ["kms_lib_bg.wasm", "kms_lib_bg.wasm"],
  ["workerHelpers.js", "workerHelpers.js"],
];
for (const [src, dst] of files) copyFileSync(join(bundle, src), join(out, dst));
console.log(`relayer-sdk ${require("@zama-fhe/relayer-sdk/package.json").version} bundle synced to public/`);

// After `opennextjs-cloudflare build`: Next 16.5 reads functions-config-manifest.json with a plain require(), which a
// Cloudflare Worker cannot do, so every screen answered 500 (adapter 1.20.19; newer adapter versions were too new to use,
// 13-12-2026). This app has no middleware, so that file is always empty: answer "no middleware" instead of reading it.
// Stops the build if the file is not empty or the code is not found, so a later Next or adapter update cannot break it quietly.
import fs from 'node:fs';
const manifest = JSON.parse(fs.readFileSync('.open-next/server-functions/default/.next/server/functions-config-manifest.json', 'utf8'));
if (Object.keys(manifest.functions ?? {}).length) throw new Error('cf_patch: functions-config-manifest is not empty; update this patch');
const file = '.open-next/server-functions/default/handler.mjs';
const code = fs.readFileSync(file, 'utf8');
const find = 'return require((0,_path.join)(this.distDir,"server",_constants.FUNCTIONS_CONFIG_MANIFEST)).functions["/_middleware"]';
const n = code.split(find).length - 1;
if (n === 0 && code.includes('/* cf_patch */')) process.exit(0);
if (n !== 1) throw new Error(`cf_patch: expected the manifest read once in handler.mjs, found ${n}; update this patch`);
fs.writeFileSync(file, code.replace(find, 'return /* cf_patch */ undefined'));
console.log('cf_patch: functions-config-manifest read replaced');

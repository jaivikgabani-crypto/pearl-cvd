// After `opennextjs-cloudflare build`: Next 16.5 reads functions-config-manifest.json with a plain require(), which a
// Cloudflare Worker cannot do, so every screen answered 500. Up to adapter 1.20.19 this script replaced that read itself.
// Since 1.21 the adapter empties getMiddlewareConfig() on its own, so nothing is changed here any more: this only checks
// that it did, and stops the build if not (a later Next or adapter update cannot break it quietly).
import fs from 'node:fs';
const manifest = JSON.parse(fs.readFileSync('.open-next/server-functions/default/.next/server/functions-config-manifest.json', 'utf8'));
if (Object.keys(manifest.functions ?? {}).length) throw new Error('cf_patch: functions-config-manifest is not empty; check how the adapter runs middleware');
const code = fs.readFileSync('.open-next/server-functions/default/handler.mjs', 'utf8');
if (!/getMiddlewareConfig\(\)\{\}/.test(code) || /require\([^;]{0,120}FUNCTIONS_CONFIG_MANIFEST\)/.test(code))
  throw new Error('cf_patch: the adapter no longer removes the functions-config-manifest require: every screen would answer 500 on Cloudflare');
console.log('cf_patch: the adapter already handles functions-config-manifest; nothing to patch');

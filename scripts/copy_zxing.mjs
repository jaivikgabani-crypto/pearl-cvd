// Copies the barcode reader (zxing WebAssembly) into public/ so scanning works offline and on iPhones (no built-in reader there).
import fs from 'node:fs';
fs.copyFileSync('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm', 'public/zxing_reader.wasm');

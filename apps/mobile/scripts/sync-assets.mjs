// Copia as regras de captura (fonte única em packages/capture-parser) para os assets do APK.
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = resolve(here, '../../../packages/capture-parser/rules/capture-rules.json');
const dest = resolve(here, '../android/app/src/main/assets/capture-rules.json');
mkdirSync(dirname(dest), { recursive: true });
copyFileSync(src, dest);
console.log('capture-rules.json copiado para os assets do Android');

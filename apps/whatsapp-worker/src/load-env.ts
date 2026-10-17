import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const candidates = [
  fileURLToPath(new URL('../.env', import.meta.url)),
  fileURLToPath(new URL('../../../.env', import.meta.url)),
];

for (const file of candidates) {
  if (existsSync(file)) {
    process.loadEnvFile(file);
  }
}

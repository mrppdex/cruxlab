import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __dirname = dirname(fileURLToPath(import.meta.url));

function readAppMeta(): { version: string; gitDate: string | null } {
  let version = '0.0.0';
  try {
    const pkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')) as {
      version?: string;
    };
    if (typeof pkg.version === 'string' && pkg.version.trim()) {
      version = pkg.version.trim();
    }
  } catch {
    // keep fallback version
  }
  let gitDate: string | null = null;
  try {
    const out = execSync('git log -1 --format=%cs', {
      cwd: __dirname,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(out)) {
      gitDate = out;
    }
  } catch {
    gitDate = null;
  }
  return { version, gitDate };
}

const appMeta = readAppMeta();

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  define: {
    __APP_VERSION__: JSON.stringify(appMeta.version),
    __APP_GIT_DATE__: JSON.stringify(appMeta.gitDate),
  },
  build: {
    target: 'esnext',
  },
});

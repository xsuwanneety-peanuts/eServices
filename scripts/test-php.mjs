// npm run test:php [-- db]: runs scripts/test-php.sh, inside WSL on Windows (Docker lives there).
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const args = ['scripts/test-php.sh', ...process.argv.slice(2)];
// The WSL from the Store/web installer; the old one in System32 may still ask for a kernel update
const storeWsl = 'C:\\Program Files\\WSL\\wsl.exe';
const wsl = existsSync(storeWsl) ? storeWsl : 'wsl';
// On Windows, wsl starts in the same folder (C:\... becomes /mnt/c/...)
const [command, commandArgs] = process.platform === 'win32' ? [wsl, ['--', 'bash', ...args]] : ['bash', args];
const result = spawnSync(command, commandArgs, { stdio: 'inherit' });
if (result.error) {
  console.error(
    process.platform === 'win32'
      ? 'Could not start WSL. Install it with Docker first (see server-php/README.md).'
      : `Could not run bash: ${result.error.message}`
  );
  process.exit(1);
}
process.exit(result.status ?? 1);

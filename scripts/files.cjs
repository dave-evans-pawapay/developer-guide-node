const { copyFileSync, mkdirSync, readdirSync, rmSync } = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');

switch (process.argv[2]) {
  case 'clear':
    rmSync(dist, { recursive: true, force: true });
    break;
  case 'copy': {
    const source = path.join(root, 'src', 'views');
    const target = path.join(dist, 'views');
    mkdirSync(target, { recursive: true });
    for (const entry of readdirSync(source, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.mustache')) {
        copyFileSync(path.join(source, entry.name), path.join(target, entry.name));
      }
    }
    break;
  }
  default:
    throw new Error('Expected clear or copy');
}

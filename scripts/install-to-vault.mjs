// Copies the built plugin into a vault:  npm run install-plugin -- /path/to/vault
// Only touches .obsidian/plugins/personal-garden/.
import { copyFileSync, existsSync, mkdirSync } from 'fs';
import { join, resolve } from 'path';

const arg = process.argv[2];
if (!arg) {
	console.error('Usage: npm run install-plugin -- /path/to/vault');
	process.exit(1);
}
const vault = resolve(arg);
if (!existsSync(join(vault, '.obsidian'))) {
	console.error(`${vault} does not look like a vault (no .obsidian folder).`);
	process.exit(1);
}
const target = join(vault, '.obsidian', 'plugins', 'personal-garden');
mkdirSync(target, { recursive: true });
for (const f of ['main.js', 'manifest.json', 'styles.css']) {
	if (!existsSync(f)) {
		console.error(`Missing ${f}. Run "npm run build" first.`);
		process.exit(1);
	}
	copyFileSync(f, join(target, f));
}
console.log(`Installed into ${target}`);

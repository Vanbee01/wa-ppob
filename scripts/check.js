// "Build" step: syntax-check every source file and validate required assets.
import { readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const files = [...readdirSync('src').map((f) => 'src/' + f), ...readdirSync('public').filter((f) => f.endsWith('.js')).map((f) => 'public/' + f)];
for (const f of files) execFileSync(process.execPath, ['--check', f], { stdio: 'inherit' });
for (const a of ['public/index.html', 'public/app.css']) if (!existsSync(a)) throw new Error('missing ' + a);
console.log(`build ok: ${files.length} files checked`);

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const target = join('node_modules','openclaw');
const sdk = join('dist','plugin-sdk','plugin-entry.d.ts');
if (!existsSync(join(target,sdk))) {
  const root = resolve(process.env.OPENCLAW_SDK_ROOT || join(execFileSync('npm', ['root','-g'], {encoding:'utf8',shell:process.platform==='win32'}).trim(),'openclaw'));
  if (!existsSync(join(root,sdk))) throw new Error('Install OpenClaw or set OPENCLAW_SDK_ROOT to its package directory before building.');
  const pkg = JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
  if (pkg.name !== 'openclaw') throw new Error('OPENCLAW_SDK_ROOT does not resolve to OpenClaw.');
  mkdirSync(dirname(target),{recursive:true});
  symlinkSync(root,target,process.platform === 'win32' ? 'junction' : 'dir');
}

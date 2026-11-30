// Regenerates public/models/car.glb from tools/blender/build_car.py.
//   npm run build:car            (uses $BLENDER, or the default Windows install path)
//   npm run build:car -- preview (also renders preview PNGs to tools/blender/.out)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const out = path.join(root, 'tools/blender/.out');
mkdirSync(out, { recursive: true });

const candidates = [
  process.env.BLENDER,
  'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe',
  '/Applications/Blender.app/Contents/MacOS/Blender',
  'blender',
].filter(Boolean);
const blender = candidates.find((c) => c === 'blender' || existsSync(c));

const raw = path.join(out, 'car-raw.glb');
const args = ['-b', '--factory-startup', '-P', path.join(root, 'tools/blender/build_car.py'), '--', raw];
if (process.argv.includes('preview')) args.push(out);
execFileSync(blender, args, { stdio: 'inherit' });
execFileSync('npx', ['gltf-transform', 'meshopt', raw, path.join(root, 'public/models/car.glb')], { stdio: 'inherit', shell: true });
console.log('✔ public/models/car.glb');

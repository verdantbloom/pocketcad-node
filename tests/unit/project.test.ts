import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const root = fileURLToPath(new URL('../..', import.meta.url));
const read = (file: string) => readFileSync(join(root, file), 'utf8');

/** Which folders and packages each folder may import. */
const ALLOWED: Record<string, { folders: string[]; packages: string[] }> = {
  core: { folders: ['core'], packages: [] },
  'worker/kernel': { folders: ['core', 'worker/kernel'], packages: ['manifold-3d'] },
  worker: {
    folders: ['core', 'worker', 'worker/kernel'],
    packages: ['comlink', 'manifold-3d/manifold.wasm?url'],
  },
  view: { folders: ['core', 'view'], packages: ['three'] },
  app: { folders: ['core', 'app'], packages: ['comlink', '@preact/signals'] },
  ui: { folders: ['core', 'app', 'ui'], packages: ['preact', '@preact/signals'] },
};
const TYPES_ONLY = new Set(['app -> worker', 'view -> worker', 'ui -> view']);

function areaOf(file: string): string | undefined {
  return Object.keys(ALLOWED)
    .sort((a, b) => b.length - a.length)
    .find((area) => file.startsWith(`${area}/`));
}

test('folders import only what they may', () => {
  const src = join(root, 'src');
  const bad: string[] = [];
  for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
    const area = areaOf(file);
    if (!area || !/\.tsx?$/.test(file)) continue;
    for (const m of readFileSync(join(src, file), 'utf8').matchAll(
      /^(?:import|export)\s+(type\s)?[^;]*?from\s+'([^']+)'/gm,
    )) {
      const target = m[2];
      if (target.startsWith('.')) {
        const to = areaOf(relative(src, join(src, dirname(file), target))) ?? 'top';
        if (!ALLOWED[area].folders.includes(to) && !(m[1] && TYPES_ONLY.has(`${area} -> ${to}`)))
          bad.push(`${file} -> ${target}`);
      } else if (!ALLOWED[area].packages.some((p) => target === p || target.startsWith(`${p}/`)))
        bad.push(`${file} -> ${target}`);
    }
  }
  expect(bad).toEqual([]);
});

test('every shipped package has its licence in the app and an entry in the notice', () => {
  const lock = JSON.parse(read('package-lock.json')) as {
    packages: Record<string, { dev?: boolean; version: string; license?: string }>;
  };
  const shipped = Object.entries(lock.packages).filter(([path, p]) => path !== '' && !p.dev);
  const notice = read('THIRD-PARTY.md');
  const page = read('public/licenses/index.html');
  const files: string[] = [];
  for (const [path, p] of shipped) {
    const name = path.replace('node_modules/', '');
    const file = `${name.replace('@', '').replace('/', '-')}.txt`;
    files.push(file);
    expect(['MIT', 'Apache-2.0']).toContain(p.license);
    expect(notice).toContain(`| ${name} | ${p.version} | ${p.license} |`);
    expect(page).toContain(`href="${file}"`);
    expect(read(`public/licenses/${file}`)).toBe(read(`${path}/LICENSE`));
  }
  // Not from npm: the feedback form, copied into public/feedback.
  for (const name of ['feedback-intake', 'html2canvas']) {
    files.push(`${name}.txt`);
    expect(notice).toMatch(new RegExp(`^\\| ${name} \\| .+ \\| MIT \\|`, 'm'));
    expect(page).toContain(`href="${name}.txt"`);
  }
  expect(read('public/licenses/html2canvas.txt')).toBe(
    read('public/feedback/vendor/html2canvas.LICENSE.txt'),
  );
  expect(readdirSync(join(root, 'public/licenses')).sort()).toEqual([...files, 'index.html'].sort());
});

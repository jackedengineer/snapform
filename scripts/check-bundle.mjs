import { readdir, readFile, stat } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { join, relative, basename } from 'node:path';
import {
  collectRouteGraph,
  landingFiles,
  routeEntries,
} from './bundle-graph.mjs';

async function filesIn(path) {
  const entries = await readdir(path, { withFileTypes: true });
  return (
    await Promise.all(
      entries.map((entry) =>
        entry.isDirectory()
          ? filesIn(join(path, entry.name))
          : join(path, entry.name),
      ),
    )
  ).flat();
}
const files = await filesIn('apps/web/dist/client');
const sizes = await Promise.all(
  files
    .filter((path) => /\.(js|css)$/.test(path))
    .map(async (path) => ({
      path,
      bytes: gzipSync(await readFile(path)).length,
    })),
);
const emitted = new Map(
  await Promise.all(
    sizes.map(async ({ path }) => [
      relative('apps/web/dist/client', path),
      await readFile(path, 'utf8'),
    ]),
  ),
);
// The landing page loads none of the app, so it has a budget of its own.
const landing = new Set(landingFiles(emitted));
const isLanding = (path) => landing.has(relative('apps/web/dist/client', path));
let exceeded = false;
for (const [label, extension, limit, counts] of [
  ['App JS', 'js', 252 * 1024, (path) => !isLanding(path)],
  ['App CSS', 'css', 21 * 1024, (path) => !isLanding(path)],
  ['Landing JS', 'js', 12 * 1024, isLanding],
  ['Landing CSS', 'css', 12 * 1024, isLanding],
]) {
  const total = sizes
    .filter(({ path }) => path.endsWith(`.${extension}`) && counts(path))
    .reduce((sum, { bytes }) => sum + bytes, 0);
  console.log(
    `${label} gzip: ${(total / 1024).toFixed(2)} KiB / ${limit / 1024} KiB`,
  );
  if (total > limit) exceeded = true;
}
const sources = new Map(
  [...emitted].filter(([path]) => path.endsWith('.js') && !landing.has(path)),
);
const assets = [...sources.keys()];
const entries = assets.filter((path) =>
  /^index-[^.]+\.js$/.test(basename(path)),
);
if (entries.length !== 1) throw Error('Missing or ambiguous client entry');
const routes = (await filesIn('apps/web/src/routes'))
  .map((path) => relative('apps/web/src/routes', path))
  .filter((name) => name.endsWith('.tsx') && name !== '__root.tsx')
  .map((name) => name.slice(0, -4).replaceAll('/', '.'));
const routeAssets = new Map(
  routes.map((route) => [route, routeEntries(route, routes, assets)]),
);
const allRoutes = new Set([...routeAssets.values()].flat());
const limits = new Map([
  ['f.$publicId', 170],
  ['_account.workspaces.$workspaceId.forms.$formId', 190],
  ['_account.workspaces.$workspaceId.responses.$formId', 175],
]);
for (const [route, selected] of routeAssets) {
  const deferred = new Set(
    [...allRoutes].filter((asset) => !selected.includes(asset)),
  );
  const graph = collectRouteGraph(sources, [...entries, ...selected], deferred);
  const bytes = [...graph].reduce(
    (sum, name) => sum + gzipSync(sources.get(name)).length,
    0,
  );
  const limit = limits.get(route) ?? 200;
  console.log(
    `${route}: ${(bytes / 1024).toFixed(2)} KiB JS gzip / ${limit} KiB`,
  );
  if (bytes > limit * 1024) exceeded = true;
}
const fontBytes = (await stat('design/fonts/geist-latin-variable.woff2')).size;
console.log(`Primary font: ${(fontBytes / 1024).toFixed(2)} KiB / 40 KiB`);
if (fontBytes > 40 * 1024) exceeded = true;
for (const file of sizes.sort((a, b) => b.bytes - a.bytes).slice(0, 5))
  console.log(`${(file.bytes / 1024).toFixed(2)} KiB ${file.path}`);
if (exceeded) {
  console.error('Bundle budget exceeded. Investigate before shipping.');
  process.exitCode = 1;
}

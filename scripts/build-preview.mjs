import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, extname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const targets = ['index.html', 'preview.html', 'workflow-demo.html'];
export const websiteMarker = '<!-- Generated self-contained website. Edit app.html, styles.css, script.js or workflow-demo/, then run scripts/build-preview.mjs --apply. -->';
const mimeTypes = { '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png' };
const dialogInclude = '<!-- include: workflow-demo/dialog.html -->';

const read = path => readFileSync(resolve(root, path), 'utf8');

function inlineAsset(path) {
  if (path.startsWith('data:')) return path;
  const absolute = resolve(root, path);
  if (relative(root, absolute).startsWith('..')) throw new Error('Asset outside the project: ' + path);
  const mime = mimeTypes[extname(path)];
  if (!mime) throw new Error('Unsupported asset type: ' + path);
  return 'data:' + mime + ';base64,' + readFileSync(absolute).toString('base64');
}

export function assertSelfContained(html) {
  const resourceTags = [...html.matchAll(/<(?:script|link|img)\b[^>]*>/gi)];
  const separateResources = resourceTags.flatMap(([tag]) => [...tag.matchAll(/\b(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)]
    .map(match => match[1] ?? match[2] ?? match[3]))
    .filter(url => !url.startsWith('data:'));
  const separateCssUrls = [...html.matchAll(/url\(([^)]+)\)/g)]
    .filter(match => !match[1].trim().replace(/^['"]|['"]$/g, '').startsWith('data:'));
  if (separateResources.length || separateCssUrls.length) {
    throw new Error('Standalone document still references a separate resource');
  }
  if (!html.includes('<style>') || !html.includes('<script>')) {
    throw new Error('Standalone document must contain embedded CSS and JavaScript');
  }
}

const inlineCss = css => css.replace(/url\(['"]?([^'"\)]+)['"]?\)/g, (_, path) => "url('" + inlineAsset(path) + "')");
const inlineScript = js => js.replace(/<\/script/gi, '<\\/script');

function expectOnce(html, needle) {
  const count = html.split(needle).length - 1;
  if (count !== 1) throw new Error(`Expected exactly one ${JSON.stringify(needle)} in app.html, found ${count}.`);
}

// Composes app.html, styles, the workflow explorer and shared behaviour into one
// standalone document. All resources are embedded so the file renders anywhere.
export function buildDocument() {
  let html = read('app.html');
  for (const needle of [dialogInclude, '<link rel="stylesheet" href="styles.css">', '<link rel="stylesheet" href="workflow-demo/styles.css">']) expectOnce(html, needle);

  html = html.replace('<!doctype html>', '<!doctype html>\n' + websiteMarker);
  html = html.replace(/\s*<link\b[^>]*rel="preload"[^>]*>/g, '');
  html = html.replace('<link rel="stylesheet" href="styles.css">', () => '<style>\n' + inlineCss(read('styles.css')) + '\n</style>');
  html = html.replace(/\s*<link rel="stylesheet" href="workflow-demo\/styles.css">/, '');
  html = html.replace('</head>', () => '<style>\n' + inlineCss(read('workflow-demo/styles.css')) + '\n</style>\n</head>');
  html = html.replace(/\s*<script src="[^"]+" defer><\/script>/g, '');
  html = html.replace(dialogInclude, () => read('workflow-demo/dialog.html').trim());
  html = html.replace(/\bsrc="([^"]+)"/g, (_, path) => 'src="' + inlineAsset(path) + '"');
  html = html.replace(/(<link rel="icon" href=")([^"]+)(")/, (_, before, path, after) => before + inlineAsset(path) + after);
  // Inline scripts do not honour defer, so initialise after the markup exists.
  // workflows.js defines byId/activeSample/renderSample used by script.js.
  const javascript = read('workflow-demo/workflows.js') + '\n' + read('script.js');
  html = html.replace('</body>', () => '<script>\n' + inlineScript(javascript) + '\n</script>\n</body>');
  const licences = ['assets/icons/LICENSE', 'assets/fonts/LICENSE'].map(read).join('\n\n');
  html = html.replace('</html>', () => '<!-- Embedded asset licences\n' + licences.replaceAll('-->', '-- >') + '\n-->\n</html>');
  assertSelfContained(html);
  return html;
}

/** Writes `html` to each target, refusing to overwrite files this build did not generate. */
export function writeGenerated(paths, html, marker) {
  let changed = 0;
  for (const path of paths) {
    const previous = existsSync(path) ? readFileSync(path, 'utf8') : null;
    if (previous === html) continue;
    if (previous !== null && !previous.includes(marker)) throw new Error('Refusing to overwrite an unrelated ' + relative(root, path));
    writeFileSync(path, html);
    changed++;
    process.stdout.write('Wrote ' + relative(root, path) + '\n');
  }
  if (!changed) process.stdout.write('Generated files are already up to date.\n');
}

function main() {
  const html = buildDocument();
  const paths = targets.map(name => resolve(root, name));
  if (process.argv.includes('--check')) {
    for (const path of paths) {
      if (!existsSync(path) || readFileSync(path, 'utf8') !== html) {
        throw new Error(relative(root, path) + ' is stale. Run: node scripts/build-preview.mjs --apply');
      }
    }
    process.stdout.write('PASS: ' + targets.join(', ') + ' are current, identical and self-contained.\n');
  } else if (process.argv.includes('--apply')) {
    writeGenerated(paths, html, '<!-- Generated self-contained');
  } else {
    process.stdout.write(html);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}

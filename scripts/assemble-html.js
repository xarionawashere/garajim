// Compose the HTML shell from explicit, repository-local view partials.
// This runs at build/test time; no fetch() or runtime HTML injection is needed in WebView.
const fs = require('fs');
const path = require('path');

const INCLUDE_PATTERN = /^[\t ]*<!--\s*@include\s+([A-Za-z0-9_./-]+)\s*-->[\t ]*$/gm;

function assembleHtml(root) {
  const projectRoot = path.resolve(root);
  const templatePath = path.join(projectRoot, 'index.html');
  let html = fs.readFileSync(templatePath, 'utf8').replace(/\r\n/g, '\n');
  const viewsRoot = path.resolve(projectRoot, 'src', 'views') + path.sep;
  const seen = new Set();
  html = html.replace(INCLUDE_PATTERN, (directive, relativePath) => {
    if (!relativePath.startsWith('src/views/') || !relativePath.endsWith('.html') || relativePath.split('/').includes('..')) {
      throw new Error('Unsupported HTML include: ' + relativePath);
    }
    const absolutePath = path.resolve(projectRoot, relativePath);
    if (!absolutePath.startsWith(viewsRoot)) throw new Error('HTML include escapes src/views: ' + relativePath);
    if (seen.has(relativePath)) throw new Error('Duplicate HTML include: ' + relativePath);
    seen.add(relativePath);
    return fs.readFileSync(absolutePath, 'utf8').replace(/\r\n/g, '\n').trimEnd() + '\n';
  });
  if (/<!--[\t ]*@include\b/.test(html)) throw new Error('Unresolved HTML include directive in index.html');
  if (seen.size === 0) throw new Error('No HTML view partials were included');
  return html;
}

module.exports = { assembleHtml };

const fs = require('fs');
const path = require('path');
const { assembleHtml } = require('../../scripts/assemble-html');

const APP_MODULES = ['core.js', 'garage.js', 'backup.js', 'drive-backup.js', 'settings.js', 'achievements.js', 'ride-dna.js', 'ride-session.js', 'navigation.js', 'journey-tools.js', 'assistant.js', 'studio.js', 'app-boot.js'];
const APP_STYLES = ['base.css', 'components.css', 'themes.css', 'premium.css', 'achievements.css', 'garage.css', 'discovery.css', 'studio.css'];
const newline = String.fromCharCode(10);

function readAppSource(root) {
  return APP_MODULES.map(name => fs.readFileSync(path.join(root, 'src', 'js', name), 'utf8')).join(newline);
}

function readAppCss(root) {
  return APP_STYLES.map(name => fs.readFileSync(path.join(root, 'src', 'css', name), 'utf8')).join(newline);
}

function readIndexWithAppSource(root) {
  let html = assembleHtml(root);
  for (const name of APP_MODULES) {
    const marker = '<script src="src/js/' + name + '"></script>';
    const modulePath = path.join(root, 'src', 'js', name);
    const moduleSource = fs.readFileSync(modulePath, 'utf8');
    if (!html.includes(marker)) throw new Error('Missing application script reference: ' + marker);
    html = html.replace(marker, '<script>' + newline + moduleSource + newline + '</script>');
  }
  return html;
}

module.exports = { readAppSource, readIndexWithAppSource, readAppCss };

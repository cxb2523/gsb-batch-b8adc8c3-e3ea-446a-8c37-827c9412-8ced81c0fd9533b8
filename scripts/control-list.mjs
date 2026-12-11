// Writes the control list as a PDF, to go out with a release: every key, what a controller
// does before anything is tied to it, every OSC address and every setting, as the app's
// own sheet has them, for this version. Run through Electron, which lays the list out by
// the page's own print rules:
//
//   npm run list:pdf            writes release/pulsr-control-list-<version>.pdf
//   npm run list:pdf -- <file>  writes <file>
import { app, BrowserWindow } from 'electron';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listMarkup } from '../src/control/list.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const given = process.argv.slice(2).find((arg) => arg.endsWith('.pdf'));
const out = path.resolve(given ?? path.join(ROOT, 'release', `pulsr-control-list-${version}.pdf`));

// The app's own list says where to send on the computer it runs on; this one cannot.
const where = 'In the desktop app, “osc in” in the options starts listening, on port 9000 unless changed. Its control list shows the port and the address to send to.';
const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>pulsr ${version} control list</title>
<style>${readFileSync(path.join(ROOT, 'src', 'styles.css'), 'utf8')}</style>
</head>
<body><section id="list">${listMarkup({ osc: true, where, version })}</section></body>
</html>`;

// Electron holds the app back until this file has run to its end, so the work waits for
// the app here rather than at the top level, where the two would wait for each other.
app.dock?.hide();
app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false, webPreferences: { javascript: false } });
  await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`);
  const pdf = await window.webContents.printToPDF({ pageSize: 'A4', margins: { top: 0.55, bottom: 0.55, left: 0.55, right: 0.55 } });
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, pdf);
  console.log(`wrote ${out}`);
  app.exit(0);
}).catch((error) => {
  console.error(error);
  app.exit(1);
});

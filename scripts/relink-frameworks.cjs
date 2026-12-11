// electron-builder's afterPack hook, for the Mac app. An npm package cannot hold symbolic
// links, so the Syphon binding's Syphon.framework arrives with `Versions/Current` and the
// top-level `Syphon`, `Headers`, `Modules` and `Resources` as plain copies of `Versions/A`.
// codesign refuses a framework laid out like that ("bundle format is ambiguous"), so this
// puts the links back in the packed app, before it is signed.

const { existsSync, readdirSync, rmSync, symlinkSync } = require('node:fs');
const path = require('node:path');

// What a framework's top level links to inside `Versions/Current`, besides its binary.
const LINKED = ['Headers', 'Modules', 'Resources'];

// Where a top-level link points, relative to the framework. A link inside a Mac app always
// uses `/`, whichever system the hook runs on.
const linkTarget = (part) => path.posix.join('Versions', 'Current', part);

function relink(framework) {
  const version = path.join(framework, 'Versions', 'A');
  if (!existsSync(version)) return;
  const binary = path.basename(framework, '.framework');
  rmSync(path.join(framework, 'Versions', 'Current'), { recursive: true, force: true });
  symlinkSync('A', path.join(framework, 'Versions', 'Current'));
  for (const part of [binary, ...LINKED]) {
    if (!existsSync(path.join(version, part))) continue;
    rmSync(path.join(framework, part), { recursive: true, force: true });
    symlinkSync(linkTarget(part), path.join(framework, part));
  }
}

exports.default = async function relinkFrameworks(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const app = `${context.packager.appInfo.productFilename}.app`;
  const scope = path.join(context.appOutDir, app, 'Contents', 'Resources', 'app.asar.unpacked', 'node_modules', '@napolab');
  if (!existsSync(scope)) return;
  for (const pkg of readdirSync(scope)) {
    const folder = path.join(scope, pkg);
    for (const name of readdirSync(folder)) if (name.endsWith('.framework')) relink(path.join(folder, name));
  }
};

// electron-builder's afterPack hook, for the Windows app. The Spout binding is built with
// Microsoft's compiler and needs its C++ runtime, which Windows does not come with: it
// arrives with other software, so a machine that has never had any installed cannot load
// the binding ("The specified module could not be found"). This puts the runtime's
// libraries beside the binding, where Windows looks first for what a library needs.

const { copyFileSync, existsSync, readdirSync } = require('node:fs');
const path = require('node:path');

// The libraries of the runtime that the binding names.
const RUNTIME = ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'];

exports.default = async function carryRuntime(context) {
  if (context.electronPlatformName !== 'win32') return;
  const scope = path.join(context.appOutDir, 'resources', 'app.asar.unpacked', 'node_modules', '@napolab');
  if (!existsSync(scope)) return;
  // The machine packing the app has the runtime installed, as 64-bit libraries here.
  const source = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');
  for (const pkg of readdirSync(scope)) {
    const folder = path.join(scope, pkg);
    if (!readdirSync(folder).some((name) => name.endsWith('.node'))) continue;
    for (const library of RUNTIME) {
      const from = path.join(source, library);
      // Better no installer than one whose output mode cannot start.
      if (!existsSync(from)) throw new Error(`the Visual C++ runtime is not on this machine: ${from} is missing`);
      copyFileSync(from, path.join(folder, library));
    }
  }
};

exports.RUNTIME = RUNTIME;

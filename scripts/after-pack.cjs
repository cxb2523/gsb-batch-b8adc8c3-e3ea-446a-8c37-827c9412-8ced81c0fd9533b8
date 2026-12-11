// electron-builder's afterPack hook: what each system's app needs done to the Syphon and
// Spout binding once it is packed. Each part does nothing on the systems it is not for.

const { default: relinkFrameworks } = require('./relink-frameworks.cjs');
const { default: carryRuntime } = require('./carry-runtime.cjs');

exports.default = async function afterPack(context) {
  await relinkFrameworks(context);
  await carryRuntime(context);
};

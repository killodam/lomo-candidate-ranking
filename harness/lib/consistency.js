'use strict';

// The full ranking produced by an adapter must start with exactly what the
// engine's own public function returned (same profiles, same order, same
// score). This is checked on every vacancy; a mismatch aborts the run, because
// it would mean the adapter no longer reproduces the engine.

function assertPrefix(label, publicItems, fullItems) {
  if (publicItems.length > fullItems.length) {
    throw new Error(`${label}: engine returned ${publicItems.length} items, full ranking has only ${fullItems.length}`);
  }
  publicItems.forEach((pub, index) => {
    const full = fullItems[index];
    const same = pub.id === full.id && pub.score === full.score &&
      (pub.raw === undefined || pub.raw === full.raw);
    if (!same) {
      throw new Error(`${label}: position ${index + 1} differs: engine ${JSON.stringify(pub)} vs full ranking ${JSON.stringify(full)}`);
    }
  });
}

module.exports = { assertPrefix };

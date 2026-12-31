// audit module: Hash-chained audit trail, no hard deletes, daily anchor, verifier, integrity report (FR-13 to FR-16, FR-22.2).
//
// This file is the module's public interface. Other modules may import
// only from here, never from this module's inner files.
export { record } from './record.js';
export { hashEntry, entryFromRow, findFirstBroken, HASH_VERSION, GENESIS_HASH } from './chain.js';
export { canonicalize } from './canonical.js';

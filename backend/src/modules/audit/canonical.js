// Canonical JSON: the exact bytes that get hashed. The verifier must rebuild
// the same bytes years later, so the rules are strict:
//   - object keys are sorted; no spaces;
//   - whole numbers only, within JavaScript's safe range (money is kobo, and
//     large amounts should be passed as strings, as pg returns bigint);
//   - bigint values become strings; dates become ISO-8601 UTC strings;
//   - undefined values inside objects are dropped (as JSON.stringify does).

export function canonicalize(value) {
  return JSON.stringify(normalize(value));
}

function normalize(value) {
  if (value === null) return null;
  if (value instanceof Date) return value.toISOString();
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return value;
    case 'bigint':
      return value.toString();
    case 'number':
      if (!Number.isSafeInteger(value)) {
        throw new TypeError(`Audit values must be whole numbers in the safe range (got ${value})`);
      }
      return value;
    case 'object': {
      if (Array.isArray(value)) return value.map((item) => normalize(item ?? null));
      const out = {};
      for (const key of Object.keys(value).sort()) {
        if (value[key] !== undefined) out[key] = normalize(value[key]);
      }
      return out;
    }
    default:
      throw new TypeError(`Audit values cannot contain a ${typeof value}`);
  }
}

// Thrown when an order is not allowed. `code` is for the screen to look up its own wording.
export class RuleError extends Error {
  constructor(code, detail = {}) { super(`${code} ${JSON.stringify(detail)}`); this.code = code; this.detail = detail; }
}
export const need = (ok, code, detail) => { if (!ok) throw new RuleError(code, detail); };

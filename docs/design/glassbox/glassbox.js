// Shared parts of the Track SG mockups: status marks and fact chips. Real ids from the surface graph's schema (sg-plan.md).
"use strict";
const GB = (() => {
  const STATUS = {
    ESTABLISHED: { words: "Established", svg: '<circle cx="6" cy="6" r="4.5" fill="var(--paper)"/>' },
    DIRECTIONAL: { words: "Directional", svg: '<circle cx="6" cy="6" r="4.5" fill="none" stroke="var(--pitch)" stroke-width="1.5"/><path d="M6 1.5a4.5 4.5 0 0 1 0 9z" fill="var(--pitch)"/>' },
    NOT_ESTABLISHED: { words: "Not established", svg: '<circle cx="6" cy="6" r="4.5" fill="none" stroke="var(--etched)" stroke-width="1.5"/>' },
    REFUTED: { words: "Refuted", svg: '<circle cx="6" cy="6" r="4.5" fill="none" stroke="var(--fault)" stroke-width="1.5"/><path d="M2.8 9.2 9.2 2.8" stroke="var(--fault)" stroke-width="1.5"/>' },
    CONVENTION: { words: "Convention", svg: '<rect x="2" y="2" width="8" height="8" rx="1" fill="var(--pulse)"/>' },
  };
  const mark = (status) => `<svg class="mark" viewBox="0 0 12 12" role="img" aria-label="${STATUS[status].words}">${STATUS[status].svg}</svg>`;
  const typeOf = (id) => id.split("::")[0];
  const TYPE_WORD = { module: "module", param: "parameter", port: "port", op: "command", finding: "finding", window: "window", labs: "LABS" };
  /** A chip for a node id. `name` is what a person reads; the id stays in the tooltip and data attribute. */
  function chip(id, name, opts = {}) {
    const type = typeOf(id);
    const lead = opts.status ? mark(opts.status) : "";
    const t = opts.hideType ? "" : `<span class="t">${TYPE_WORD[type] ?? type}</span>`;
    return `<button type="button" class="chip ${type}${opts.missing ? " missing" : ""}" data-node="${id}" title="${id}">${lead}${t}<span>${name}</span></button>`;
  }
  return { STATUS, mark, chip, typeOf };
})();

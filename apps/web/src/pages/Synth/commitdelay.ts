// One command per FINISHED edit of a number field, not one per keystroke: typing "0.75" must not leave three undo steps (0, 0.7, 0.75). Each `push` restarts the
// wait; the last value is committed once, after `ms` of quiet, or at once by `flush` (Enter, leaving the field). The timers are injected, so a test drives it.
export type CommitTimers = { set: (fn: () => void, ms: number) => unknown; clear: (handle: unknown) => void };
const real: CommitTimers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

export const COMMIT_DELAY_MS = 700;

export function createCommitDelay<T>(commit: (value: T) => void, ms = COMMIT_DELAY_MS, timers: CommitTimers = real) {
  let handle: unknown;
  let pending: { value: T } | undefined;
  const run = () => {
    handle = undefined;
    const p = pending;
    pending = undefined;
    if (p !== undefined) commit(p.value);
  };
  return {
    /** A new value while the user is typing. */
    push(value: T) {
      pending = { value };
      if (handle !== undefined) timers.clear(handle);
      handle = timers.set(run, ms);
    },
    /** The edit is finished (Enter, the field loses focus): commit now. */
    flush() {
      if (handle !== undefined) timers.clear(handle);
      run();
    },
    /** Throw the pending value away. */
    cancel() {
      if (handle !== undefined) timers.clear(handle);
      handle = undefined;
      pending = undefined;
    },
    get waiting() {
      return pending !== undefined;
    },
  };
}

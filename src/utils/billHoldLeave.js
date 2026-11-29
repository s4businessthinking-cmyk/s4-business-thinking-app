/** Promise bridge for Hold / Discard / Stay when leaving a dirty bill form. */

let pending = null;
const listeners = new Set();

export function subscribeBillHoldAsk(fn) {
  listeners.add(fn);
  if (pending) fn(pending);
  return () => listeners.delete(fn);
}

/**
 * @param {{ lang?: string, kind?: "purchase"|"sales"|"quotation"|"delivery"|"salesOrder" }} opts
 * @returns {Promise<"hold"|"discard"|"stay">}
 */
export function askBillHoldLeave({ lang = "en", kind = "sales" } = {}) {
  return new Promise((resolve) => {
    if (pending) {
      pending.resolve("stay");
      pending = null;
    }
    pending = { lang, kind, resolve };
    listeners.forEach((fn) => fn(pending));
  });
}

export function answerBillHoldLeave(choice) {
  if (!pending) return;
  const { resolve } = pending;
  pending = null;
  listeners.forEach((fn) => fn(null));
  resolve(choice === "hold" || choice === "discard" ? choice : "stay");
}

/** leave() may return boolean or Promise<boolean>. */
export function afterLeaveGuard(leaveResult, onOk) {
  if (leaveResult && typeof leaveResult.then === "function") {
    leaveResult.then((ok) => { if (ok) onOk(); });
    return;
  }
  if (leaveResult) onOk();
}

/** @param {(() => boolean|Promise<boolean>)|null|undefined} leaveFn */
export function runBillLeaveGuard(leaveFn, onOk) {
  if (!leaveFn) {
    onOk();
    return;
  }
  afterLeaveGuard(leaveFn(), onOk);
}

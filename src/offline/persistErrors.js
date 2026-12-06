// Pure helpers so persist failures can be classified in node tests (no IndexedDB).

export function classifyPersistError(error) {
  const name = String(error?.name || "");
  const message = String(error?.message || error || "");
  const code = String(error?.code || "");
  if (
    name === "QuotaExceededError" ||
    code === "22" ||
    /quota|storage.*(full|exceed)/i.test(message)
  ) {
    return {
      code: "PERSIST_QUOTA",
      message:
        "Device storage is full. Free space, then save again. Unsynced work may be lost if the app is closed.",
    };
  }
  if (/blocked|timed out|IndexedDB/i.test(message) || name === "InvalidStateError") {
    return {
      code: "PERSIST_UNAVAILABLE",
      message: "Local database is unavailable. Close other tabs using S4 and try again.",
    };
  }
  return {
    code: "PERSIST_FAILED",
    message: message || "Could not save offline data to this device.",
  };
}

export function wrapPersistError(error) {
  const info = classifyPersistError(error);
  const err = new Error(info.message);
  err.code = info.code;
  err.cause = error;
  return err;
}

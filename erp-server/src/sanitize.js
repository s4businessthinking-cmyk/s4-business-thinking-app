const SENSITIVE_USER_FIELDS = ["ownerPin"];

// What a non-owner member may see of a teammate: enough for salesman / assignee pickers,
// never the permission profile, defaults or any other settings.
const TEAM_DIRECTORY_FIELDS = ["uid", "shopId", "role", "status", "isDeleted", "disabled", "active", "personName", "name", "displayName", "email", "username"];

export function redactUserDocData(data, viewerUid, docUid, viewerIsOwner = false) {
  if (!data || typeof data !== "object") return data;
  if (viewerUid && docUid && viewerUid === docUid) return data;
  if (!viewerIsOwner) {
    const out = {};
    for (const key of TEAM_DIRECTORY_FIELDS) if (key in data) out[key] = data[key];
    return out;
  }
  const out = { ...data };
  for (const key of SENSITIVE_USER_FIELDS) delete out[key];
  return out;
}

export const STAGES = [
  { id: "inquiry", label: "Inquiry" },
  { id: "qualified", label: "Qualified" },
  { id: "demo", label: "Demo" },
  { id: "proposal", label: "Proposal" },
  { id: "won", label: "Won" },
  { id: "lost", label: "Lost" },
];

export const PAYMENTS = [
  { id: "unpaid", label: "Unpaid" },
  { id: "partial", label: "Partial" },
  { id: "paid", label: "Paid" },
  { id: "waived", label: "Waived" },
];

export const PLANS = [
  { id: "UNDECIDED", label: "Undecided" },
  { id: "MONTHLY", label: "Monthly (30d)" },
  { id: "YEARLY", label: "Yearly (365d)" },
  { id: "CUSTOM", label: "Custom days" },
  { id: "LIFETIME", label: "Lifetime" },
];

export function stageLabel(id) {
  return STAGES.find((s) => s.id === id)?.label || id || "—";
}

export function paymentLabel(id) {
  return PAYMENTS.find((s) => s.id === id)?.label || id || "—";
}

export function formatAed(value) {
  if (value == null || value === "") return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return new Intl.NumberFormat("en-AE", {
    style: "currency",
    currency: "AED",
    maximumFractionDigits: 0,
  }).format(n);
}

export function formatShortDate(iso) {
  if (!iso) return "—";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(t));
}

export function formatDaysLeft(lead) {
  if (!lead) return "—";
  if (lead.licenseStatus === "suspended") return "Suspended";
  if (lead.licenseStatus === "revoked") return "Revoked";
  if (lead.licenseStatus === "expired" && !(lead.daysRemaining < 0)) return "Expired today";
  if (lead.licenseStatus === "lifetime" || (lead.planInterest === "LIFETIME" && (lead.licenseKey || lead.licenseId))) {
    return "Lifetime";
  }
  if (lead.licenseStatus === "trial") {
    if (lead.daysRemaining == null) return "Trial";
    if (lead.daysRemaining < 0) return `Trial ended`;
    return `Trial ${lead.daysRemaining}d`;
  }
  if (lead.licenseStatus === "trial_expired") return "Trial ended";
  if (lead.daysRemaining == null) {
    if (lead.licenseKey || lead.licenseId || (lead.devices || []).length) return "—";
    return "No license";
  }
  if (lead.daysRemaining < 0) return `Expired ${Math.abs(lead.daysRemaining)}d`;
  return `${lead.daysRemaining}d left`;
}

export function formatPlanGiven(lead) {
  if (!lead) return "—";
  if (lead.planInterest === "LIFETIME" || lead.licenseStatus === "lifetime") return "Lifetime";
  if (lead.planTermDays != null) return `${lead.planTermDays}d plan`;
  if (lead.planInterest === "YEARLY") return "365d plan";
  if (lead.planInterest === "MONTHLY") return "30d plan";
  if (lead.licenseStatus === "trial") return "15d trial";
  return "—";
}

export function formatLicenseRef(lead) {
  if (!lead) return "—";
  if (lead.licenseKey) return `${String(lead.licenseKey).slice(0, 18)}…`;
  if (lead.licenseId) return String(lead.licenseId).slice(0, 22);
  return "—";
}

export function formatDevices(lead) {
  if (!lead) return "—";
  const active = Number(lead.activeDeviceCount);
  if (Number.isFinite(active) && active > 0) {
    return `${active} device${active === 1 ? "" : "s"}`;
  }
  const max = Number(lead.maxDevices);
  if (Number.isFinite(max) && max > 0) return `0 devices`;
  return "—";
}

export function emptyLead() {
  return {
    companyName: "",
    contactName: "",
    phone: "",
    email: "",
    stage: "inquiry",
    paymentStatus: "unpaid",
    planInterest: "UNDECIDED",
    amountAed: "",
    nextFollowUpAt: "",
    notes: "",
    shopId: "",
    licenseId: "",
    licenseKey: "",
    licenseExpiresAt: "",
    licenseIssuedAt: "",
    deviceId: "",
    deviceFingerprint: "",
    maxDevices: "",
    source: "",
  };
}

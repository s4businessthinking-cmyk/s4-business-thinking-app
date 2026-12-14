import nodemailer from "nodemailer";

/** Returns `sendMail({ to, subject, text, html })`, or null when SMTP is not configured. */
export function createMailer(cfg) {
  if (typeof cfg.sendMail === "function") return cfg.sendMail;
  const smtp = cfg.smtp || {};
  if (!smtp.host) return null;
  // Local Postfix / relay: SMTP_NO_AUTH=1 (or empty user+pass with host set).
  const noAuth = smtp.noAuth === true || (!smtp.user && !smtp.pass);
  if (!noAuth && (!smtp.user || !smtp.pass)) return null;
  const transport = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: Number(smtp.port) === 465,
    ...(noAuth ? { tls: { rejectUnauthorized: false } } : { auth: { user: smtp.user, pass: smtp.pass } }),
  });
  const from = senderOf(smtp.from || smtp.user || "noreply@localhost");
  return (message) => transport.sendMail({ from, ...message });
}

const BRAND = "S4 Business Thinking";

/** A bare address gets the brand as display name; "Name <addr>" in SMTP_FROM is kept as written. */
export function senderOf(from) {
  const value = String(from || "").trim();
  return value.includes("<") ? value : { name: BRAND, address: value };
}

const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/**
 * A code mail in English and Bangla, as text and HTML. No links and no images: nothing for a spam filter to
 * follow. The code leads the subject so it shows in the notification.
 */
export function codeMail({ code, what, lines }) {
  const text = [
    `${what.en}: ${code}`,
    "",
    ...lines.en,
    "",
    `${what.bn}: ${code}`,
    ...lines.bn,
    "",
    BRAND,
  ].join("\n");
  const para = (items) => items.map((line) => `<p style="margin:0 0 8px">${escapeHtml(line)}</p>`).join("");
  const codeBox = `<p style="margin:12px 0;font-size:28px;font-weight:700;letter-spacing:4px">${escapeHtml(code)}</p>`;
  const html = [
    '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#111;max-width:480px">',
    `<p style="margin:0 0 4px">${escapeHtml(what.en)}</p>`,
    codeBox,
    para(lines.en),
    '<hr style="border:0;border-top:1px solid #ddd;margin:16px 0">',
    `<p style="margin:0 0 4px">${escapeHtml(what.bn)}</p>`,
    codeBox,
    para(lines.bn),
    `<p style="margin:16px 0 0;color:#666;font-size:13px">${BRAND}</p>`,
    "</div>",
  ].join("");
  return { subject: `${code} - ${BRAND} ${what.subject}`, text, html };
}

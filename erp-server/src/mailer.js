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
  const from = smtp.from || smtp.user || "noreply@localhost";
  return (message) => transport.sendMail({ from, ...message });
}

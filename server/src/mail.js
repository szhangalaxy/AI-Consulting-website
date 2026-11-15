import nodemailer from 'nodemailer';

/** Creates the SMTP transport. `overrides` exists for tests (e.g. a local sink without TLS). */
export function createMailTransport(smtp, overrides = {}) {
  return nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    // On 587/25 refuse to send credentials or briefs unless STARTTLS succeeds.
    requireTLS: !smtp.secure && smtp.requireTLS,
    auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    ...overrides
  });
}

/** One-line summary of a nodemailer error, including the SMTP server's reply (e.g. "EAUTH 535 5.7.8 Authentication failed"). Never includes credentials. */
export function describeMailError(error) {
  const reply = typeof error.response === 'string' ? error.response.split('\n')[0].slice(0, 200) : '';
  return [error.code ?? error.name ?? 'error', reply || error.message].filter(Boolean).join(' ').trim();
}

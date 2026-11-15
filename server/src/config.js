import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

const int = (value, fallback) => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};
const bool = value => /^(1|true|yes|on)$/i.test(value ?? '');
const list = value => (value ?? '').split(',').map(item => item.trim()).filter(Boolean);

/** Reads server settings from environment variables. See .env.example. */
export function loadConfig(env = process.env) {
  const smtpPort = int(env.SMTP_PORT, 587);
  const smtp = {
    host: env.SMTP_HOST?.trim() || '',
    port: smtpPort,
    // Port 465 uses implicit TLS; 587/25 upgrade with STARTTLS.
    secure: env.SMTP_SECURE ? bool(env.SMTP_SECURE) : smtpPort === 465,
    // Only disable for a trusted relay on the same machine/network.
    requireTLS: env.SMTP_REQUIRE_TLS ? bool(env.SMTP_REQUIRE_TLS) : true,
    user: env.SMTP_USER?.trim() || '',
    pass: env.SMTP_PASS || '',
    from: env.SMTP_FROM?.trim() || env.SMTP_USER?.trim() || '',
    to: env.ENQUIRY_TO?.trim() || ''
  };
  return {
    host: env.HOST || '0.0.0.0',
    port: int(env.PORT, 8080),
    siteFile: resolve(env.SITE_FILE || resolve(repoRoot, 'index.html')),
    trustProxy: bool(env.TRUST_PROXY),
    allowedOrigins: list(env.ALLOWED_ORIGINS),
    rateLimit: {
      perIp: int(env.RATE_LIMIT_PER_IP, 5),
      windowMs: int(env.RATE_LIMIT_WINDOW_MINUTES, 15) * 60_000,
      globalPerHour: int(env.RATE_LIMIT_GLOBAL_PER_HOUR, 30)
    },
    smtp,
    mailConfigured: Boolean(smtp.host && smtp.from && smtp.to)
  };
}

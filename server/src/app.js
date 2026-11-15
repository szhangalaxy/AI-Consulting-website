import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { validateEnquiry, buildMessage } from './enquiry.js';
import { createRateLimiter } from './rate-limit.js';
import { describeMailError } from './mail.js';

const MAX_BODY_BYTES = 16 * 1024;

/** Loads the generated, self-contained page and precomputes what serving it needs. */
export function loadSite(file) {
  const html = readFileSync(file);
  const text = html.toString('utf8');
  // Hash every inline <script> so the CSP can forbid all other script.
  const scriptHashes = [...text.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map(([, body]) => `'sha256-${createHash('sha256').update(body).digest('base64')}'`);
  const csp = [
    "default-src 'none'",
    `script-src ${scriptHashes.join(' ') || "'none'"}`,
    "style-src 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src data:",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join('; ');
  return { html, gzip: gzipSync(html, { level: 9 }), etag: `"${createHash('sha1').update(html).digest('hex')}"`, csp };
}

const baseHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()'
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...baseHeaders, ...headers });
  res.end(body);
}
const json = (res, status, data) => send(res, status, JSON.stringify(data), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });

function readBody(req) {
  return new Promise((resolve, reject) => {
    const tooLarge = () => Object.assign(new Error('Body too large'), { status: 413 });
    if (Number(req.headers['content-length']) > MAX_BODY_BYTES) {
      req.resume(); // Discard the body so the 413 response can still be delivered.
      return reject(tooLarge());
    }
    let chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) chunks = null; // Keep draining; server.requestTimeout bounds slow senders.
      else chunks?.push(chunk);
    });
    req.on('end', () => chunks ? resolve(Buffer.concat(chunks).toString('utf8')) : reject(tooLarge()));
    req.on('error', reject);
  });
}

/**
 * Creates the request handler.
 * @param {object} options
 * @param {ReturnType<import('./config.js').loadConfig>} options.config
 * @param {{ sendMail(message: object): Promise<unknown> } | null} options.transport nodemailer transport, or null when SMTP is not configured
 * @param {ReturnType<typeof loadSite>} options.site
 * @param {(line: string) => void} [options.log]
 */
export function createHandler({ config, transport, site, log = line => console.log(line) }) {
  const allow = createRateLimiter(config.rateLimit);

  const clientIp = req => {
    if (config.trustProxy) {
      const forwarded = req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for']?.split(',')[0];
      if (forwarded) return forwarded.trim();
    }
    return req.socket.remoteAddress ?? 'unknown';
  };

  const originAllowed = req => {
    const origin = req.headers.origin;
    if (!origin) return true; // Non-browser client. The JSON content-type requirement still blocks plain cross-site form posts.
    if (config.allowedOrigins.includes(origin)) return true;
    let host;
    try { host = new URL(origin).host; } catch { return false; }
    const hosts = [req.headers.host, config.trustProxy ? req.headers['x-forwarded-host'] : undefined];
    return hosts.some(value => value && value.split(',')[0].trim() === host);
  };

  function servePage(req, res) {
    const headers = {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Content-Security-Policy': site.csp,
      ETag: site.etag,
      Vary: 'Accept-Encoding'
    };
    if (req.headers['if-none-match'] === site.etag) return send(res, 304, undefined, headers);
    const gzip = /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
    const body = gzip ? site.gzip : site.html;
    Object.assign(headers, { 'Content-Length': body.length }, gzip ? { 'Content-Encoding': 'gzip' } : {});
    send(res, 200, req.method === 'HEAD' ? undefined : body, headers);
  }

  async function handleEnquiry(req, res) {
    if (!originAllowed(req)) return json(res, 403, { error: 'This form can only be sent from the Noviqa website.' });
    if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) return json(res, 415, { error: 'Unsupported content type.' });
    if (!transport) return json(res, 503, { error: 'Email delivery is not configured.' });
    let body;
    try {
      body = JSON.parse(await readBody(req));
    } catch (error) {
      return json(res, error.status ?? 400, { error: error.status === 413 ? 'Your brief is too long.' : 'Please complete the form and try again.' });
    }
    const result = validateEnquiry(body);
    if (!result.ok) return json(res, 400, { error: result.error });
    if (!allow(clientIp(req))) {
      log('enquiry rate-limited');
      return json(res, 429, { error: 'Too many briefs. Please try again later.' });
    }
    if (result.spam) {
      log('enquiry dropped: honeypot');
      return json(res, 200, { ok: true });
    }
    try {
      const info = await transport.sendMail(buildMessage(result.enquiry, config.smtp));
      // The message ID and the relay's reply let a send be traced in the provider's logs.
      log(['enquiry sent', info?.messageId, info?.response?.split('\n')[0]].filter(Boolean).join(' '));
      return json(res, 200, { ok: true });
    } catch (error) {
      // Log the failure class only; never log visitor content.
      log(`enquiry failed: ${describeMailError(error)}`);
      return json(res, 502, { error: 'We couldn’t send your brief just now.' });
    }
  }

  return async function handler(req, res) {
    const { pathname } = new URL(req.url, 'http://localhost');
    try {
      if (pathname === '/api/enquiry') {
        if (req.method !== 'POST') return send(res, 405, 'Method not allowed', { Allow: 'POST' });
        return await handleEnquiry(req, res);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
      if (pathname === '/' || pathname === '/index.html') return servePage(req, res);
      // Legacy aliases of the same page.
      if (pathname === '/preview.html' || pathname === '/workflow-demo.html') return send(res, 301, undefined, { Location: '/' });
      if (pathname === '/healthz') return json(res, 200, { ok: true, mail: Boolean(transport) });
      if (pathname === '/robots.txt') return send(res, 200, 'User-agent: *\nAllow: /\n', { 'Content-Type': 'text/plain; charset=utf-8' });
      return send(res, 404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8' });
    } catch (error) {
      log(`request error: ${error.message}`);
      if (!res.headersSent) send(res, 500, 'Server error', { 'Content-Type': 'text/plain; charset=utf-8' });
    }
  };
}

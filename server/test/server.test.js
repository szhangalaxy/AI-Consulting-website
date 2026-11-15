import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { loadConfig } from '../src/config.js';
import { createHandler, loadSite } from '../src/app.js';
import { validateEnquiry, buildMessage, emailPattern } from '../src/enquiry.js';
import { readFileSync } from 'node:fs';
import { createRateLimiter } from '../src/rate-limit.js';
import { createMailTransport } from '../src/mail.js';

const env = { SMTP_HOST: 'smtp.example.test', SMTP_USER: 'website@example.test', SMTP_PASS: 'x', ENQUIRY_TO: 'inbox@example.test' };
const valid = { name: 'Sample Person', email: 'person@example.com', task: 'We retype enquiries.', tools: 'Inbox', goal: '', website: '' };

async function start({ transport = { sent: [], async sendMail(message) { this.sent.push(message); } }, extraEnv = {} } = {}) {
  const config = loadConfig({ ...env, ...extraEnv });
  const logs = [];
  const server = createServer(createHandler({ config, transport, site: loadSite(config.siteFile), log: line => logs.push(line) }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (body, headers = {}) => fetch(base + '/api/enquiry', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { base, post, transport, logs, close: () => new Promise(resolve => server.close(resolve)) };
}

test('serves the generated page with a CSP that allows only its own inline script', async t => {
  const app = await start();
  t.after(app.close);
  const response = await fetch(app.base + '/', { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Noviqa/);
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const hash = createHash('sha256').update(script).digest('base64');
  const csp = response.headers.get('content-security-policy');
  assert(csp.includes(`'sha256-${hash}'`));
  assert(csp.includes("connect-src 'self'"));
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  const etag = response.headers.get('etag');
  assert.equal((await fetch(app.base + '/', { headers: { 'If-None-Match': etag } })).status, 304);
  assert.equal((await fetch(app.base + '/preview.html', { redirect: 'manual' })).status, 301);
  assert.equal((await fetch(app.base + '/../package.json')).status, 404);
  assert.deepEqual(await (await fetch(app.base + '/healthz')).json(), { ok: true, mail: true });
});

test('gzip body decodes to the page', async t => {
  const site = loadSite(loadConfig(env).siteFile);
  assert.equal(gunzipSync(site.gzip).toString(), site.html.toString());
  assert(site.gzip.length < site.html.length);
});

test('forwards a valid brief with the visitor as Reply-To', async t => {
  const app = await start();
  t.after(app.close);
  const response = await app.post(valid);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  const [message] = app.transport.sent;
  assert.equal(message.to, 'inbox@example.test');
  assert.equal(message.from, 'website@example.test');
  assert.deepEqual(message.replyTo, { name: 'Sample Person', address: 'person@example.com' });
  assert.match(message.text, /We retype enquiries\./);
  assert.equal(message.html, undefined);
  assert.deepEqual(app.logs, ['enquiry sent']);
});

test('rejects invalid input, wrong content type, foreign origins and oversized bodies', async t => {
  const app = await start();
  t.after(app.close);
  assert.equal((await app.post({ ...valid, email: 'nope' })).status, 400);
  assert.equal((await app.post({ ...valid, task: '   ' })).status, 400);
  assert.equal((await app.post({ ...valid, name: ['x'] })).status, 400);
  assert.equal((await app.post('not json')).status, 400);
  assert.equal((await app.post(valid, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await app.post(valid, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await app.post(valid, { Origin: app.base })).status, 200);
  assert.equal((await app.post({ ...valid, task: 'x'.repeat(20_000) })).status, 413);
  assert.equal((await fetch(app.base + '/api/enquiry')).status, 405);
  assert.equal(app.transport.sent.length, 1);
});

test('honeypot submissions look successful but are not sent', async t => {
  const app = await start();
  t.after(app.close);
  assert.equal((await app.post({ ...valid, website: 'http://spam.example' })).status, 200);
  assert.equal(app.transport.sent.length, 0);
});

test('rate limits per client and reports SMTP failures without leaking content', async t => {
  const failing = { async sendMail() { throw Object.assign(new Error('auth'), { code: 'EAUTH', responseCode: 535, response: '535 5.7.8 Authentication failed' }); } };
  const app = await start({ transport: failing, extraEnv: { RATE_LIMIT_PER_IP: '2' } });
  t.after(app.close);
  assert.equal((await app.post(valid)).status, 502);
  assert.equal((await app.post(valid)).status, 502);
  assert.equal((await app.post(valid)).status, 429);
  assert(app.logs.every(line => !line.includes('retype')));
  assert.equal(app.logs[0], 'enquiry failed: EAUTH 535 5.7.8 Authentication failed');
});

test('returns 503 when SMTP is not configured', async t => {
  const app = await start({ transport: null });
  t.after(app.close);
  assert.equal((await app.post(valid)).status, 503);
});

test('validation strips control characters and keeps names single-line', () => {
  const result = validateEnquiry({ ...valid, name: 'Ann\r\nBcc: x@example.com', task: 'line 1\r\nline 2\u0007' });
  assert(result.ok);
  assert.equal(result.enquiry.name, 'Ann  Bcc: x@example.com');
  assert.equal(result.enquiry.task, 'line 1\nline 2');
  assert.equal(buildMessage(result.enquiry, { from: 'a@x.test', to: 'b@x.test' }).subject, 'Website enquiry: Ann  Bcc: x@example.com');
});

test('rate limiter has a global ceiling across clients', () => {
  let now = 0;
  const allow = createRateLimiter({ perIp: 5, windowMs: 60_000, globalPerHour: 3 }, () => now);
  assert.deepEqual(['a', 'b', 'c', 'd'].map(allow), [true, true, true, false]);
  now = 3_600_001;
  assert.equal(allow('d'), true);
});

// Minimal SMTP server that records one message, to prove the real nodemailer path works end to end.
function smtpSink() {
  const messages = [];
  const server = createTcpServer(socket => {
    let data = null;
    const reply = line => socket.write(line + '\r\n');
    reply('220 sink ESMTP');
    let buffer = '';
    socket.on('data', chunk => {
      buffer += chunk.toString();
      let index;
      while ((index = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        if (data !== null) {
          if (line === '.') { messages.push(data.join('\n')); data = null; reply('250 queued'); } else data.push(line);
        } else if (/^EHLO/i.test(line)) reply('250 sink');
        else if (/^DATA/i.test(line)) { data = []; reply('354 go'); }
        else if (/^QUIT/i.test(line)) { reply('221 bye'); socket.end(); }
        else reply('250 ok');
      }
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ port: server.address().port, messages, close: () => server.close() })));
}

test('delivers through a real SMTP conversation', async t => {
  const sink = await smtpSink();
  t.after(sink.close);
  const config = loadConfig({ SMTP_HOST: '127.0.0.1', SMTP_PORT: String(sink.port), SMTP_FROM: '"Noviqa website" <website@example.test>', ENQUIRY_TO: 'inbox@example.test' });
  const transport = createMailTransport(config.smtp, { requireTLS: false, ignoreTLS: true });
  const app = await start({ transport });
  t.after(app.close);
  assert.equal((await app.post(valid)).status, 200);
  const [raw] = sink.messages;
  assert.match(raw, /^Reply-To: Sample Person <person@example\.com>$/m);
  assert.match(raw, /^To: inbox@example\.test$/m);
  assert.match(raw, /We retype enquiries\./);
});

test('browser and server use the same email rule', () => {
  const script = readFileSync(new URL('../../script.js', import.meta.url), 'utf8');
  assert(script.includes('const emailPattern = /' + emailPattern.source + '/;'), 'script.js emailPattern differs from the server');
  for (const good of ['person@example.com', 'first.last+tag@sub.example.com.au']) assert(validateEnquiry({ ...valid, email: good }).ok, good);
  for (const bad of ['person', 'person@example', 'a@b.c', 'a b@example.com', 'a@@example.com', '.a@example.com', 'a.@example.com', 'a..b@example.com', 'a@.example.com', 'a@example..com', 'a@example.com.']) assert(!validateEnquiry({ ...valid, email: bad }).ok, bad);
});

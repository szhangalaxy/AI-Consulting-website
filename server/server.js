import { createServer } from 'node:http';
import { loadConfig } from './src/config.js';
import { createHandler, loadSite } from './src/app.js';
import { createMailTransport, describeMailError } from './src/mail.js';

const config = loadConfig();
const site = loadSite(config.siteFile);

let transport = null;
if (config.mailConfigured) {
  transport = createMailTransport(config.smtp);
  transport.verify()
    .then(() => console.log(`SMTP ready: ${config.smtp.host}:${config.smtp.port}`))
    .catch(error => console.warn(`SMTP check failed (${describeMailError(error)}). Enquiries will fail until this is fixed.`));
} else {
  console.warn('SMTP is not configured (SMTP_HOST, SMTP_FROM/SMTP_USER and ENQUIRY_TO). The contact form will fall back to copy-the-brief.');
}

const server = createServer(createHandler({ config, transport, site }));
server.requestTimeout = 30_000;
server.headersTimeout = 15_000;
server.listen(config.port, config.host, () => console.log(`Noviqa website listening on http://${config.host}:${config.port}`));

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5_000).unref();
  });
}

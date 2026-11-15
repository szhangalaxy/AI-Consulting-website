# Noviqa website

Landing page for Noviqa, an AI auditing, consulting and implementation business serving SMEs, plus a small Node server that serves the page and emails contact briefs to the company inbox.

The page is a single self-contained HTML file: styles, scripts, fonts, icons and images are embedded, so `index.html` opens correctly on its own. The selected Converge identity is applied. Messaging is geographically neutral.

Agent instructions (Codex and Claude Code) are in [AGENTS.md](AGENTS.md); `CLAUDE.md` imports it.

## Quick start

| Goal | Command |
|---|---|
| View the page only | Open `index.html` in a browser. The contact form prepares a brief to copy (it can’t send from a file). |
| Run with email sending | `cp .env.example .env`, fill in SMTP details, then `cd server && npm install && npm run dev`. Open http://localhost:8080. |
| Run in Docker | `cp .env.example .env`, fill it in, then `docker compose up -d --build`. Open http://localhost:8080. |

## Editing the page

Edit the sources, never the generated HTML:

- `app.html`: page template (the workflow dialog is included from `workflow-demo/dialog.html`).
- `styles.css`, `script.js`: page styles and shared behaviour (navigation, dialogs, contact form, policies).
- `workflow-demo/`: the interactive workflow explorer (fictional data, deterministic outputs).
- `assets/`: fonts, icons, brand and illustration. Provenance and licences are in `assets/README.md`.

Then rebuild and test:

```sh
node scripts/build-preview.mjs --apply           # index.html, preview.html, workflow-demo.html
node scripts/build-logo-comparison.mjs --apply   # logo-comparison.html
node --test scripts/build-preview.test.mjs scripts/build-workflow-demo.test.mjs scripts/build-logo-comparison.test.mjs
```

`preview.html` and `workflow-demo.html` are byte-identical aliases of `index.html` kept for older links. `logo-comparison.html` compares the Current and Converge identities. `archive/` holds a frozen copy of the earlier simpler site.

### Browser checks (optional, development only)

```sh
cd scripts && npm install && npx playwright install chromium && cd ..
node scripts/check-preview.cjs
node scripts/check-workflow-demo.cjs index.html
node scripts/check-polish.cjs        # also: check-brand, check-release, check-approach, check-logo-comparison
```

They load `index.html` offline in an isolated document and exercise the demos, dialogs and contact fallback at desktop and mobile sizes. Screenshots go to `.qa-evidence/`. On a minimal Linux/WSL install Chromium may need system libraries: `sudo npx playwright install-deps chromium`. Set `CHROMIUM_PATH` to use an existing browser.

## Contact form and email

The contact dialog asks for name, email and a short description of the task. When the page is served by the Node server it posts to `/api/enquiry`, which:

- validates the fields and silently drops submissions that fill a hidden honeypot field;
- limits each visitor to 5 briefs per 15 minutes and the whole site to 30 per hour (configurable);
- emails a plain-text brief from `SMTP_FROM` to `ENQUIRY_TO`, with the visitor as Reply-To, so replying goes straight to them;
- requires TLS to the SMTP server and logs only success/failure, never message content.

If the server is unreachable, SMTP is not configured or sending fails, the visitor gets the brief to copy and is asked to email `info@noviqa.com.au`.

SMTP settings are in `.env` (see `.env.example`). Typical values:

| Provider | `SMTP_HOST` | `SMTP_PORT` | Notes |
|---|---|---|---|
| Microsoft 365 | `smtp.office365.com` | 587 | SMTP AUTH must be enabled for the mailbox. |
| Google Workspace | `smtp.gmail.com` | 587 | Use an app password (requires 2-step verification). |
| Other hosts | from your provider | 587 or 465 | 465 enables implicit TLS automatically. |

`SMTP_FROM` must be an address the account may send as, ideally on `noviqa.com.au` with SPF/DKIM set up so enquiries don’t land in spam. Send a test brief after configuring.

## Hosting with Docker

`docker compose up -d --build` builds a small `node:26-alpine` (Node 26 LTS) image containing the server and the generated `index.html`, runs it as a non-root, read-only container and publishes it on `127.0.0.1:8080` only. Rebuild the image after regenerating `index.html`.

### Making it public without port forwarding

You are right that you don’t need to open router ports. A **Cloudflare Tunnel** makes an outbound connection from your laptop to Cloudflare, and Cloudflare serves your domain over HTTPS through it. Nothing on your network accepts inbound connections, and your home IP stays hidden.

1. **Try it (no account):** `docker compose --profile quick-tunnel up -d`, then `docker compose logs quick-tunnel` and look for a `https://….trycloudflare.com` URL. The URL changes on every start; use it for testing only.
2. **Your domain:**
   1. Add `noviqa.com.au` to a free Cloudflare account and switch the domain’s nameservers to Cloudflare at your registrar.
   2. In Cloudflare Zero Trust, go to Networks › Tunnels › Create a tunnel (Cloudflared). Copy the token.
   3. Add a public hostname: `noviqa.com.au` (and `www` if wanted) → service `HTTP`, URL `web:8080`.
   4. Put the token in `.env` as `CLOUDFLARE_TUNNEL_TOKEN=…` and run `docker compose --profile tunnel up -d`.

Tailscale Funnel is an alternative that also avoids port forwarding, but it serves a `*.ts.net` name rather than your own domain.

Things to know when hosting on a laptop:

- The site is only up while the laptop is on, awake and running Docker. Disable sleep or expect downtime. Containers restart automatically when Docker starts.
- On Windows/WSL, install Docker Desktop and enable WSL integration for your distro (Settings › Resources › WSL integration). `docker` is currently not available in this WSL distro.
- Some home ISPs block outbound SMTP on port 25. Ports 587/465 normally work.
- For a business site, a small VPS or a static host plus a serverless function is more reliable. This compose file runs unchanged on any Linux VPS.

## Before launch

1. Configure SMTP and send test briefs to the business inbox, including a reply to the visitor.
2. Publish a reviewed privacy policy and terms. The in-page notices are interim and now describe that briefs are emailed to the team.
3. Produce final vector logo masters and complete trademark/similarity checks for Converge.
4. Confirm service descriptions and support commitments with the founders. Founder details are needed before an About biography.
5. Add a social preview image, sitemap and search metadata for the final domain.
6. Test accessibility, mobile layouts and the full enquiry journey on the live host.

## Research behind the examples (15 October 2026)

These sources informed the choice of workflow patterns, not claims of our experience or results:

- Morningside, Asmuss case study: enquiry handling, CRM administration, workflow mapping, and prioritisation. Its savings are roadmap projections, not evidence of our own results: https://www.morningside.ai/case-study/building-new-zealands-first-ai-enabled-industrial-distributor
- Morningside, service process: discovery, implementation, and adoption: https://www.morningside.ai/services
- Neurastruct: document/quote processing, human review, and clearly scoped engagements. Its product, prices, timings, hosting, and ownership promises have not been adopted: https://neurastruct.com.au/
- Microsoft, document extraction: https://learn.microsoft.com/ai-builder/form-processing-model-in-flow
- Microsoft, approval workflows: https://learn.microsoft.com/en-us/power-automate/modern-approvals

The workflow examples use fictional inputs and deterministic, pre-written outputs. They do not call AI, send messages, post invoices or connect to accounts.

AI auditing and consulting are paid, standalone engagements. Implementation is a separate paid engagement. Scope, deliverables and fees are agreed before either begins; an audit does not oblige the client to purchase a build. No specific prices, durations or savings are promised.

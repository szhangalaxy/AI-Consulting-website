// Shared Playwright setup for the browser checks. Playwright is a development
// tool only; it is not a website dependency. Resolution order:
//   CHROMIUM_PATH env var > /usr/bin/chromium (Codex cloud image) > Playwright's bundled Chromium.
const fs = require('node:fs');
const path = require('node:path');

function loadPlaywright() {
  try {
    return require('playwright');
  } catch {
    console.error('Playwright is not installed. Run `npm install` in scripts/ (see scripts/package.json), or set NODE_PATH to a global install.');
    process.exit(2);
  }
}

exports.launch = (options = {}) => {
  const { chromium } = loadPlaywright();
  const executablePath = process.env.CHROMIUM_PATH || (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  return chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'], ...options });
};

// Screenshots and JSON results go to .qa-evidence/ (git-ignored) unless QA_EVIDENCE_DIR is set.
exports.evidenceDir = (...parts) => path.resolve(process.env.QA_EVIDENCE_DIR || path.resolve(__dirname, '..', '..', '.qa-evidence'), ...parts);

// Fills the required contact fields so brief submission can be exercised.
exports.fillContact = async page => {
  await page.locator('#brief-name').fill('Sample Person');
  await page.locator('#brief-email').fill('person@example.com');
};

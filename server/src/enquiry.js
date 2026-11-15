// Validation and email formatting for workflow briefs submitted from the contact dialog.

const limits = { name: 120, email: 254, task: 2000, tools: 300, goal: 500 };
const required = ['name', 'email', 'task'];
// Keep in sync with emailPattern in script.js (enforced by a server test).
export const emailPattern = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;

// Strip control characters (keeping newlines and tabs in multi-line fields).
const clean = (value, multiline) => value
  .replace(multiline ? /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g : /[\u0000-\u001F\u007F]/g, multiline ? '' : ' ')
  .replace(/\r\n?/g, '\n')
  .trim();

/**
 * Returns { ok: true, enquiry, spam } or { ok: false, error } with a message safe
 * to show to the visitor. `spam` is true when the hidden honeypot field was filled.
 */
export function validateEnquiry(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'Please complete the form and try again.' };
  const enquiry = {};
  for (const [field, max] of Object.entries(limits)) {
    const raw = body[field] ?? '';
    if (typeof raw !== 'string') return { ok: false, error: 'Please complete the form and try again.' };
    const value = clean(raw, field === 'task' || field === 'goal' || field === 'tools');
    if (required.includes(field) && !value) return { ok: false, error: `Please fill in the ${field === 'task' ? 'task description' : field}.` };
    if (value.length > max) return { ok: false, error: `The ${field} field is too long (maximum ${max} characters).` };
    enquiry[field] = value;
  }
  if (!emailPattern.test(enquiry.email) || /(^|@|\.)\.|\.(@|$)/.test(enquiry.email)) return { ok: false, error: 'Please check the email address.' };
  const spam = typeof body.website === 'string' && body.website.trim() !== '';
  return { ok: true, enquiry, spam };
}

/** Builds a plain-text nodemailer message. Visitor input never goes into HTML or headers other than Reply-To. */
export function buildMessage(enquiry, { from, to }, receivedAt = new Date()) {
  const lines = [
    'New workflow brief from the Noviqa website.',
    '',
    `Name:  ${enquiry.name}`,
    `Email: ${enquiry.email}`,
    `Received: ${receivedAt.toISOString()}`,
    '',
    'The repetitive task:',
    enquiry.task
  ];
  if (enquiry.tools) lines.push('', 'Tools involved:', enquiry.tools);
  if (enquiry.goal) lines.push('', 'What a better outcome would look like:', enquiry.goal);
  lines.push('', '--', 'Reply to this email to respond directly to the sender.');
  const subjectName = enquiry.name.length > 60 ? enquiry.name.slice(0, 57) + '...' : enquiry.name;
  return {
    from,
    to,
    replyTo: { name: enquiry.name, address: enquiry.email },
    subject: `Website enquiry: ${subjectName}`,
    text: lines.join('\n')
  };
}

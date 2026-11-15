'use strict';

// Shared page behaviour: navigation, dialogs, contact brief and policies.
// Loaded after workflow-demo/workflows.js, which defines byId, activeSample and renderSample.

const menuToggle = document.querySelector('.menu-toggle');
const navigation = byId('main-navigation');
function closeMenu() {
  navigation.classList.remove('is-open');
  menuToggle.setAttribute('aria-expanded', 'false');
  menuToggle.setAttribute('aria-label', 'Open navigation');
}
menuToggle.addEventListener('click', () => {
  const open = menuToggle.getAttribute('aria-expanded') !== 'true';
  menuToggle.setAttribute('aria-expanded', String(open));
  menuToggle.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
  navigation.classList.toggle('is-open', open);
});
navigation.querySelectorAll('a').forEach(link => link.addEventListener('click', closeMenu));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && navigation.classList.contains('is-open')) {
    closeMenu();
    menuToggle.focus();
  }
});
window.matchMedia('(min-width: 701px)').addEventListener('change', closeMenu);

let dialogTrigger;
function openDialog(id, trigger) {
  dialogTrigger = trigger;
  closeMenu();
  const dialog = byId(id);
  if (id === 'example-dialog') renderSample(activeSample);
  dialog.showModal();
  if (id === 'example-dialog') {
    dialog.querySelector('[data-close]').focus({ preventScroll: true });
    dialog.querySelector('.wf-scroll').scrollTop = 0;
  }
  document.body.classList.add('dialog-open');
  if (id === 'contact-dialog' && !byId('brief-form').hidden) byId('brief-name').focus();
}
document.querySelectorAll('[data-open]').forEach(button => {
  button.addEventListener('click', () => {
    if (button.dataset.open === 'example-dialog') activeSample = 'enquiries';
    openDialog(button.dataset.open, button);
  });
});
document.querySelectorAll('[data-example-link]').forEach(button => {
  button.addEventListener('click', () => {
    activeSample = button.dataset.exampleLink;
    openDialog('example-dialog', button);
  });
});
document.querySelectorAll('dialog').forEach(dialog => {
  dialog.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => dialog.close()));
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
  dialog.addEventListener('close', () => {
    document.body.classList.remove('dialog-open');
    if (dialogTrigger && dialogTrigger.isConnected) dialogTrigger.focus();
  });
});

// Contact brief. When the page is served by the Noviqa server the brief is
// emailed via /api/enquiry. Opened as a local file, or if sending fails, the
// visitor gets a prepared brief to copy instead. Nothing is stored in the page.
const briefForm = byId('brief-form');
const businessEmail = 'info@noviqa.com.au';
const canSend = /^https?:$/.test(location.protocol);
const briefFields = ['name', 'email', 'task', 'tools', 'goal'];
const fieldValue = name => byId('brief-' + name).value.trim();
const requiredMessages = {
  name: 'Please tell us your name.',
  email: 'Please enter an email address so we can reply.',
  task: 'Please describe the task you would like to improve.'
};
if (!canSend) byId('send-notice').textContent = 'This page is open as a local file, so it can’t send. It will prepare a brief for you to copy.';

briefFields.forEach(name => byId('brief-' + name).addEventListener('input', event => event.target.setCustomValidity('')));

// Must match emailPattern in server/src/enquiry.js (a server test enforces this).
const emailPattern = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;
function emailProblem(value) {
  if (!value) return requiredMessages.email;
  if (value.length > 254) return 'That email address is too long.';
  if (/\s/.test(value)) return 'Email addresses can’t contain spaces.';
  const at = value.split('@').length - 1;
  if (at === 0) return 'Include an @ in the email address, for example name@company.com.';
  if (at > 1) return 'An email address can only contain one @.';
  const [local, domain] = value.split('@');
  if (!local) return 'Add the part before the @, for example name@company.com.';
  if (!domain) return 'Add the part after the @, for example name@company.com.';
  if (!domain.includes('.')) return 'Add the full domain after the @, for example company.com.';
  if (local.startsWith('.') || local.endsWith('.') || domain.startsWith('.') || domain.endsWith('.') || value.includes('..')) return 'Check the dots in the email address.';
  if (!emailPattern.test(value)) return 'Please check the email address.';
  return '';
}

const emailInput = byId('brief-email');
const emailError = byId('brief-email-error');
let emailTouched = false;
function showEmailProblem() {
  const problem = emailProblem(fieldValue('email'));
  emailInput.setCustomValidity(problem);
  emailInput.setAttribute('aria-invalid', String(Boolean(problem)));
  emailError.textContent = problem;
  emailError.hidden = !problem;
  return problem;
}
// Check when the visitor leaves the field, then update live while they correct it.
emailInput.addEventListener('blur', () => {
  if (!fieldValue('email')) return;
  emailTouched = true;
  showEmailProblem();
});
emailInput.addEventListener('input', () => { if (emailTouched) showEmailProblem(); });

function validateBrief() {
  for (const [name, message] of Object.entries(requiredMessages)) {
    const input = byId('brief-' + name);
    if (name === 'email') {
      emailTouched = true;
      if (showEmailProblem()) {
        input.focus();
        return false;
      }
      continue;
    }
    input.setCustomValidity(fieldValue(name) ? '' : message);
    if (!input.checkValidity()) {
      input.reportValidity();
      return false;
    }
  }
  return true;
}

function briefText() {
  const lines = ['WORKFLOW BRIEF', '', 'From: ' + fieldValue('name') + ' <' + fieldValue('email') + '>', '', 'The repetitive task:', fieldValue('task')];
  if (fieldValue('tools')) lines.push('', 'Tools involved:', fieldValue('tools'));
  if (fieldValue('goal')) lines.push('', 'What a better outcome would look like:', fieldValue('goal'));
  return lines.join('\n');
}

function showPreparedBrief(status) {
  byId('prepared-brief').value = briefText();
  briefForm.hidden = true;
  byId('brief-result').hidden = false;
  byId('brief-status').textContent = status;
  byId('prepared-brief').focus();
}

async function sendBrief() {
  const payload = Object.fromEntries(briefFields.map(name => [name, fieldValue(name)]));
  payload.website = byId('brief-website').value;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch('/api/enquiry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    const body = await response.json().catch(() => ({}));
    return { ok: response.ok, status: response.status, error: body.error };
  } finally {
    clearTimeout(timer);
  }
}

briefForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!validateBrief()) return;
  if (!canSend) {
    showPreparedBrief('Your brief is ready to copy. Nothing has been sent. Email it to ' + businessEmail + '.');
    return;
  }
  const submit = byId('brief-submit');
  submit.disabled = true;
  byId('brief-form-status').textContent = 'Sending your brief…';
  try {
    const result = await sendBrief();
    if (result.ok) {
      byId('brief-sent-copy').textContent = 'We’ll reply to ' + fieldValue('email') + '.';
      briefForm.reset();
      briefForm.hidden = true;
      byId('brief-sent').hidden = false;
      byId('brief-form-status').textContent = '';
      byId('brief-sent').focus();
      return;
    }
    if (result.status === 400 && result.error) {
      byId('brief-form-status').textContent = result.error;
      return;
    }
    const reason = result.status === 429 ? 'Too many briefs have been sent from your connection. ' : 'We couldn’t send your brief just now. ';
    showPreparedBrief(reason + 'Nothing has been sent. Copy it and email ' + businessEmail + '.');
  } catch {
    showPreparedBrief('We couldn’t reach the server. Nothing has been sent. Copy your brief and email ' + businessEmail + '.');
  } finally {
    submit.disabled = false;
    if (byId('brief-form-status').textContent === 'Sending your brief…') byId('brief-form-status').textContent = '';
  }
});
byId('copy-brief').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(byId('prepared-brief').value);
    byId('brief-status').textContent = 'Brief copied. Nothing has been sent.';
  } catch {
    byId('prepared-brief').focus();
    byId('prepared-brief').select();
    byId('brief-status').textContent = 'Copy is unavailable here. Your brief is selected so you can copy it manually.';
  }
});
byId('edit-brief').addEventListener('click', () => {
  briefForm.hidden = false;
  byId('brief-result').hidden = true;
  byId('brief-task').focus();
});
byId('brief-new').addEventListener('click', () => {
  emailTouched = false;
  emailInput.removeAttribute('aria-invalid');
  emailError.hidden = true;
  briefForm.hidden = false;
  byId('brief-sent').hidden = true;
  byId('brief-name').focus();
});

const policies = {
  privacy: {
    title: 'Privacy information',
    copy: 'This website has no analytics or tracking cookies. If you send a workflow brief, your name, email address and message are emailed to our team so we can reply. They are not added to a mailing list. A full privacy policy will be added before launch.'
  },
  terms: {
    title: 'Website terms',
    copy: 'Business website terms will be added before launch. Service scope, deliverables, fees, ownership, and support arrangements will be agreed separately for each engagement. The workflow examples use fictional data and do not connect to external systems.'
  }
};
document.querySelectorAll('[data-policy]').forEach(button => button.addEventListener('click', () => {
  const policy = policies[button.dataset.policy];
  byId('policy-heading').textContent = policy.title;
  byId('policy-copy').textContent = policy.copy;
  openDialog('policy-dialog', button);
}));
byId('year').textContent = new Date().getFullYear();

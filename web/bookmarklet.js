(function() {
  const API = window.__NAVLEN_API__ || 'http://127.0.0.1:3001';
  const jobId = window.__NAVLEN_JOB_ID__;
  // The job's key from the dashboard: the only way the API answers a page like this one.
  const key = window.__NAVLEN_KEY__;
  delete window.__NAVLEN_KEY__;

  // Called from the last line, when everything below exists.
  function start() {
    if (!jobId || !key) {
      showMessage('This button is out of date. Open the job in Navlen, go on to Send it and drag a fresh one from there.');
      return;
    }
    fetch(`${API}/api/bookmarklet/${encodeURIComponent(jobId)}?key=${encodeURIComponent(key)}`)
      .then((r) => r.json().then((body) => {
        if (!r.ok) throw new Error(body.message || `Navlen answered with error ${r.status}.`);
        return body;
      }), () => {
        throw new Error(`Navlen isn't answering at ${API}. Start it, then click the bookmarklet again.`);
      })
      .then(({ profile, job }) => showPanel(profile, job, autofillCommonFields(profile)))
      .catch((e) => showMessage(e.message));
  }

  // Text-like fields only: a checkbox or a file input never takes a name or an email, and a text area
  // asks for more than that.
  const TEXT_TYPES = ['', 'text', 'email', 'tel', 'url', 'search'];

  // What a field is called when it asks for one of these, in whole words: "tel" is also in "tell us about
  // yourself", and "city" in "ethnicity". The first that fits counts.
  const FIELDS = [
    [/\b(first|given) ?names?\b|\b(fname|forename)\b/, (p) => words(p.name)[0]],
    [/\b(last|family) ?names?\b|\b(lname|surname)\b/, (p) => words(p.name).slice(1).join(' ')],
    [/^(name|(your|my)( full| legal)? name|applicant name|candidate name)$|\b(full|legal) ?name\b/, (p) => p.name],
    [/\be ?mail\b/, (p) => p.email],
    [/\b(tele)?phone\b|\b(mobile|cell|contact) (number|no)\b|^(tel|mobile|cell)$/, (p) => p.phone],
    [/\blinked ?in\b/, (p) => p.linkedin],
    [/^(current |home |your )?country( of residence)?$/, (p) => places(p.location).at(-1)],
    [/^(current |home |your )?(city|town)$/, (p) => places(p.location)[0]],
    [/^(current |home |your )?(location|city and country|city country)( city)?$|^where are you (currently )?(based|located|living)$/, (p) => p.location],
  ];
  const words = (name) => String(name || '').split(' ').filter(Boolean);
  const places = (location) => String(location || '').split(', ').filter(Boolean);
  // Someone else's name, number or address, or a question about one.
  const NOT_YOURS = /\b(company|employer|school|university|manager|referr\w*|reference|emergency|recruiter|preferred|previous|maiden|middle|user|extension|type|code|why|how|experience|consent|agree)\b/;

  /** "job_application[firstName]" as "job application first name". */
  const plainWords = (text) => String(text || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

  /** What a field asks for, as one of yours, or nothing when that isn't clear. */
  function valueFor(input, p) {
    // What people read counts before what programs do, and a whole sentence is no name of a field.
    const names = [labelFor(input), input.getAttribute('aria-label'), input.placeholder, input.name, input.id].map(plainWords)
      .map((text) => text.replace(/ (required|optional)$/, '')).filter((text) => text && text.split(' ').length <= 6);
    if (names.some((name) => NOT_YOURS.test(name))) return null;
    for (const name of names) {
      const field = FIELDS.find(([asks]) => asks.test(name));
      if (field) return field[1](p);
    }
    return null;
  }

  function autofillCommonFields(p) {
    let filled = 0;
    for (const input of document.querySelectorAll('input')) {
      if (!TEXT_TYPES.includes((input.getAttribute('type') || '').toLowerCase())) continue;
      if (input.value || input.disabled || input.readOnly) continue;
      const value = valueFor(input, p);
      if (!value) continue;
      setValue(input, value);
      filled += 1;
    }
    return filled;
  }

  // Through the prototype's setter, so forms built with React and the like see the change.
  function setValue(input, value) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function labelFor(el) {
    if (el.labels && el.labels[0]) return el.labels[0].innerText || '';
    const id = el.id;
    if (id) {
      const lbl = document.querySelector(`label[for="${CSS.escape(id)}"]`);
      if (lbl) return lbl.innerText || '';
    }
    const parentLabel = el.closest('label');
    if (parentLabel) return parentLabel.innerText || '';
    return '';
  }

  // --- the panel ----------------------------------------------------------------------------
  // It sits on the employer's page, so it lives in a shadow root: the page's CSS can't reach in,
  // and ours can't leak out. It looks like street level in Navlen (docs/design.md): the sign says
  // what happened and what comes next, and under it lies what you may still need, with the letter.

  const CSS_TEXT = `
:host { all: initial; }
.panel {
  --ink: #12211d; --quiet: #4c5f5a; --card: #fff; --land: #e9ece9; --line: #e0e7e4; --edge: #d5dcd8; --hover: #f1f5f3; --shade: #c2ccc7;
  --route: #2352df; --route-over: #1c45c4; --on-route: #fff; --tint: #edf1fd; --sign: #12276b; --sign-under: #0e1e51; --on-sign: #b6c6f7; --sheet: #fff;
  position: fixed; top: 12px; right: 12px; z-index: 2147483647;
  box-sizing: border-box; display: flex; flex-direction: column; width: min(348px, calc(100vw - 24px)); max-height: calc(100vh - 24px);
  border-radius: 18px; overflow: hidden; background: var(--card); color: var(--ink); box-shadow: 0 1px 2px rgb(18 33 29 / .2), 0 14px 44px rgb(18 33 29 / .32);
  font: 500 15px/1.4 'Sofia Sans', 'Segoe UI', system-ui, sans-serif;
}
@media (prefers-color-scheme: dark) {
  .panel {
    --ink: #edf3f0; --quiet: #aebdb8; --card: #1f282b; --land: #192022; --line: #303c40; --edge: #36434a; --hover: #28333a; --shade: #0f1517;
    --route: #5c88ff; --route-over: #7a9eff; --on-route: #0d1530; --tint: #26335a; --sign: #1c347f; --sign-under: #152860; --on-sign: #b9c9fb; --sheet: #eef1ef;
  }
}
.panel *, .panel *::before, .panel *::after { box-sizing: border-box; }
p, h2 { margin: 0; }
.sign { flex: none; color: #fff; background: var(--sign); }
.now { display: flex; align-items: flex-start; gap: 13px; padding: 17px 12px 15px 17px; }
.now > div { flex: 1; min-width: 0; }
h2 { font-size: 24px; font-weight: 700; line-height: 1.12; text-wrap: balance; }
.now p { margin-top: 4px; color: var(--on-sign); font-size: 15px; line-height: 1.35; overflow-wrap: break-word; }
.then { display: flex; align-items: center; gap: 10px; padding: 9px 17px 10px 24px; background: var(--sign-under); font-size: 15px; font-weight: 600; }
.body { flex: 0 1 auto; min-height: 0; overflow: auto; scrollbar-width: thin; }
.part { padding: 12px 17px 16px; }
.row { display: grid; grid-template-columns: 66px minmax(0, 1fr) auto; align-items: center; gap: 10px; padding: 6px 0; border-top: 1px solid var(--line); }
.row:first-child { border-top: 0; }
.row span:first-child { color: var(--quiet); font-size: 14px; }
.value { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.note { color: var(--quiet); }
button {
  display: inline-flex; align-items: center; justify-content: center; min-height: 32px; margin: 0; padding: 2px 13px;
  font: inherit; font-size: 14px; font-weight: 600; color: var(--ink); text-transform: none; letter-spacing: normal;
  background: none; border: 1.5px solid var(--line); border-radius: 16px; cursor: pointer;
}
button:hover { border-color: var(--edge); background: var(--hover); }
button:focus-visible { outline: 3px solid var(--route); outline-offset: 2px; }
button.done, button.done:hover { border-color: var(--route); background: var(--tint); }
button.main { width: 100%; min-height: 44px; margin-top: 10px; border-color: var(--route); border-radius: 22px; background: var(--route); color: var(--on-route); font-size: 16px; font-weight: 700; }
button.main:hover { border-color: var(--route-over); background: var(--route-over); }
button.main.done, button.main.done:hover { border-color: var(--route); background: var(--tint); color: var(--ink); }
button.close { flex: none; width: 32px; margin: -5px 0 0; padding: 0; border: 0; color: #fff; }
button.close:hover { background: var(--sign-under); }
button.close:focus-visible { outline-color: #fff; }
.land { padding: 17px 24px 24px 17px; background: var(--land); }
.letter {
  max-height: 250px; padding: 20px 22px; overflow: auto; white-space: pre-wrap;
  font: 400 13px/1.55 Helvetica, Arial, sans-serif; color: #1b2422; background: var(--sheet); border-radius: 2px; scrollbar-width: thin; scrollbar-color: #aab4b0 transparent;
  box-shadow: 1px 1px 0 var(--shade), 2px 2px 0 var(--shade), 3px 3px 0 var(--shade), 4px 4px 0 var(--shade), 5px 5px 0 var(--shade), 6px 6px 0 var(--shade);
}
.letter:focus-visible { outline: 3px solid var(--route); outline-offset: 2px; }
svg { display: block; flex-shrink: 0; fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; }
`;

  function h(tag, attrs, ...children) {
    const isSvg = tag === 'svg' || tag === 'path';
    const el = isSvg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v);
    }
    for (const c of children.flat()) if (c != null && c !== false) el.append(c);
    return el;
  }

  // The same drawings as in the dashboard (NavIcon.vue).
  const icon = (size, width, d) => h('svg', { width: size, height: size, viewBox: '0 0 20 20', 'stroke-width': width, 'aria-hidden': 'true' }, h('path', { d }));

  const UP = 'M10 17.500V4M4.200 9.600 10 3.600l5.800 6';
  const MARK = 'M10 3.500v8.500M10 16.500v.1';

  // A fresh panel each click: the old one goes. `then` is what comes next.
  function openPanel({ drawing = UP, title, text, then }, ...content) {
    document.getElementById('__navlen_panel__')?.remove();
    const host = h('div', { id: '__navlen_panel__' });
    const root = host.attachShadow({ mode: 'open' });
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(CSS_TEXT);
      root.adoptedStyleSheets = [sheet];
    } catch {
      root.append(h('style', {}, CSS_TEXT));
    }
    const close = () => host.remove();
    root.append(h('section', { class: 'panel', role: 'dialog', 'aria-label': 'Navlen', onkeydown: (e) => { if (e.key === 'Escape') close(); } },
      h('header', { class: 'sign' },
        h('div', { class: 'now' }, icon(34, 2.8, drawing), h('div', { role: 'status' }, h('h2', {}, title), text && h('p', {}, text)),
          h('button', { type: 'button', class: 'close', 'aria-label': 'Close', title: 'Close', onclick: close }, icon(16, 2.2, 'M4.500 4.500l11 11M15.500 4.500l-11 11'))),
        then && h('p', { class: 'then' }, icon(18, 2.6, 'M5 17.500V11a3.500 3.500 0 0 1 3.500-3.500H16M12 3.500l4.200 4L12 11.500'), then)),
      content.length ? h('div', { class: 'body' }, ...content) : null));
    document.body.append(host);
  }

  const showMessage = (text) => openPanel({ drawing: MARK, title: "That didn't work", text });

  // Copies the text and says so on the button for a moment, or says it failed: a page without https has no clipboard.
  function copyKey(label, text, attrs) {
    const btn = h('button', { type: 'button', ...attrs }, label);
    let timer;
    btn.addEventListener('click', async () => {
      const say = (words, done) => {
        btn.textContent = words;
        btn.classList.toggle('done', done);
        clearTimeout(timer);
        timer = setTimeout(() => { btn.textContent = label; btn.classList.remove('done'); }, 1600);
      };
      try {
        await navigator.clipboard.writeText(text);
        say('Copied', true);
      } catch { say('Copy failed', false); }
    });
    return btn;
  }

  function showPanel(p, job, filled) {
    const fields = [['Name', p.name], ['Email', p.email], ['Phone', p.phone], ['LinkedIn', p.linkedin], ['Location', p.location]]
      .filter(([, value]) => value);
    openPanel(
      {
        title: filled ? `Filled in ${filled} field${filled === 1 ? '' : 's'}` : 'Nothing to fill in here',
        text: [job.company && `for ${job.company}`, job.title].filter(Boolean).join(', '),
        then: filled ? 'Then check them and send it' : 'Copy what the form asks for',
      },
      h('div', { class: 'part' },
        fields.map(([label, value]) => h('div', { class: 'row' },
          h('span', {}, label),
          h('span', { class: 'value', title: value }, value.replace(/^https?:\/\/(www\.)?/, '')),
          copyKey('Copy', value, { 'aria-label': `Copy your ${label === 'LinkedIn' ? 'LinkedIn link' : label.toLowerCase()}` }))),
        job.coverLetter
          ? copyKey('Copy the letter', job.coverLetter, { class: 'main' })
          : h('p', { class: 'note' }, "There is no letter for this job yet. Navlen writes one when it writes the application.")),
      job.coverLetter ? h('div', { class: 'land' }, h('div', { class: 'letter', tabindex: 0, role: 'region', 'aria-label': 'Cover letter' }, job.coverLetter)) : null,
    );
  }

  start();
})();

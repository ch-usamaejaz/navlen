// The bookmarklet on the forms that employers use. It must never put your phone number into a question.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import script from '../bookmarklet.js?raw';

const profile = { name: 'Thandi Mokoena', email: 'thandi@example.com', phone: '+27 82 000 0000', linkedin: 'https://linkedin.com/in/thandi-example', location: 'Cape Town, South Africa' };

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ profile, job: { title: 'Engineer', company: 'Quay', coverLetter: 'Hello' } }) })));
});
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; });

/** Press the button on a form; resolves to what each field then holds. */
async function pressOn(html) {
  document.body.innerHTML = html;
  Object.assign(window, { __NAVLEN_JOB_ID__: 1, __NAVLEN_KEY__: 'key' });
  new Function(script)(); // eslint-disable-line no-new-func
  await vi.waitFor(() => expect(document.body.children.length).toBeGreaterThan(document.body.querySelectorAll(':scope > form').length));
  return Object.fromEntries([...document.querySelectorAll('input, textarea')].map((el) => [el.name || el.id, el.value]).filter(([, value]) => value));
}

test('a form like Greenhouse has it', async () => {
  expect(await pressOn(`<form>
    <label for="first_name">First Name *</label><input id="first_name" type="text">
    <label for="last_name">Last Name *</label><input id="last_name" type="text">
    <label for="email">Email *</label><input id="email" type="text">
    <label for="phone">Phone</label><input id="phone" type="tel">
    <label for="candidate-location">Location (City) *</label><input id="candidate-location" type="text">
    <label for="question_1">LinkedIn Profile</label><input id="question_1" type="text">
    <label for="question_2">Website</label><input id="question_2" type="text">
  </form>`)).toEqual({
    first_name: 'Thandi', last_name: 'Mokoena', email: profile.email, phone: profile.phone, 'candidate-location': profile.location, question_1: profile.linkedin,
  });
});

test('a form like Lever has it, and one that only has names for programs', async () => {
  expect(await pressOn(`<form>
    <label><div>Full name</div><input name="name" type="text"></label>
    <label><div>Current location</div><input name="location" type="text"></label>
    <label><div>Current company</div><input name="org" type="text"></label>
    <input name="urls[LinkedIn]" type="text"><input name="applicant[emailAddress]" type="email"><input name="contact.mobile_number" type="text">
    <input name="country" type="text"><input name="city" type="text">
  </form>`)).toEqual({
    name: profile.name, location: profile.location, 'urls[LinkedIn]': profile.linkedin, 'applicant[emailAddress]': profile.email, 'contact.mobile_number': profile.phone,
    country: 'South Africa', city: 'Cape Town',
  });
});

test('questions stay empty, also when a word in them looks like a field', async () => {
  expect(await pressOn(`<form>
    <label for="a">Tell us about yourself</label><input id="a" type="text">
    <label for="b">Ethnicity</label><input id="b" type="text">
    <label for="c">Why do you want to work at this location?</label><textarea id="c"></textarea>
    <label for="d">What does excellent mean to you?</label><input id="d" type="text">
    <label for="e">Years of mobile experience</label><input id="e" type="text">
    <label for="f">Company name</label><input id="f" type="text">
    <label for="g">Referrer's email</label><input id="g" type="text">
    <label for="h">Emergency contact phone</label><input id="h" type="text">
    <label for="i">Hotel preference</label><input id="i" type="text">
    <label for="j">May we email you about other jobs, and may we keep your phone number?</label><input id="j" type="text">
    <label for="k">Cover letter</label><textarea id="k" name="email_text"></textarea>
    <label for="l">Email</label><input id="l" type="checkbox">
    <label for="m">Username</label><input id="m" type="text">
  </form>`)).toEqual({ l: 'on' });
});

test("what you typed yourself stays, and a field you can't change is left alone", async () => {
  expect(await pressOn('<form><label for="email">Email</label><input id="email" value="other@example.com"><label for="phone">Phone</label><input id="phone" disabled></form>')).toEqual({ email: 'other@example.com' });
});

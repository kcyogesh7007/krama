import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { STARTER_AGREEMENT_TEMPLATE } from '@krama/shared';
import { MAIL_DIR } from '../playwright.config';

const API = '/api/v1';
let counter = 0;
export const unique = (prefix: string) => `${prefix}${Date.now().toString(36)}${++counter}`;

export const PASSWORD = 'correct horse battery';

/** The newest email to `to` (the API's `file` mail driver writes one JSON file per email). */
export async function lastEmailTo(to: string): Promise<{ subject: string; text: string }> {
  let found: string | undefined;
  await expect
    .poll(
      async () => {
        const files = (await readdir(MAIL_DIR).catch(() => [])).filter((f) =>
          f.endsWith(`-${to}.json`),
        );
        found = files.sort().at(-1);
        return found;
      },
      { message: `an email to ${to}` },
    )
    .toBeTruthy();
  return JSON.parse(await readFile(join(MAIL_DIR, found!), 'utf8'));
}

/** The first link in an email that contains `path`, made relative so it uses the test's baseURL. */
export function linkIn(mail: { text: string }, path: string): string {
  const url = mail.text.match(
    new RegExp(`https?://[^\\s]*${path.replace(/[/?]/g, '\\$&')}[^\\s]*`),
  )?.[0];
  if (!url) throw new Error(`No ${path} link in "${mail.text.slice(0, 200)}"`);
  const u = new URL(url);
  return `${u.pathname}${u.search}`;
}

export interface Org {
  email: string;
  token: string;
  slug: string;
  api: APIRequestContext;
}

/** Signs up through the UI, like a real consultancy owner. */
export async function signUpInBrowser(page: Page, name = 'Everest Education'): Promise<string> {
  const email = `${unique('owner')}@example.test`;
  await page.goto('/signup');
  await page.getByLabel('Consultancy name').fill(name);
  await page.getByLabel('Registered legal name').fill(`${name} Pvt. Ltd.`);
  await page.getByLabel('Company registration no.').fill(`${unique('')}/080`);
  await page.getByLabel('PAN/VAT number').fill('601234567');
  await page.getByLabel('Address', { exact: true }).fill('Putalisadak, Kathmandu');
  await page.getByLabel('Phone', { exact: true }).fill('01-4412345');
  await page.getByLabel('Office email').fill(`office-${email}`);
  await page.getByLabel('Branch name').fill('Putalisadak');
  await page.getByLabel('Branch code').fill('KTM');
  await page.getByLabel('Branch address').fill('Putalisadak, Kathmandu');
  await page.getByLabel('Your name').fill('Sita Sharma');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create consultancy' }).click();
  await expect(page).toHaveURL(/\/cases$/);
  return email;
}

/** Signs in through the API with the same browser context, for setting up data quickly. */
export async function apiAs(
  page: Page,
  email: string,
): Promise<{ token: string; api: APIRequestContext }> {
  const res = await page.request.post(`${API}/auth/login`, { data: { email, password: PASSWORD } });
  expect(res.ok()).toBeTruthy();
  const { accessToken } = await res.json();
  return { token: accessToken, api: page.request };
}

export async function call<T = Record<string, unknown>>(
  page: Page,
  token: string,
  method: 'get' | 'post' | 'patch',
  path: string,
  data?: unknown,
): Promise<T> {
  const res = await page.request[method](`${API}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    data,
  });
  expect(
    res.ok(),
    `${method.toUpperCase()} ${path} -> ${res.status()} ${await res.text()}`,
  ).toBeTruthy();
  return res.json() as Promise<T>;
}

/** Registration number and an agreement template: what an owner sets up once. */
export async function setUpAgreements(page: Page, token: string) {
  await call(page, token, 'patch', '/organization', { ministryRegistrationNumber: '1234/080' });
  await call(page, token, 'post', '/agreement-templates', STARTER_AGREEMENT_TEMPLATE);
}

/** An enquiry converted to a student + case (COUNSELLING), via the API. */
export async function createCase(page: Page, token: string, name = 'Aarati Gurung') {
  const email = `${unique('student')}@example.test`;
  const phone = `98${String(Date.now()).slice(-8)}`;
  const enquiry = await call<{ id: string }>(page, token, 'post', '/enquiries', {
    fullName: name,
    phone,
    email,
    source: 'WALK_IN',
    interestedCountries: ['AU'],
  });
  const conv = await call<{ caseId: string; studentId: string; caseNumber: string }>(
    page,
    token,
    'post',
    `/enquiries/${enquiry.id}/convert`,
    { case: { destinationCountry: 'AU', intakeYear: 2027, intakeMonth: 2 } },
  );
  return { ...conv, email, name };
}

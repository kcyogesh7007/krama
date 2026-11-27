import { expect, test } from '@playwright/test';
import { apiAs, call, PASSWORD, signUpInBrowser } from './helpers';

/** A prospective student fills in the public website form; staff see it as a new enquiry. */
test('the public enquiry form creates an enquiry for the consultancy', async ({ page }) => {
  const owner = await signUpInBrowser(page, 'Lumbini Education');
  const { token } = await apiAs(page, owner);
  const me = await call<{ organization: { slug: string } }>(page, token, 'get', '/auth/me');

  // As a visitor: signed out, straight to the form (this is a full page load, as from a website).
  await page.context().clearCookies();
  await page.goto(`/f/${me.organization.slug}`);
  await expect(page.getByRole('heading', { name: 'Study abroad enquiry' })).toBeVisible();
  await expect(page.getByText('a counsellor from Lumbini Education')).toBeVisible();
  await page.getByLabel('Full name').fill('Kritika Bhandari');
  await page.getByLabel('Phone').fill('9851234567');
  await page.getByLabel('Email').fill('kritika@example.test');
  // Destination chips: a visually hidden checkbox inside a styled label, so click the label.
  await page.getByText('Australia', { exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Australia' })).toBeChecked();
  await page.getByRole('button', { name: 'Send enquiry' }).click();
  await expect(page.getByText("Thank you! We've received your enquiry")).toBeVisible();

  // Staff see it.
  await page.goto('/login');
  await page.getByLabel('Email').fill(owner);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/cases/);
  await page.getByRole('link', { name: 'Enquiries' }).click();
  await expect(page.getByText('Kritika Bhandari')).toBeVisible();
  await expect(page.getByText('Website form').first()).toBeVisible();
});

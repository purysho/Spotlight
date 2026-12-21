import { expect, test, type Page } from '@playwright/test';

const BASE = '/Spotlight/';

async function openDemoSession(page: Page): Promise<void> {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.getByTestId('open-demo-24').click();
  await expect(page).toHaveURL(/#\/session$/);
  await expect(page.getByTestId('draw-button')).toBeVisible();
}

async function drawAndCommit(page: Page, outcome: 'Invited' | 'Answered' | 'Passed' = 'Invited'): Promise<string> {
  await page.getByTestId('draw-button').click();
  await expect(page.getByTestId('pending-panel')).toBeVisible();
  const name = (await page.getByTestId('pending-name').innerText()).trim();
  await page.getByRole('button', { name: new RegExp(`^${outcome}`) }).click();
  await expect(page.getByTestId('pending-panel')).toBeHidden();
  return name;
}

test.describe('Spotlight browser flows', () => {
  test('first load is an empty private workspace and opens the 24-pupil demo', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

    await page.goto(BASE, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your classes');
    await expect(page.getByTestId('open-demo-24')).toBeVisible();
    await page.getByTestId('open-demo-24').click();

    await expect(page).toHaveURL(/#\/session$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('24 pupils (demo)');
    await expect(page.locator('.session-header .lede')).toHaveText('24 eligible of 24 pupils');
    await expect(page.getByRole('link', { name: 'Classes' }).first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('a draw is pending until an outcome is recorded, then appears in the private record', async ({ page }) => {
    await openDemoSession(page);
    await page.getByTestId('draw-button').click();
    await expect(page.getByTestId('pending-panel')).toBeVisible();
    await expect(page.locator('.event-row')).toHaveCount(0);
    await expect(page.locator('.private-record-panel')).toContainText('Nothing recorded yet');

    await page.getByRole('button', { name: /^Passed/ }).click();
    await expect(page.getByTestId('pending-panel')).toBeHidden();
    // A pass records an outcome but does not count as an invitation in the private record.
    await expect(page.locator('.event-row')).toHaveCount(1);
    await expect(page.locator('.event-row').first()).toContainText(/passed/i);
    await expect(page.locator('.private-record-panel')).toContainText(/passed/i);

    await drawAndCommit(page, 'Invited');
    await expect(page.locator('.event-row')).toHaveCount(2);
    // The private feed shows the newest outcome first.
    await expect(page.locator('.event-row').first()).toContainText(/invited/i);
    await expect(page.locator('.event-row').nth(1)).toContainText(/passed/i);
    await expect(page.locator('.undo-row button').first()).toBeEnabled();
  });

  test('the live session and its private record survive a reload without any off-origin request', async ({ page, baseURL }) => {
    const appOrigin = new URL(baseURL ?? 'http://127.0.0.1:4173/Spotlight/').origin;
    const offOrigin: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if ((url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== appOrigin) offOrigin.push(request.url());
    });

    await openDemoSession(page);
    const invitedName = await drawAndCommit(page, 'Invited');
    await expect(page.locator('.event-row')).toHaveCount(1);
    await expect(page.locator('.event-row').first()).toContainText(invitedName);

    // Settings and private records live in IndexedDB; localStorage holds only the public stage mirror.
    const storage = await page.evaluate(async () => ({
      localKeys: Object.keys(localStorage),
      databases: typeof indexedDB.databases === 'function' ? (await indexedDB.databases()).map((db) => db.name) : [],
    }));
    expect(storage.localKeys.every((key) => key === 'spotlight-public-stage-v1')).toBe(true);
    expect(storage.databases).toContain('spotlight');

    await page.reload({ waitUntil: 'networkidle' });
    await expect(page).toHaveURL(/#\/session$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('24 pupils (demo)');
    await expect(page.locator('.event-row')).toHaveCount(1);
    await expect(page.locator('.event-row').first()).toContainText(invitedName);
    expect(offOrigin).toEqual([]);
  });

  test('the separate projector receives only the sanitised public payload', async ({ page, context }) => {
    await openDemoSession(page);
    await page.getByTestId('draw-button').click();
    await expect(page.getByTestId('pending-panel')).toBeVisible();
    const pendingName = (await page.getByTestId('pending-name').innerText()).trim();

    const popupPromise = context.waitForEvent('page');
    await page.getByRole('button', { name: 'Open projector window' }).first().click();
    const projector = await popupPromise;
    await projector.waitForLoadState('networkidle');
    await expect(projector).toHaveURL(/#\/projector$/);
    await expect(projector.getByTestId('projector-view')).toBeVisible();
    await expect(projector.getByTestId('projector-name')).toHaveText(pendingName);

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('spotlight-public-stage-v1') || 'null') as Record<string, unknown> | null);
    expect(stored).not.toBeNull();
    const allowed = ['sessionId', 'revision', 'locale', 'hasSelection', 'selectionKey', 'displayName', 'question', 'modeLabel', 'progress', 'timer', 'neutralNext', 'reducedMotion'];
    expect(Object.keys(stored ?? {}).sort()).toEqual(allowed.slice().sort());
    const serialized = JSON.stringify(stored);
    for (const forbidden of ['rosterSnapshot', 'attendance', 'pausedIds', 'events', 'undoStack', 'counts', 'bag', 'seed', 'rngState', 'classId', 'lastInvitedId']) {
      expect(serialized).not.toContain(`"${forbidden}"`);
    }
    expect(String(stored?.selectionKey)).toMatch(/^p:\d+$/);

    // Committing in the teacher window updates the projector via the local channel/mirror.
    await page.getByRole('button', { name: /^Invited/ }).click();
    await expect(page.getByTestId('pending-panel')).toBeHidden();
    await expect(projector.getByTestId('projector-name')).toHaveText(pendingName);
    const committed = await page.evaluate(() => JSON.parse(localStorage.getItem('spotlight-public-stage-v1') || 'null') as { selectionKey?: string } | null);
    expect(committed?.selectionKey).toMatch(/^c:\d+$/);
    // The teacher-only controls are never present in the projector page.
    await expect(projector.getByTestId('pending-panel')).toHaveCount(0);
    await expect(projector.locator('.sidebar')).toHaveCount(0);
  });

  test('single-screen stage hides teacher controls and returns through a neutral cover', async ({ page }) => {
    await openDemoSession(page);
    await page.getByTestId('draw-button').click();
    const pendingName = (await page.getByTestId('pending-name').innerText()).trim();
    await page.getByRole('button', { name: 'Use this screen as stage' }).first().click();
    await expect(page.getByTestId('projector-view')).toBeVisible();
    await expect(page.getByTestId('projector-name')).toHaveText(pendingName);
    await expect(page.locator('.sidebar')).toBeHidden();

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('neutral-cover')).toBeVisible();
    await expect(page.getByTestId('projector-view')).toHaveCount(0);
    await expect(page.getByTestId('neutral-cover')).toContainText('Teacher controls are hidden');

    await page.getByRole('button', { name: 'Show teacher controls' }).click();
    await expect(page.locator('.session-header')).toBeVisible();
    await expect(page.getByTestId('pending-panel')).toBeVisible();
  });

  test('language can switch to Simplified Chinese and persists after reload', async ({ page }) => {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByTestId('locale-select').selectOption('zh-Hans');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('你的班级');
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('locale-select')).toHaveValue('zh-Hans');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('你的班级');
    await expect(page.getByRole('link', { name: '班级' }).first()).toBeVisible();
  });

  test('complex mode lets a teacher add a skill and rating without changing selection counts', async ({ page }) => {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    // The demo button creates the 56-pupil class and starts its live session.
    await page.getByTestId('open-demo-56').click();
    await expect(page).toHaveURL(/#\/session$/);
    await page.getByRole('link', { name: 'Classes' }).first().click();
    await expect(page.locator('.class-card')).toHaveCount(2); // one class card plus the "new class" card
    await page.getByRole('button', { name: 'Open class' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Class 12B · 56 pupils (demo)');

    const toggle = page.getByRole('switch');
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await page.getByLabel('Skill name').fill('Explains reasoning');
    await page.getByRole('button', { name: 'Add skill' }).click();
    await expect(page.locator('.skill-table thead')).toContainText('Explains reasoning');

    // Rate the first pupil 5; the average updates and the value survives a reload.
    const firstRating = page.locator('.skill-table tbody tr').first().locator('select').last();
    await firstRating.selectOption('5');
    await expect(firstRating).toHaveValue('5');
    await expect(page.locator('.skill-table tbody tr').first().locator('.avg-cell')).toHaveText('3.5');
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('.skill-table thead')).toContainText('Explains reasoning');
    await expect(page.locator('.skill-table tbody tr').first().locator('select').last()).toHaveValue('5');

    // Start a session; initial eligibility must be all 56 pupils regardless of ratings.
    await page.getByRole('button', { name: 'Start session' }).click();
    await expect(page).toHaveURL(/#\/session$/);
    await expect(page.locator('.session-header .lede')).toHaveText('56 eligible of 56 pupils');
    await expect(page.getByRole('heading', { name: 'Skills focus' })).toBeVisible();
  });
});

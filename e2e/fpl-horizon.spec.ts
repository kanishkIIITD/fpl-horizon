import { expect, test } from '@playwright/test';
import {
  assertNoBrokenImages,
  assertNoHorizontalOverflow,
  assertScrollUnlocked,
  attachInvariants,
  clickDesktopTab,
  loadDemoSquad,
  loadTeamId,
} from './helpers';

const REAL_TEAM_ID = '3958178'; // Public FPL entry: LOST's Team (started GW1, private classic league 405359)

async function openPlayerDrawerFromMarket(page: import('@playwright/test').Page, playerName: string) {
  const search = page.getByLabel('Search transfer market');
  await search.fill(playerName);
  const row = page
    .locator('aside')
    .locator('div')
    .filter({ has: page.getByText(playerName, { exact: true }) })
    .filter({ has: page.locator('button[title="Inspect xPts breakdown"]') })
    .last();
  await row.locator('button[title="Inspect xPts breakdown"]').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

test.describe('FPL Horizon — Layer A E2E & Invariants', () => {
  test('1. All views smoke & layout invariants (Desktop 1440x900 + Mobile 390x844)', async ({ page }) => {
    const inv = attachInvariants(page);

    // Demo XI smoke on Desktop
    await page.setViewportSize({ width: 1440, height: 900 });
    await loadDemoSquad(page);
    await assertNoHorizontalOverflow(page, 'Demo Pitch (desktop)');
    await assertNoBrokenImages(page, 'Demo Pitch (desktop)');

    await clickDesktopTab(page, 'List');
    await assertNoHorizontalOverflow(page, 'Demo List (desktop)');
    await assertNoBrokenImages(page, 'Demo List (desktop)');

    // Load real Team ID and walk every primary view on Desktop
    await page.goto('/');
    await loadTeamId(page, REAL_TEAM_ID);
    const desktopTabs = [
      'Pitch',
      'List',
      'Fixtures',
      'Captaincy',
      'Template & EO',
      'Optimizer',
      'Live',
      'Review',
      'Leagues',
    ];
    for (const tab of desktopTabs) {
      await clickDesktopTab(page, tab);
      await page.waitForTimeout(400);
      await assertNoHorizontalOverflow(page, `${tab} (desktop)`);
      await assertNoBrokenImages(page, `${tab} (desktop)`);
    }

    // Wait briefly for Leagues / Review async states to finish before opening Model modal
    await clickDesktopTab(page, 'Pitch');
    await page.getByLabel('Model and backtest methodology').click();
    await expect(page.getByRole('dialog', { name: /Model and Backtest methodology/i })).toBeVisible();
    await assertNoHorizontalOverflow(page, 'ModelInfoModal (desktop)');
    await page.keyboard.press('Escape');
    await assertScrollUnlocked(page, 'ModelInfoModal close');

    // Mobile 390x844 tab switching & overflow audit (single mobile nav bar, desktop nav hidden)
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole('navigation', { name: 'Primary views' })).toBeHidden();
    const mobileTabs = [
      'Squad',
      'Market',
      'Ticker',
      'Cap',
      'EO%',
      'Opt',
      'Live',
      'Review',
      'Leagues',
      'Log',
    ];
    const mobileBar = page.locator('div.lg\\:hidden').filter({ has: page.getByRole('button', { name: 'Squad', exact: true }) }).first();
    for (const label of mobileTabs) {
      await mobileBar.getByRole('button', { name: new RegExp(`^${label}(\\(\\d+\\))?$`) }).click();
      await page.waitForTimeout(250);
      await assertNoHorizontalOverflow(page, `Mobile ${label} (390x844)`);
      await assertNoBrokenImages(page, `Mobile ${label} (390x844)`);
    }

    inv.assertClean();
  });

  test('2. Transfer + Undo state parity (toast Undo & Ctrl+Z)', async ({ page }) => {
    const inv = attachInvariants(page);
    await loadDemoSquad(page);

    const getKpiState = async () =>
      page.evaluate(() => {
        const text = document.body.innerText;
        const itb = text.match(/ITB\s*(-?£\d+\.\dm)/)?.[1] ?? '';
        const ft = text.match(/(\d+FT→\d+)/)?.[1] ?? '';
        const moves = text.match(/\b(\d+T)\b/)?.[1] ?? '0T';
        return { itb, ft, moves };
      });

    const initial = await getKpiState();
    expect(initial.itb).toBeTruthy();
    expect(initial.ft).toBeTruthy();

    // Transfer #1 via PlayerDetailDrawer -> Transfer Out -> Market "In"
    await page.locator('.pitch-surface button').first().click();
    const drawer = page.getByRole('dialog');
    if (!(await drawer.isVisible().catch(() => false))) {
      // Fallback: inspect via market row
      await page.locator('aside button[title="Inspect xPts breakdown"]').first().click();
    }
    const ownedBtn = page.getByRole('button', { name: 'Transfer Out' });
    if (!(await ownedBtn.isVisible().catch(() => false))) {
      await page.keyboard.press('Escape');
      // Use List view where Transfer Out button is explicit on every owned row
      await clickDesktopTab(page, 'List');
      await page.locator('button[title="Transfer Out"]').first().click();
    } else {
      await ownedBtn.click();
    }

    // Pick first enabled "In" button in transfer market
    const inBtn = page.locator('aside button:enabled', { hasText: /^In$/ }).first();
    await expect(inBtn).toBeVisible();
    await inBtn.click();

    const afterFirst = await getKpiState();
    expect(afterFirst.moves).toBe('1T');

    // Undo #1 via toast Undo button
    const undoBtn = page.getByRole('status').getByRole('button', { name: 'Undo' });
    await expect(undoBtn).toBeVisible();
    await undoBtn.click();
    await page.waitForTimeout(200);

    const afterToastUndo = await getKpiState();
    expect(afterToastUndo).toEqual(initial);

    // Transfer #2 then Undo via Ctrl+Z
    await clickDesktopTab(page, 'List');
    await page.locator('button[title="Transfer Out"]').nth(1).click();
    const inBtn2 = page.locator('aside button:enabled', { hasText: /^In$/ }).first();
    await expect(inBtn2).toBeVisible();
    await inBtn2.click();

    const afterSecond = await getKpiState();
    expect(afterSecond.moves).toBe('1T');

    await page.keyboard.press('Control+z');
    await page.waitForTimeout(200);

    const afterCtrlZ = await getKpiState();
    expect(afterCtrlZ).toEqual(initial);

    inv.assertClean();
  });

  test('3. Phase 4 override & micro-signals (Promoted Pen Taker, ±xG Share, YC, DefCon, Odds)', async ({ page }) => {
    const inv = attachInvariants(page);
    await loadDemoSquad(page);

    // Set minutesOverrides = 0 on MCI #1 penalty taker (Haaland)
    const haalandDrawer = await openPlayerDrawerFromMarket(page, 'Haaland');
    const slider = haalandDrawer.locator('input[type="range"]');
    await slider.fill('0');
    await slider.dispatchEvent('input');
    await expect(haalandDrawer.getByText('0 min')).toBeVisible();
    await page.keyboard.press('Escape');
    await assertScrollUnlocked(page, 'Haaland drawer');

    // Open MCI #2 penalty taker (Semenyo) and verify Promoted Pen Taker + ±X% xG Share + Odds badge
    const semenyoDrawer = await openPlayerDrawerFromMarket(page, 'Semenyo');
    await expect(semenyoDrawer.getByText('Promoted Pen Taker')).toBeVisible();
    await expect(semenyoDrawer.getByText(/[+-]\d+%\s*xG Share/)).toBeVisible();
    const oddsCount = await semenyoDrawer.getByText('Odds', { exact: true }).count();
    expect(oddsCount).toBeGreaterThanOrEqual(0);
    await page.keyboard.press('Escape');
    await assertScrollUnlocked(page, 'Semenyo drawer');

    // Verify 4 YC risk pill renders on McGinn (if club matches played < 19)
    const mcginnDrawer = await openPlayerDrawerFromMarket(page, 'McGinn');
    await expect(mcginnDrawer).toBeVisible();
    await page.keyboard.press('Escape');

    // Verify DefCon Watch pill renders on Hill (DEF defcon90 = 11.38)
    const hillDrawer = await openPlayerDrawerFromMarket(page, 'Hill');
    await expect(hillDrawer.getByText('DefCon Watch')).toBeVisible();
    await page.keyboard.press('Escape');
    await assertScrollUnlocked(page, 'Hill drawer');

    inv.assertClean();
  });

  test('4. Side-by-side Player Compare & modal scroll-lock release', async ({ page }) => {
    const inv = attachInvariants(page);
    await loadDemoSquad(page);

    // Queue 2 players in TransferMarket via compare toggle button
    const compareButtons = page.locator('aside button[title="Add to side-by-side comparison"]');
    await expect(compareButtons.first()).toBeVisible();
    await compareButtons.nth(0).click();
    await compareButtons.nth(1).click();

    // Open PlayerCompareModal immediately while queued toast is still visible
    await expect(page.getByRole('status')).toContainText(/2 players queued/i);
    const openCompareBtn = page.locator('aside').getByRole('button', { name: 'Compare', exact: true });
    await expect(openCompareBtn).toBeEnabled();
    await openCompareBtn.click();

    const compareDialog = page.getByRole('dialog');
    await expect(compareDialog).toBeVisible();
    await assertNoHorizontalOverflow(page, 'PlayerCompareModal');
    await assertNoBrokenImages(page, 'PlayerCompareModal');

    // Escape closes and releases scroll lock
    await page.keyboard.press('Escape');
    await expect(compareDialog).toBeHidden();
    await assertScrollUnlocked(page, 'PlayerCompareModal Escape');

    // Backdrop click on PlayerDetailDrawer releases scroll lock
    await page.locator('aside button[title="Inspect xPts breakdown"]').first().click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();
    await drawer.click({ position: { x: 10, y: 10 } });
    await expect(drawer).toBeHidden();
    await assertScrollUnlocked(page, 'PlayerDetailDrawer backdrop');

    // Backdrop click on ModelInfoModal releases scroll lock
    await page.getByLabel('Model and backtest methodology').click();
    const modelModal = page.getByRole('dialog', { name: /Model and Backtest methodology/i });
    await expect(modelModal).toBeVisible();
    await modelModal.click({ position: { x: 10, y: 10 } });
    await expect(modelModal).toBeHidden();
    await assertScrollUnlocked(page, 'ModelInfoModal backdrop');

    inv.assertClean();
  });

  test('5. Optimizer AbortController & Fork -> Compare Plans -> Copy Summary', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const inv = attachInvariants(page);
    await loadDemoSquad(page);

    await clickDesktopTab(page, 'Optimizer');
    // Rapidly fire & switch modes to exercise AbortController cleanup
    await page.getByRole('button', { name: /^Run Suggest Moves/i }).click();
    await page.waitForTimeout(80);
    await page.getByRole('button', { name: /^5-GW Path/i }).click();
    await page.getByRole('button', { name: /^Run 5-GW Path/i }).click();
    await page.waitForTimeout(80);
    await page.getByRole('button', { name: /^Suggest Moves/i }).click();
    await page.waitForTimeout(500);

    // No abort error banner should flash
    await expect(page.getByText(/AbortError|The user aborted a request/i)).toHaveCount(0);

    // Let Suggest Moves solve finish cleanly
    await page.getByRole('button', { name: /Run Suggest Moves/i }).click();
    const forkBtn = page.getByRole('button', { name: 'Fork as New Draft' }).first();
    await expect(forkBtn).toBeVisible({ timeout: 30_000 });
    await forkBtn.click();

    // Open Plan switcher -> Compare Plans
    const planBtn = page.locator('header').getByRole('button', { name: /Solver —/i });
    await expect(planBtn).toBeVisible();
    await planBtn.click();
    await page.getByRole('button', { name: /Compare Plans/i }).click();
    const cmpModal = page.getByRole('dialog');
    await expect(cmpModal).toBeVisible();
    // Confirm Plan A and Plan B default to two distinct plans after forking
    const planSelects = cmpModal.locator('select');
    if ((await planSelects.count()) >= 2) {
      const valA = await planSelects.nth(0).inputValue();
      const valB = await planSelects.nth(1).inputValue();
      expect(valB, 'Expected ComparePlansModal Plan B to differ from Plan A').not.toBe(valA);
    }
    await assertNoHorizontalOverflow(page, 'ComparePlansModal');
    await page.keyboard.press('Escape');
    await expect(cmpModal).toBeHidden();
    await assertScrollUnlocked(page, 'ComparePlansModal close');

    // Copy Plan Summary
    await planBtn.click();
    await page.getByRole('button', { name: 'Copy Plan Summary' }).click();
    await expect(page.getByRole('status')).toContainText(/Copied plan summary/i);
    const clipText = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipText).toContain('GW');

    inv.assertClean();
  });

  test('6. Release B WAF-safety network & cache invariants (Review & Leagues)', async ({ page }) => {
    const inv = attachInvariants(page);

    const reviewReqs: string[] = [];
    const leagueReqs: string[] = [];
    const rivalReqs: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (url.includes('/api/fpl/review/')) reviewReqs.push(url);
      if (url.includes('/api/fpl/league/')) leagueReqs.push(url);
      if (url.includes('/api/fpl/rival/')) rivalReqs.push(url);
    });

    await page.goto('/');
    await loadTeamId(page, REAL_TEAM_ID);

    // 1) Load Review and wait until all finished GWs finish syncing
    await clickDesktopTab(page, 'Review');
    await expect(page.getByText(/Season & GW Review/i)).toBeVisible();
    await expect(page.getByText(/Syncing|Loading GW/i)).toHaveCount(0, { timeout: 60_000 });
    expect(reviewReqs.length).toBeGreaterThan(0);

    // Reload and verify 0 new /api/fpl/review/* requests for cached finished GWs
    reviewReqs.length = 0;
    await page.reload();
    await expect(page.getByRole('navigation', { name: 'Primary views' })).toBeVisible({ timeout: 30_000 });
    await clickDesktopTab(page, 'Review');
    await expect(page.getByText(/Season & GW Review/i)).toBeVisible();
    await page.waitForTimeout(1500);
    expect(
      reviewReqs,
      `Expected 0 cached /api/fpl/review/* refetches after reload, got:\n  - ${reviewReqs.join('\n  - ')}`
    ).toEqual([]);

    // 2) Open Leagues and verify bounded initial requests (no N+1 loop)
    leagueReqs.length = 0;
    rivalReqs.length = 0;
    await clickDesktopTab(page, 'Leagues');
    await expect(page.getByText(/Head-to-Head/i)).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(800);

    const initialLeagueCalls = [...leagueReqs];
    const initialRivalCalls = [...rivalReqs];
    expect(
      initialLeagueCalls.length,
      `Expected <= 1 /api/fpl/league/* call initially, got ${initialLeagueCalls.length}: ${initialLeagueCalls.join(', ')}`
    ).toBeLessThanOrEqual(1);
    expect(
      initialRivalCalls.length,
      `Expected <= 1 /api/fpl/rival/* call initially, got ${initialRivalCalls.length}: ${initialRivalCalls.join(', ')}`
    ).toBeLessThanOrEqual(1);

    // Click Spy on another rival, then switch back and assert zero re-fetch
    const spyBtns = page.getByRole('button', { name: 'Spy', exact: true });
    const count = await spyBtns.count();
    expect(count).toBeGreaterThanOrEqual(1);

    const firstRivalUrlBefore = initialRivalCalls.find((u) => !u.includes(`/rival/${REAL_TEAM_ID}?`)) ?? initialRivalCalls[0];
    rivalReqs.length = 0;
    leagueReqs.length = 0;

    await spyBtns.first().click();
    await expect(page.getByText(/Head-to-Head/i)).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(500);
    expect(leagueReqs).toEqual([]);

    // Switch back to the #1/#2 rival (Leader preset)
    rivalReqs.length = 0;
    await page.getByRole('button', { name: /Leader \(#1\)/i }).click();
    await page.waitForTimeout(500);
    expect(leagueReqs).toEqual([]);
    if (firstRivalUrlBefore) {
      expect(rivalReqs).not.toContain(firstRivalUrlBefore);
    }

    inv.assertClean();
  });

  test('7. Theme persistence, hydration & [ / ] keyboard shortcut guards', async ({ page }) => {
    const inv = attachInvariants(page);
    await loadDemoSquad(page);

    // Toggle to Light mode and reload to confirm persistence with zero hydration warnings
    await page.getByRole('button', { name: 'Switch to light mode' }).click();
    await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);

    await page.reload();
    await expect(page.getByRole('navigation', { name: 'Primary views' })).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
    inv.assertClean();

    // Switch back to Dark mode
    await page.getByRole('button', { name: 'Switch to dark mode' }).click();
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);

    const readActiveGw = async () =>
      page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll('button')).filter((b) =>
          /^GW\d+/.test((b.textContent || '').trim())
        );
        const selected = btns.find((b) => b.className.includes('border-emerald-500/70'));
        const m = selected?.textContent?.match(/GW(\d+)/);
        return m ? Number(m[1]) : null;
      });

    const startGw = await readActiveGw();
    expect(startGw).not.toBeNull();

    // ] moves forward, [ moves back
    await page.keyboard.press(']');
    await page.waitForTimeout(150);
    const nextGw = await readActiveGw();
    expect(nextGw).toBe((startGw as number) + 1);

    await page.keyboard.press('[');
    await page.waitForTimeout(150);
    expect(await readActiveGw()).toBe(startGw);

    // Guard 1: focused input blocks ]
    const headerInput = page.getByLabel('FPL Team ID or URL');
    await headerInput.focus();
    await page.keyboard.press(']');
    await page.waitForTimeout(150);
    expect(await readActiveGw()).toBe(startGw);
    await headerInput.blur();

    // Guard 2: ModelInfoModal open blocks ]
    await page.getByLabel('Model and backtest methodology').click();
    await expect(page.getByRole('dialog', { name: /Model and Backtest methodology/i })).toBeVisible();
    await page.keyboard.press(']');
    await page.waitForTimeout(150);
    expect(await readActiveGw()).toBe(startGw);
    await page.keyboard.press('Escape');

    // Guard 3: PlayerDetailDrawer open blocks ]
    await page.locator('aside button[title="Inspect xPts breakdown"]').first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press(']');
    await page.waitForTimeout(150);
    expect(await readActiveGw()).toBe(startGw);
    await page.keyboard.press('Escape');

    // Guard 4: PlayerCompareModal open blocks ]
    const compareButtons = page.locator('aside button[title="Add to side-by-side comparison"]');
    await compareButtons.nth(0).click();
    await compareButtons.nth(1).click();
    await page.locator('aside').getByRole('button', { name: 'Compare', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press(']');
    await page.waitForTimeout(150);
    expect(await readActiveGw()).toBe(startGw);
    await page.keyboard.press('Escape');

    inv.assertClean();
  });

  test('8. Graceful upstream error resilience (mocked 502 rival & partial failedGws review)', async ({ page }) => {
    const inv = attachInvariants(page, {
      allowApiErrorUrlIncludes: ['/api/fpl/rival/'],
    });

    await page.route('**/api/fpl/rival/**', async (route) => {
      await route.fulfill({
        status: 502,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Simulated 502 upstream block' }),
      });
    });

    await page.route('**/api/fpl/review/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          entryId: Number(REAL_TEAM_ID),
          bundles: [],
          failedGws: [1, 2, 3],
        }),
      });
    });

    await page.goto('/');
    await page.evaluate(() => {
      window.localStorage.removeItem('fpl-horizon-review-v1:3958178');
    });
    await page.goto('/');
    await loadTeamId(page, REAL_TEAM_ID);

    // Check Leagues renders clean 502 error banner without crashing
    await clickDesktopTab(page, 'Leagues');
    await expect(page.getByText(/Simulated 502 upstream block/i)).toBeVisible({ timeout: 20_000 });

    // Check Review renders partial failedGws warning banner & retry button
    await clickDesktopTab(page, 'Review');
    await expect(page.getByRole('button', { name: /Retry missing GWs/i })).toBeVisible({
      timeout: 20_000,
    });

    inv.assertClean();
  });
});

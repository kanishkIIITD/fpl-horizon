import { expect, type Page } from '@playwright/test';

export interface InvariantTracker {
  consoleErrors: string[];
  pageErrors: string[];
  hydrationErrors: string[];
  badResponses: string[];
  assertClean: () => void;
  reset: () => void;
}

export interface TrackOptions {
  /** Allow specific URL substrings to return 4xx/5xx (used only in error resilience tests). */
  allowApiErrorUrlIncludes?: string[];
}

const HYDRATION_PATTERNS = [
  /Hydration failed/i,
  /didn't match/i,
  /Minified React error/i,
  /Text content does not match/i,
];

export function attachInvariants(
  page: Page,
  options: TrackOptions = {}
): InvariantTracker {
  const allow = options.allowApiErrorUrlIncludes ?? [];

  const tracker: InvariantTracker = {
    consoleErrors: [],
    pageErrors: [],
    hydrationErrors: [],
    badResponses: [],
    reset() {
      this.consoleErrors.length = 0;
      this.pageErrors.length = 0;
      this.hydrationErrors.length = 0;
      this.badResponses.length = 0;
    },
    assertClean() {
      const issues: string[] = [];
      if (this.pageErrors.length > 0) {
        issues.push(`Uncaught page errors:\n  - ${this.pageErrors.join('\n  - ')}`);
      }
      if (this.hydrationErrors.length > 0) {
        issues.push(`Hydration errors:\n  - ${this.hydrationErrors.join('\n  - ')}`);
      }
      if (this.consoleErrors.length > 0) {
        issues.push(`Console errors:\n  - ${this.consoleErrors.join('\n  - ')}`);
      }
      if (this.badResponses.length > 0) {
        issues.push(`Unexpected HTTP errors:\n  - ${this.badResponses.join('\n  - ')}`);
      }
      expect(issues, issues.join('\n\n')).toEqual([]);
    },
  };

  page.on('pageerror', (err) => {
    tracker.pageErrors.push(err.message || String(err));
  });

  // Vercel Analytics script only exists on Vercel Edge; stub locally so real 4xx/5xx console errors remain strict
  void page.route('**/_vercel/insights/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: '' })
  );

  page.on('console', (msg) => {
    const text = msg.text();
    if (HYDRATION_PATTERNS.some((re) => re.test(text))) {
      tracker.hydrationErrors.push(text);
    }
    if (msg.type() === 'error') {
      // Ignore console errors generated solely by intentionally mocked HTTP 5xx resources
      if (allow.length > 0 && /Failed to load resource.*status of (4|5)\d\d/i.test(text)) {
        return;
      }
      tracker.consoleErrors.push(text);
    }
  });

  page.on('response', (res) => {
    const status = res.status();
    if (status < 400) return;
    const url = res.url();
    if (allow.some((sub) => url.includes(sub))) return;

    const isLocalApi = url.includes('127.0.0.1:3000/api/fpl/');
    const isLocalStatic =
      url.startsWith('http://127.0.0.1:3000/') && status === 404;

    if (isLocalApi || isLocalStatic) {
      tracker.badResponses.push(`${status} ${url}`);
    }
  });

  return tracker;
}

export async function assertNoHorizontalOverflow(
  page: Page,
  contextLabel: string
): Promise<void> {
  const result = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    result.scrollWidth,
    `Horizontal overflow on ${contextLabel}: scrollWidth=${result.scrollWidth} > innerWidth=${result.innerWidth}`
  ).toBeLessThanOrEqual(result.innerWidth + 1);
}

export async function assertNoBrokenImages(
  page: Page,
  contextLabel: string
): Promise<void> {
  // Wait briefly for visible images to settle or trigger onError fallback
  await page.waitForTimeout(400);
  const broken = await page.evaluate(() => {
    const imgs = Array.from(document.querySelectorAll('img'));
    const bad: string[] = [];
    for (const img of imgs) {
      const style = window.getComputedStyle(img);
      const rect = img.getBoundingClientRect();
      const visible =
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        rect.width > 0 &&
        rect.height > 0;
      if (visible && img.complete && img.naturalWidth === 0) {
        bad.push(img.currentSrc || img.src || '(no src)');
      }
    }
    return bad;
  });
  expect(
    broken,
    `Broken visible images on ${contextLabel}:\n  - ${broken.join('\n  - ')}`
  ).toEqual([]);
}

export async function assertScrollUnlocked(
  page: Page,
  contextLabel: string
): Promise<void> {
  const overflow = await page.evaluate(
    () => window.getComputedStyle(document.body).overflow
  );
  expect(
    overflow,
    `Body scroll lock leaked after ${contextLabel}: overflow="${overflow}"`
  ).not.toBe('hidden');
}

export async function loadDemoSquad(page: Page): Promise<void> {
  await page.goto('/');
  const demoBtn = page.getByRole('button', { name: /Load Demo Squad/i });
  await expect(demoBtn).toBeVisible({ timeout: 30_000 });
  await demoBtn.click();
  await expect(page.getByRole('navigation', { name: 'Primary views' })).toBeVisible();
}

export async function loadTeamId(page: Page, entryId: string): Promise<void> {
  const headerInput = page.getByLabel('FPL Team ID or URL');
  const heroInput = page.getByLabel('Enter FPL Team ID');

  if (await heroInput.isVisible().catch(() => false)) {
    await heroInput.fill(entryId);
    await page.getByRole('button', { name: 'Import Squad' }).click();
  } else {
    await headerInput.fill(entryId);
    await page.getByRole('button', { name: 'Load', exact: true }).click();
  }
  await expect(page.getByRole('navigation', { name: 'Primary views' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText(/LOST's Team/).first()).toBeVisible({ timeout: 30_000 });
}

export async function clickDesktopTab(page: Page, label: string): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Primary views' })
    .getByRole('button', { name: label, exact: true })
    .click();
}

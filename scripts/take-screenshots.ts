/**
 * Takes the screenshots in docs/screenshots, from the samples only. Start the app first, then run:
 *
 *   node scripts/take-screenshots.ts http://localhost:3000
 */
import { chromium } from "@playwright/test";

const base = process.argv[2] ?? "http://localhost:3000";
const browser = await chromium.launch({ channel: "chrome" });

async function shoot(name: string, path: string, options: { dark?: boolean; phone?: boolean }, act?: (page: import("@playwright/test").Page) => Promise<void>) {
  const context = await browser.newContext({ viewport: options.phone ? { width: 390, height: 780 } : { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: options.dark ? "dark" : "light", timezoneId: "UTC" });
  const page = await context.newPage();
  await page.goto(base + path);
  await page.waitForTimeout(2300);
  await act?.(page);
  await page.waitForTimeout(900);
  await page.screenshot({ path: `docs/screenshots/${name}.png` });
  await context.close();
}

await shoot("home", "/", {});
await shoot("overview", "/session?sample=parallel-agents", {}, async page => {
  await page.getByRole("heading", { name: "Where it failed" }).scrollIntoViewIfNeeded();
});
await shoot("first-error", "/session?sample=parallel-agents", {}, async page => {
  await page.getByRole("button", { name: "First error" }).click();
});
await shoot("diff-dark", "/session?sample=bug-fix", { dark: true }, async page => {
  await page.getByRole("treeitem", { name: /^Edit fares\/fare.ts/ }).first().click();
});
await shoot("search", "/session?sample=failed-deploy", {}, async page => {
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("migration");
});
await shoot("phone", "/session?sample=bug-fix", { phone: true }, async page => {
  await page.getByRole("button", { name: "First error" }).click();
});
await browser.close();

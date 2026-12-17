/**
 * Draws the link preview and the home screen icon with the fonts and colors of the app. Start the app first, then run:
 *
 *   node scripts/render-brand-images.ts http://localhost:3000
 */
import { chromium } from "@playwright/test";

const base = process.argv[2] ?? "http://localhost:3000";
const STEPS = [22, 34, 18, 46, 30, 24, 58, 38, 20, 28, 44, 66, 32, 22, 26, 50, 36, 18, 42, 74, 40, 28, 20, 34, 54, 30, 24, 46, 62, 38, 22, 30, 48, 26, 18, 40, 100, 34, 22, 28, 56, 44, 30, 20, 36, 52, 70, 34, 24, 18, 42, 30];
const FAILED = 36;

const line = STEPS.map((height, index) => `<i style="height:${height}%;background:${index === FAILED ? "var(--danger)" : "var(--foreground)"};opacity:${index <= FAILED ? 1 : 0.28}"></i>`).join("");
const mark = (size: number) => `<svg width="${size}" height="${size}" viewBox="0 0 22 22" fill="currentColor"><rect x="1" y="8" width="2.5" height="6" rx="1.25"/><rect x="5.4" y="5" width="2.5" height="12" rx="1.25"/><rect x="9.8" y="9" width="2.5" height="4" rx="1.25"/><rect x="14.2" y="2" width="2.5" height="18" rx="1.25" fill="var(--danger)"/><rect x="18.6" y="7" width="2.5" height="8" rx="1.25"/></svg>`;

const PREVIEW = `
  <style>
    body { margin: 0; background: var(--background); color: var(--foreground) }
    .card { display: grid; box-sizing: border-box; width: 1200px; height: 630px; grid-template-rows: auto 1fr auto; padding: 64px 72px 60px }
    .brand { display: flex; align-items: center; gap: 14px; font: 500 30px var(--font-body); letter-spacing: -.01em }
    h1 { align-self: center; max-width: 15ch; margin: 0; font: 500 84px/1.02 var(--font-display); letter-spacing: -.035em; text-wrap: balance }
    .line { display: flex; height: 132px; align-items: center; justify-content: space-between }
    .line i { display: block; width: 8px; border-radius: 8px }
  </style>
  <div class="card"><div class="brand">${mark(40)}Replayline</div><h1>See what your coding agent did, spent and broke</h1><div class="line">${line}</div></div>`;

const ICON = `<style>body { margin: 0 } .icon { display: grid; width: 180px; height: 180px; place-items: center; background: var(--background); color: var(--foreground) }</style><div class="icon">${mark(116)}</div>`;

const browser = await chromium.launch({ channel: "chrome" });
async function draw(html: string, size: { width: number; height: number }, path: string) {
  const page = await browser.newPage({ viewport: size, colorScheme: "dark" });
  await page.goto(base);
  await page.evaluate(content => { document.body.innerHTML = content; scrollTo(0, 0); }, html);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({ path });
  await page.close();
}
await draw(PREVIEW, { width: 1200, height: 630 }, "src/app/opengraph-image.png");
await draw(ICON, { width: 180, height: 180 }, "src/app/apple-icon.png");
await browser.close();

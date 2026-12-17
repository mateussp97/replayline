import { expect, test } from "@playwright/test";

test("fits a phone, and a step opens over the timeline", async ({ page }) => {
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await page.goto("/");
  expect(await overflow()).toBe(0);
  const area = page.getByRole("button", { name: "Choose file" });
  const box = await area.boundingBox();
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);

  await page.getByRole("link", { name: "Bug fix" }).click();
  await expect(page.getByRole("heading", { name: "Fix rounding in ferry fares", level: 2 })).toBeVisible();
  expect(await overflow()).toBe(0);
  await page.getByRole("button", { name: "First error" }).click();
  await expect(page.getByRole("tabpanel")).toContainText("expected 12.125 to be 1213");
  await page.getByRole("button", { name: "Back to the overview" }).click();
  await expect(page.getByRole("tabpanel")).toHaveCount(0);
});

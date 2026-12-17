import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const SAMPLE = "public/samples/failed-deploy/5a1e0000-0000-4000-8000-000000000002.jsonl";

const timeline = (page: Page) => page.getByRole("tree", { name: /Timeline/ });
const panel = (page: Page) => page.locator('[role="tabpanel"][data-state="active"]');
const selected = (page: Page) => page.getByRole("treeitem", { selected: true });

async function openSample(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("link", { name }).click();
  await expect(timeline(page)).toHaveAttribute("aria-busy", "false");
}

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.map(violation => `${violation.id}: ${violation.nodes.map(node => node.target.join(" ")).slice(0, 4).join(" | ")}`)).toEqual([]);
}

test("opens a sample, goes to the first error and reads the diff of an edit", async ({ page }) => {
  await openSample(page, "Bug fix");
  await expect(page.getByRole("heading", { name: "Fix rounding in ferry fares", level: 2 })).toBeVisible();

  await page.getByRole("button", { name: "First error" }).click();
  await expect(page.getByRole("heading", { name: /Bash\s*Exit code 1/ })).toBeVisible();
  await expect(panel(page)).toContainText("expected 12.125 to be 1213");

  await page.getByRole("treeitem", { name: /^Edit fares\/fare.ts took/ }).click();
  const diff = page.getByRole("group", { name: "Changes in fares/fare.ts" });
  await expect(diff).toContainText("Math.round(base * CHILD_DISCOUNT)");
  await page.getByRole("radio", { name: "One column" }).or(page.getByRole("button", { name: "One column" })).first().click();
  await expect(diff).toHaveAttribute("data-layout", "unified");
});

test("opens a file chosen from the disk", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Session file").setInputFiles(SAMPLE);
  await expect(page).toHaveURL(/\/session$/);
  await expect(page.getByRole("heading", { name: "Deploy fails on a missing column", level: 2 })).toBeVisible();
});

test("opens a file dropped on the home page", async ({ page }) => {
  await page.goto("/");
  const data = await page.evaluateHandle(async () => {
    const response = await fetch("/samples/bug-fix/5a1e0000-0000-4000-8000-000000000001.jsonl");
    const transfer = new DataTransfer();
    transfer.items.add(new File([await response.blob()], "session.jsonl"));
    return transfer;
  });
  const area = page.getByRole("group", { name: "Open a session" });
  // The page is static, so it is on screen a moment before it listens for drops.
  await expect(async () => {
    await area.dispatchEvent("dragenter", { dataTransfer: data });
    await area.dispatchEvent("dragover", { dataTransfer: data });
    await expect(page.getByText("Drop to open")).toBeVisible({ timeout: 500 });
    await expect(page.locator("[data-mood]")).toHaveAttribute("data-mood", "hungry");
  }).toPass();
  await area.dispatchEvent("drop", { dataTransfer: data });
  await expect(timeline(page)).toBeVisible();
});

test("lists the sessions when there is more than one", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Session file").setInputFiles([SAMPLE, "public/samples/bug-fix/5a1e0000-0000-4000-8000-000000000001.jsonl"]);
  await expect(page.getByRole("heading", { name: "Choose a session" })).toBeVisible();
  await page.getByRole("button", { name: /Fix rounding in ferry fares/ }).click();
  await expect(timeline(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Fix rounding in ferry fares", level: 2 })).toBeVisible();
});

test("explains a file that is not a session, and an empty one", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Only Claude Code sessions for now")).toBeVisible();
  const input = page.getByLabel("Session file");
  await input.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await expect(page.getByRole("alert").filter({ hasText: "not a session" })).toBeVisible();
  await expect(page.locator("[data-mood]")).toHaveAttribute("data-mood", "sad");
  await input.setInputFiles({ name: "empty.jsonl", mimeType: "application/jsonl", buffer: Buffer.alloc(0) });
  await expect(page.getByRole("alert").filter({ hasText: "is empty" })).toBeVisible();
});

test("works from the keyboard alone", async ({ page }) => {
  await page.goto("/session?sample=parallel-agents");
  await expect(timeline(page)).toHaveAttribute("aria-busy", "false");
  for (let i = 0; i < 20 && !(await timeline(page).evaluate(node => node === document.activeElement)); i += 1) await page.keyboard.press("Tab");
  await expect(selected(page)).toHaveAccessibleName(/^Prompt Every form/);

  for (let i = 0; i < 3; i += 1) await page.keyboard.press("ArrowDown");
  await expect(selected(page)).toHaveAccessibleName(/^Agent Map checkout and fare forms/);
  await page.keyboard.press("ArrowRight");
  await expect(selected(page)).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("ArrowDown");
  await expect(selected(page)).toHaveAttribute("aria-level", "2");
  await page.keyboard.press("ArrowLeft");
  await expect(selected(page)).toHaveAccessibleName(/^Agent Map checkout/);
  await page.keyboard.press("ArrowLeft");
  await expect(selected(page)).toHaveAttribute("aria-expanded", "false");

  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Agent", level: 2 })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(timeline(page)).toBeFocused();
  await expect(page.getByRole("heading", { name: "Validate every form with one schema", level: 2 })).toBeVisible();
  await expect(selected(page)).toHaveAccessibleName(/^Agent Map checkout/);

  await page.keyboard.press("e");
  await expect(selected(page)).toHaveAccessibleName(/^Bash .*failed Exit code 1/);
  const first = await selected(page).getAttribute("id");
  await page.keyboard.press("e");
  await expect(selected(page)).not.toHaveAttribute("id", first ?? "");
  await page.keyboard.press("Shift+E");
  await expect(selected(page)).toHaveAttribute("id", first ?? "");
});

test("finds text inside a subagent from the command palette", async ({ page }) => {
  await openSample(page, "Parallel subagents");
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox").fill("which used to be optional");
  await page.getByRole("option", { name: /which used to be optional/ }).first().click();
  await expect(selected(page)).toHaveAccessibleName(/^Reply One finding: the fares form/);
  await expect(panel(page)).toContainText("which used to be optional");
});

test("moves through the activity chart without pushing the panel sideways", async ({ page }) => {
  await openSample(page, "Parallel subagents");
  const chart = page.getByRole("group", { name: /^Activity, \d+ rows/ });
  await chart.scrollIntoViewIfNeeded();
  const box = await chart.boundingBox();
  if (!box) throw new Error("the chart is not on screen");
  const sideways = () => page.getByRole("region", { name: "Validate every form with one schema" }).evaluate(node => node.scrollWidth - node.clientWidth);

  expect(await sideways()).toBe(0);
  for (const share of [0.3, 0.6, 0.85]) {
    await page.mouse.move(box.x + box.width * share, box.y + 40);
    await expect(page.getByText("Whole session")).toHaveCount(0);
    expect(await sideways()).toBe(0);
  }
  await page.mouse.move(box.x + box.width / 2, box.y - 60);
  await expect(page.getByText("Whole session")).toBeVisible();
  expect(await sideways()).toBe(0);
});

test("filters by tool and jumps to a step number", async ({ page }) => {
  await openSample(page, "Failed deploy");
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox").fill("only read");
  await page.getByRole("option", { name: /Only Read/ }).click();
  await expect(page.getByRole("treeitem")).toHaveCount(2);

  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox").fill("#3");
  await page.getByRole("option", { name: /^Step 3/ }).click();
  await expect(selected(page)).toBeVisible();
  expect(await page.getByRole("treeitem").count()).toBeGreaterThan(10);
});

test("hides secrets until the person asks to see them", async ({ page }) => {
  await openSample(page, "Failed deploy");
  await page.getByRole("treeitem", { name: /cat .env.staging/ }).click();
  await expect(panel(page)).toContainText("SESSION_SECRET=[hidden secret value]");
  await expect(panel(page)).not.toContainText("made-up-value-for-this-sample");
  await page.getByRole("switch", { name: "Hide secrets" }).click();
  await expect(panel(page)).toContainText("made-up-value-for-this-sample");
  await page.getByRole("switch", { name: "Hide secrets" }).click();
  await expect(panel(page)).not.toContainText("made-up-value-for-this-sample");
});

test("shows a broken line and an unknown type as raw", async ({ page }) => {
  await openSample(page, "Failed deploy");
  await page.getByRole("treeitem", { name: /^weather-report/ }).click();
  await expect(panel(page)).toContainText("A line type this viewer does not know");
  await expect(page.getByRole("treeitem", { name: /^Broken line/ })).toBeVisible();
});

test("forgets the session on reload, and says so", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Session file").setInputFiles(SAMPLE);
  await expect(timeline(page)).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "No session is open" })).toBeVisible();
});

test("links to the source code", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "GitHub" })).toHaveAttribute("href", "https://github.com/mateussp97/replayline");
});

test("never connects to another site", async ({ page, baseURL }) => {
  const outside: string[] = [];
  page.on("request", request => {
    const url = request.url();
    if (!url.startsWith(baseURL ?? "") && !url.startsWith("data:") && !url.startsWith("blob:")) outside.push(url);
  });
  await page.goto("/");
  await page.getByLabel("Session file").setInputFiles(SAMPLE);
  await page.getByRole("button", { name: "First error" }).click();
  await expect(panel(page)).toBeVisible();
  expect(outside).toEqual([]);
  // The browser itself refuses, so even a bug could not send the session away.
  const blocked = await page.evaluate(() => fetch("https://example.com/").then(() => false, () => true));
  expect(blocked).toBe(true);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`meets WCAG AA in ${colorScheme} mode`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme, reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto("/");
    await expectAccessible(page);
    await openSample(page, "Failed deploy");
    await expect(page.getByRole("heading", { name: "Where it failed" })).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("treeitem", { name: /^Edit migrations\/0035/ }).click();
    await expect(page.getByRole("group", { name: /Changes in/ })).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("tab", { name: "Conversation" }).click();
    await expect(panel(page)).toContainText("One test asks every migration to run twice");
    // Contrast is measured on what is painted, so the tab has to finish fading in.
    await expect(panel(page)).toHaveCSS("opacity", "1");
    await expectAccessible(page);
    await context.close();
  });
}

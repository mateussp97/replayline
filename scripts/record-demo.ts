/**
 * Records the demo in docs/demo.mp4 and docs/demo.gif, from the sample sessions only. It needs Chrome and ffmpeg.
 * Start a production build first, then run:
 *
 *   node scripts/record-demo.ts http://localhost:3000
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Locator, type Page } from "@playwright/test";

const base = process.argv[2] ?? "http://localhost:3000";
const SAMPLE = "parallel-agents";
const VIEW = { width: 1280, height: 720 };
const SCALE = 2;
const FADE = 0.6;

interface Point {
  x: number;
  y: number;
}

/** Everything the page needs to act out a drag: a pointer, the files it carries, and a folder that reads like a real one. */
async function installStage(page: Page): Promise<void> {
  await page.evaluate(async sample => {
    const manifest = (await (await fetch("/samples/manifest.json")).json()) as Record<string, string[]>;
    const files = await Promise.all((manifest[sample] ?? []).map(async path => ({ path, blob: await (await fetch(`/samples/${sample}/${path}`)).blob() })));

    type Entry = { name: string; isFile: boolean; isDirectory: boolean; file?: (done: (file: File) => void) => void; createReader?: () => { readEntries: (done: (entries: Entry[]) => void) => void } };
    const build = (prefix: string): Entry[] => {
      const names = [...new Set(files.filter(file => file.path.startsWith(prefix)).map(file => file.path.slice(prefix.length).split("/")[0] ?? ""))];
      return names.map(name => {
        const exact = files.find(file => file.path === prefix + name);
        if (exact) return { name, isFile: true, isDirectory: false, file: done => done(new File([exact.blob], name)) };
        return { name, isFile: false, isDirectory: true, createReader: () => { let given = false; return { readEntries: done => { done(given ? [] : build(`${prefix}${name}/`)); given = true; } }; } };
      });
    };
    const roots = build("");
    const carried = new DataTransfer();
    roots.forEach(root => carried.items.add(new File([files.find(file => file.path === root.name)?.blob ?? ""], root.name)));
    let index = 0;
    DataTransferItem.prototype.webkitGetAsEntry = function () { return (roots[index++] ?? null) as unknown as FileSystemEntry; };

    const stage = document.createElement("div");
    stage.style.cssText = "position:fixed;inset:0;z-index:2147483647;pointer-events:none;font:500 13px var(--font-inter),sans-serif";
    stage.innerHTML = `
      <div data-hand style="position:absolute;top:0;left:0;will-change:transform">
        <div data-cargo style="position:absolute;top:16px;left:14px;display:grid;gap:6px;transform-origin:0 0;transition:opacity .18s,transform .18s">
          ${["5a1e0000.jsonl", "5a1e0000"].map((name, i) => `<div style="display:flex;align-items:center;gap:8px;width:max-content;padding:8px 12px;border:1px solid #d4d4d4;border-radius:10px;background:#fff;color:#111;box-shadow:0 10px 28px rgb(0 0 0/.16)">${i ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#555" stroke-width="1.75"><path d="M3 6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>' : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#555" stroke-width="1.75"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9ZM14 3v6h6"/></svg>'}${name}</div>`).join("")}
        </div>
        <svg width="22" height="26" viewBox="0 0 22 26" style="position:absolute;top:-2px;left:-2px;filter:drop-shadow(0 1px 2px rgb(0 0 0/.35))"><path d="M3 2.5v17.2l4.4-4 2.9 6.6 3-1.3-2.9-6.5h6.2Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>
      </div>`;
    document.documentElement.append(stage);

    const hand = stage.querySelector<HTMLElement>("[data-hand]");
    const cargo = stage.querySelector<HTMLElement>("[data-cargo]");
    const at = { x: innerWidth + 40, y: innerHeight * 0.75 };
    const place = () => { if (hand) hand.style.transform = `translate(${at.x}px, ${at.y}px)`; };
    place();
    const drag = (type: string, target: Element) => target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: carried, clientX: at.x, clientY: at.y }));
    let over: Element | null = null;

    Object.assign(window, {
      stageMove: (x: number, y: number, ms: number, carrying: boolean) => new Promise<void>(done => {
        const from = { ...at };
        const start = performance.now();
        const step = (now: number) => {
          const t = Math.min(1, Math.max(0, (now - start) / ms));
          const eased = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
          at.x = from.x + (x - from.x) * eased;
          at.y = from.y + (y - from.y) * eased + Math.sin(Math.PI * t) * -18;
          place();
          if (carrying) {
            const target = document.elementFromPoint(at.x, at.y)?.closest('[aria-label="Open a session"]') ?? null;
            if (target && !over) drag("dragenter", target);
            if (target) drag("dragover", target);
            over = target;
          }
          if (t < 1) requestAnimationFrame(step);
          else done();
        };
        requestAnimationFrame(step);
      }),
      stageDrop: () => {
        if (cargo) Object.assign(cargo.style, { opacity: "0", transform: "scale(.7)" });
        if (over) drag("drop", over);
      },
      stagePress: () => { hand?.lastElementChild?.animate([{ scale: 1 }, { scale: 0.82 }, { scale: 1 }], { duration: 220 }); },
    });
  }, SAMPLE);
}

type Stage = Window & { stageMove: (x: number, y: number, ms: number, carrying: boolean) => Promise<void>; stageDrop: () => void; stagePress: () => void };

const centre = async (target: Locator): Promise<Point> => {
  const box = await target.boundingBox();
  if (!box) throw new Error("the target is not on screen");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
const move = (page: Page, to: Point, ms: number, carrying = false) => page.evaluate(([x, y, time, carry]) => (window as unknown as Stage).stageMove(x, y, time, carry), [to.x, to.y, ms, carrying] as const);

async function click(page: Page, target: Locator, ms: number, at?: (box: Point) => Point): Promise<void> {
  const middle = await centre(target);
  const point = at ? at(middle) : middle;
  await move(page, point, ms);
  await page.mouse.move(point.x, point.y);
  await page.evaluate(() => (window as unknown as Stage).stagePress());
  await page.waitForTimeout(90);
  await page.mouse.click(point.x, point.y);
}

const work = mkdtempSync(join(tmpdir(), "replayline-demo-"));
const browser = await chromium.launch({ channel: "chrome" });
try {
  const context = await browser.newContext({ viewport: VIEW, deviceScaleFactor: SCALE, colorScheme: "light", timezoneId: "UTC" });
  const page = await context.newPage();
  await page.goto(base);
  // Scroll before recording, so the headline and the drop area share the frame.
  await page.evaluate(() => { document.documentElement.style.scrollbarWidth = "none"; scrollTo(0, 96); });
  await installStage(page);
  await page.waitForTimeout(2600);

  const frames: { file: string; time: number }[] = [];
  const session = await context.newCDPSession(page);
  session.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    const file = join(work, `${String(frames.length).padStart(5, "0")}.jpg`);
    writeFileSync(file, Buffer.from(data, "base64"));
    frames.push({ file, time: metadata.timestamp ?? 0 });
    void session.send("Page.screencastFrameAck", { sessionId });
  });
  await session.send("Page.startScreencast", { format: "jpeg", quality: 96, maxWidth: VIEW.width * SCALE, maxHeight: VIEW.height * SCALE, everyNthFrame: 1 });

  await page.waitForTimeout(500);
  const area = page.getByRole("group", { name: "Open a session" });
  const middle = await centre(area);
  await move(page, { x: middle.x - 210, y: middle.y - 70 }, 1300, true);
  await move(page, { x: middle.x + 60, y: middle.y - 40 }, 900, true);
  await page.waitForTimeout(250);
  await page.evaluate(() => (window as unknown as Stage).stageDrop());
  await page.getByRole("heading", { name: "Where it failed" }).waitFor();
  await page.waitForTimeout(3100);

  await click(page, page.getByRole("button", { name: "First error" }), 900);
  await page.getByRole("tabpanel").waitFor();
  await page.waitForTimeout(3200);

  const failed = page.getByRole("treeitem", { selected: true });
  const row = Number(await failed.getAttribute("aria-posinset"));
  const edit = page.locator(`[role="treeitem"][aria-posinset]`).filter({ hasText: /^.*Edit.*checkout\/schema\.ts/ }).filter({ visible: true });
  const all = await edit.all();
  let next = all[0];
  for (const candidate of all) if (Number(await candidate.getAttribute("aria-posinset")) > row) { next = candidate; break; }
  if (!next) throw new Error("there is no edit after the error");
  await click(page, next, 900, point => ({ x: point.x - 120, y: point.y }));
  await page.getByRole("group", { name: /Changes in/ }).waitFor();
  await move(page, { x: VIEW.width * 0.76, y: VIEW.height * 0.78 }, 900);
  await page.waitForTimeout(2300);
  const stoppedAt = Date.now() / 1000;
  await session.send("Page.stopScreencast");

  // Frames arrive only when something changes, so each one stays until the next.
  const list = frames.map((frame, index) => `file '${frame.file}'\nduration ${Math.max(0.001, (frames[index + 1]?.time ?? stoppedAt) - frame.time).toFixed(4)}`);
  writeFileSync(join(work, "frames.txt"), `${list.join("\n")}\nfile '${frames.at(-1)?.file}'\n`);
  const run = (...args: string[]) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args]);
  const flat = join(work, "flat.mp4");
  run("-f", "concat", "-safe", "0", "-i", join(work, "frames.txt"), "-vf", "scale=1920:1080:flags=lanczos,fps=60,format=yuv420p", "-c:v", "libx264", "-crf", "12", "-preset", "fast", flat);
  const length = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", flat]).toString());

  // The end fades into the first second, and the cut lands on the same picture, so the loop has no seam.
  run("-i", flat, "-filter_complex",
    `[0]split[a][b];[a]trim=start=${FADE},setpts=PTS-STARTPTS[body];[b]trim=end=${FADE},setpts=PTS-STARTPTS[head];[body][head]xfade=transition=fade:duration=${FADE}:offset=${(length - 2 * FADE).toFixed(3)},format=yuv420p[out]`,
    "-map", "[out]", "-an", "-c:v", "libx264", "-crf", "19", "-preset", "slow", "-movflags", "+faststart", "docs/demo.mp4");
  run("-i", "docs/demo.mp4", "-filter_complex", "fps=12,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=224:stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle", "-loop", "0", "docs/demo.gif");
  console.log(`${frames.length} frames, ${(length - FADE).toFixed(1)} s`);
} finally {
  await browser.close();
  rmSync(work, { recursive: true, force: true });
}

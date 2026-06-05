import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const BASE_URL = "http://localhost:8080";
const SCREENSHOT_DIR = path.resolve(process.cwd(), "screenshots");

const SHOTS = [
  { file: "01-home.png", tab: "Home", description: "Home page with all places chips" },
  { file: "02-dashboard-table.png", tab: "Dashboard", description: "Dashboard table with filters and scores" },
  { file: "03-dashboard-cards-dark.png", tab: "Dashboard", description: "Card view and dark theme" },
  { file: "04-docs.png", tab: "Docs", description: "Docs tab showing project documentation" },
  { file: "05-screenshots.png", tab: "Screenshots", description: "Screenshots tab gallery" }
];

async function ensureDir() {
  await fs.mkdir(SCREENSHOT_DIR, { recursive: true });
}

async function screenshot(page, file) {
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, file), fullPage: true });
}

async function run() {
  await ensureDir();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });

  await page.goto(BASE_URL, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);

  await page.getByRole("button", { name: "Home" }).click();
  await page.waitForTimeout(350);
  await screenshot(page, "01-home.png");

  await page.getByRole("button", { name: "Dashboard" }).click();
  await page.waitForTimeout(350);
  await screenshot(page, "02-dashboard-table.png");

  await page.getByRole("button", { name: "Cards" }).click();
  await page.getByRole("button", { name: "Dark Theme" }).click();
  await page.waitForTimeout(350);
  await screenshot(page, "03-dashboard-cards-dark.png");

  await page.getByRole("button", { name: "Docs" }).click();
  await page.waitForTimeout(350);
  await screenshot(page, "04-docs.png");

  await page.getByRole("button", { name: "Screenshots" }).click();
  await page.waitForTimeout(350);
  await screenshot(page, "05-screenshots.png");

  await browser.close();

  const manifest = SHOTS.map((shot) => ({
    file: shot.file,
    title: shot.tab,
    description: shot.description
  }));
  await fs.writeFile(
    path.join(SCREENSHOT_DIR, "manifest.json"),
    JSON.stringify(manifest, null, 2),
    "utf8"
  );
  console.log(`Saved ${manifest.length} screenshots and manifest.`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

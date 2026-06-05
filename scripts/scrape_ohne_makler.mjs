#!/usr/bin/env node
// Playwright scraper for ohne-makler.net (no-broker listings).
// Usage:
//   node scripts/scrape_ohne_makler.mjs                          # default search
//   node scripts/scrape_ohne_makler.mjs --search <url>           # custom search URL
//   node scripts/scrape_ohne_makler.mjs --ids 89432,90100        # specific listing IDs

import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUTPUT_PATH = path.join(ROOT, "data", "listings_ohne_makler.json");
const MULTI_SOURCE_PATH = path.join(ROOT, "data", "listings_multi_source.json");
const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

// Default: buy in Frankfurt/Offenbach area
const DEFAULT_CITIES = ["Offenbach (Main)", "Frankfurt am Main"];

const SLEEP_MS = 1400;
const MAX_LISTINGS = 40;

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function parseNumber(str) {
  if (!str) return null;
  // German format: 349.000 € (dot = thousands sep, comma = decimal)
  // Remove currency symbols, spaces; replace . thousands sep before converting comma decimal
  const cleaned = str.replace(/[€m²\s]/g, "")
    .replace(/\.(?=\d{3}(?:[^\d]|$))/g, "")  // remove dot used as thousands separator
    .replace(",", ".");
  const n = parseFloat(cleaned);
  return isNaN(n) ? null : Number.isInteger(n) ? n : Math.round(n * 100) / 100;
}

async function extractListing(page, url) {
  const data = { url, source: "ohne-makler" };
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForSelector("h1, .price, [class*='price']", { timeout: 8000 }).catch(() => {});
    await sleep(900);

    const extracted = await page.evaluate(() => {
      const body = document.body.innerText;

      // Helper: find label then grab value on same/next line
      function after(label) {
        const re = new RegExp(label + "[:\\s\\t]*([^\\n]+)", "i");
        const m = body.match(re);
        return m ? m[1].trim() : null;
      }
      // Find value immediately after label on its own line (ohne-makler uses label\nvalue layout)
      function nextLine(label) {
        const lines = body.split("\n").map(l => l.trim()).filter(Boolean);
        for (let i = 0; i < lines.length - 1; i++) {
          if (lines[i].toLowerCase().replace(/:$/, "") === label.toLowerCase()) {
            return lines[i + 1];
          }
        }
        return null;
      }

      const title = document.querySelector("h1")?.innerText?.trim();

      // Price: standalone line like "349.000 €" after title
      const priceM = body.match(/\n([\d\.]+(?:,\d+)?)\s*€(?:\s*\n|$)/);
      const priceText = priceM ? priceM[1] + " €" : after("Kaufpreis");

      // Address: line with street + postal code pattern
      const addrM = body.match(/([A-Za-zÄÖÜäöüß][A-Za-zÄÖÜäöüß\s\.\-]+\d+[A-Za-z]?),\s*(\d{5})\s+([A-Za-zÄÖÜäöüß][A-Za-zÄÖÜäöüß\s\-]+)/);
      const address = addrM ? `${addrM[1].trim()}, ${addrM[2]} ${addrM[3].trim()}` : null;

      // Rooms & size from the key-facts block (shows as "3\nZimmer\n81 m²\nWohnfläche")
      const roomsM = body.match(/\n(\d[\d,\.]*)\s*\nZimmer/);
      const sizeM = body.match(/(\d[\d,\.]*)\s*m²\s*\nWohnfläche/);

      const size   = nextLine("Wohnfläche") || (sizeM ? sizeM[1] + " m²" : null);
      const rooms  = nextLine("Zimmer") || (roomsM ? roomsM[1] : null);
      const year   = nextLine("Baujahr") || after("Baujahr");
      const hausgeld = after("Hausgeld mtl\\.") || nextLine("Hausgeld");
      const condition = nextLine("Zustand") || after("Zustand");
      const floor    = nextLine("Stockwerk") || nextLine("Etage");
      const heating  = nextLine("Heizung") || nextLine("Heizungsart");
      const energyClass = nextLine("Energieeffizienzklasse");

      // Property type from page
      const propType = nextLine("Objektart") || nextLine("Objekttyp");

      // Description: longest paragraph-like block
      const desc = body.slice(0, 1500).split(/\n{2,}/).find(p => p.length > 100 && !p.includes("€"))?.slice(0, 400);

      return { title, priceText, address, size, rooms, year, hausgeld, condition, floor, heating, energyClass, propType, desc };
    });

    data.title = extracted.title;
    data.price = parseNumber(extracted.priceText);
    data.address = extracted.address;
    data.sizeM2 = parseNumber(extracted.size);
    data.rooms = parseNumber(extracted.rooms);
    data.yearBuilt = parseNumber(extracted.year);
    data.hausgeld = parseNumber(extracted.hausgeld);
    data.condition = extracted.condition;
    data.floor = extracted.floor;
    data.heatingType = extracted.heating;
    data.energyClass = extracted.energyClass;
    data.description = extracted.desc;

    // Property type
    if (extracted.propType) {
      data.propertyType = extracted.propType;
    } else if (extracted.title) {
      const t = extracted.title.toLowerCase();
      data.propertyType = t.includes("wohnung") || t.includes("apartment") ? "Wohnung"
        : t.includes("haus") || t.includes("villa") ? "Haus"
        : t.includes("doppelhaus") ? "Doppelhaushälfte"
        : t.includes("reihenhaus") ? "Reihenhaus"
        : "Immobilie";
    }

    // City from address (street, 63071 Offenbach (Offenbach am Main))
    if (data.address) {
      // Match postal code + city, strip parenthetical
      const m = data.address.match(/(\d{5})\s+([A-Za-zÄÖÜäöüß][A-Za-zÄÖÜäöüß\-\s]+?)(?:\s*\(|,|$)/);
      if (m) { data.city = m[2].trim(); data.postalCode = m[1]; }
    }
    // Fallback: city from page title / heading breadcrumb (not nav)
    if (!data.city) {
      const cityFromPage = await page.evaluate(() => {
        // ohne-makler shows breadcrumb like: Immobilien > Hessen > Kreis Offenbach > Offenbach - Stadtteil
        const crumbEl = document.querySelector('[class*=breadcrumb]');
        if (!crumbEl) return null;
        const crumbLinks = Array.from(crumbEl.querySelectorAll('a,span')).map(e => e.innerText.trim()).filter(t => t.length > 2);
        // Skip non-German entries: stop at country names or site name
        const SKIP = ['immobilien', 'tschechien', 'österreich', 'schweiz', 'ohne-makler', 'deutschland'];
        const valid = crumbLinks.filter(t => !SKIP.some(s => t.toLowerCase().includes(s)));
        // The city is after "Hessen" and before the last (district) entry
        const hessenIdx = valid.findIndex(t => t.toLowerCase() === 'hessen');
        if (hessenIdx >= 0 && valid[hessenIdx + 1]) {
          // Could be "Kreis Offenbach (Stadt)" or "Offenbach (Main)"
          const raw = valid[hessenIdx + 1].replace(/^Kreis\s+/i, "").replace(/\s*\([^)]+\)/, "").trim();
          return raw || null;
        }
        return null;
      });
      if (cityFromPage) data.city = cityFromPage;
    }
    // Final fallback: extract from address
    if (!data.city && data.address) {
      const m = data.address.match(/(\d{5})\s+([A-Za-zÄÖÜäöüß][A-Za-zÄÖÜäöüß\-]+)/);
      if (m) data.city = m[2];
    }
    data.state = "Hessen";

    // Estimate fees (ohne-makler = no broker fee!)
    if (data.price) {
      data.brokerFee = 0;
      data.notaryFee = Math.round(data.price * 0.015);
      data.transferTax = Math.round(data.price * 0.06);
      data.landRegistryFee = Math.round(data.price * 0.005);
      data.feesEstimated = true;
    }

    console.log(`[om] ✓ ${data.title?.slice(0, 60)} | city=${data.city} price=${data.price}`);
  } catch (err) {
    console.error(`[om] ✗ ${url}: ${err.message}`);
  }
  return data;
}

async function collectListingUrls(page, cityName, maxPages = 3) {
  const listUrl = "https://www.ohne-makler.net/immobilie/list/";
  console.log(`[om] Searching for: ${cityName}`);
  try {
    await page.goto(listUrl, { waitUntil: "networkidle", timeout: 25000 });
    await sleep(1500);

    // Fill city search
    const cityInput = page.locator("#find_cities");
    await cityInput.fill(cityName);
    await sleep(1200);

    // Pick first autocomplete suggestion if visible
    const suggestion = page.locator("[class*='autocomplete'] li, [class*='suggest'] li, ul[role='listbox'] li").first();
    if (await suggestion.isVisible({ timeout: 1500 }).catch(() => false)) {
      await suggestion.click();
      await sleep(600);
    }

    // Set radius=50km, marketing=Kauf
    await page.selectOption("#radius", "+50km").catch(() => {});
    await page.selectOption("#marketing", "buy").catch(() =>
      page.selectOption("#marketing", "Kauf").catch(() => {})
    );

    // Submit search form
    await page.evaluate(() => {
      const form = document.querySelector("form");
      if (form) form.submit();
    });
    await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
    await sleep(2000);

    const allUrls = new Set();

    for (let p = 0; p < maxPages; p++) {
      // Scroll to load all cards
      for (let i = 0; i < 4; i++) {
        await page.evaluate(() => window.scrollBy(0, window.innerHeight * 1.5));
        await sleep(500);
      }

      const urls = await page.evaluate(() => {
        const links = Array.from(document.querySelectorAll('a[href*="/immobilie/"]'));
        return links
          .map(a => a.href.split("?")[0].split("#")[0])
          .filter(h => /\/immobilie\/\d+\/$/.test(h));
      });
      urls.forEach(u => allUrls.add(u));
      console.log(`[om] Page ${p + 1}: found ${urls.length} links (total ${allUrls.size})`);

      if (urls.length === 0) break;

      // Next page
      const nextBtn = page.locator("a[rel='next'], a[aria-label*='nächste'], [class*='pagination'] a:last-child").first();
      if (p < maxPages - 1 && await nextBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
        await nextBtn.click();
        await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
        await sleep(1500);
      } else break;
    }

    console.log(`[om] Total unique listing URLs: ${allUrls.size}`);
    return [...allUrls];
  } catch (err) {
    console.error(`[om] Search failed: ${err.message}`);
    return [];
  }
}

function mergeIntoMultiSource(newItems) {
  let existing = [];
  if (fs.existsSync(MULTI_SOURCE_PATH)) {
    try { existing = JSON.parse(fs.readFileSync(MULTI_SOURCE_PATH, "utf-8")); } catch {}
  }
  const byUrl = new Map(existing.map(x => [x.url, x]));
  newItems.forEach(item => { if (item.url) byUrl.set(item.url, item); });
  const merged = [...byUrl.values()];
  fs.writeFileSync(MULTI_SOURCE_PATH, JSON.stringify(merged, null, 2), "utf-8");
  console.log(`[om] Merged ${newItems.length} into multi_source (total ${merged.length})`);
}

async function main() {
  const args = process.argv.slice(2);
  let mode = "search";
  let cities = DEFAULT_CITIES;
  let directUrls = [];

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--city" && args[i + 1]) { mode = "search"; cities = [args[++i]]; }
    if (args[i] === "--ids" && args[i + 1]) { mode = "ids"; directUrls = args[++i].split(",").map(id => `https://www.ohne-makler.net/immobilie/${id.trim()}/`); }
  }

  const browser = await chromium.launch({
    headless: true,
    executablePath: CHROME_PATH,
    args: ["--disable-blink-features=AutomationControlled", "--no-sandbox"],
  });
  const context = await browser.newContext({
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    locale: "de-DE",
    timezoneId: "Europe/Berlin",
    viewport: { width: 1440, height: 900 },
  });
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => undefined });
    window.chrome = { runtime: {} };
  });
  const page = await context.newPage();

  // Warm up
  try {
    await page.goto("https://www.ohne-makler.net/", { waitUntil: "domcontentloaded", timeout: 20000 });
    await sleep(1500);
    console.log("[om] Warm-up done:", await page.title());
  } catch (e) { console.warn("[om] Warm-up failed:", e.message); }

  let listingUrls = [];
  if (mode === "ids") {
    listingUrls = directUrls;
  } else {
    for (const city of cities) {
      const found = await collectListingUrls(page, city);
      listingUrls.push(...found);
    }
    listingUrls = [...new Set(listingUrls)].slice(0, MAX_LISTINGS);
  }

  console.log(`[om] Scraping ${listingUrls.length} listings...`);
  const results = [];
  for (const url of listingUrls) {
    const item = await extractListing(page, url);
    results.push(item);
    await sleep(SLEEP_MS);
  }

  await browser.close();

  // Filter out empty results
  const valid = results.filter(r => r.title && (r.price || r.address));
  console.log(`[om] Valid results: ${valid.length}/${results.length}`);

  fs.mkdirSync(path.join(ROOT, "data"), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(valid, null, 2), "utf-8");
  console.log(`[om] Wrote ${valid.length} to ${OUTPUT_PATH}`);

  mergeIntoMultiSource(valid);
}

main().catch(err => { console.error(err); process.exit(1); });

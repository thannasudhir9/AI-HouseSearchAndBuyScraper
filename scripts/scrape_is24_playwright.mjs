#!/usr/bin/env node
// Playwright-based IS24 scraper. Handles JS-rendered pages and bot checks.
// Usage:
//   node scripts/scrape_is24_playwright.mjs                     # use built-in search URL
//   node scripts/scrape_is24_playwright.mjs --url <expose-url>  # scrape single listing
//   node scripts/scrape_is24_playwright.mjs --search <url>      # use custom search URL
//   node scripts/scrape_is24_playwright.mjs --urls 159916711,161803778  # comma-sep expose IDs

import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUTPUT_PATH = path.join(ROOT, "data", "listings_is24.json");
const MULTI_SOURCE_PATH = path.join(ROOT, "data", "listings_multi_source.json");

// Default search: buy apartments/houses near Frankfurt, max 400k
const DEFAULT_SEARCH_URL =
  "https://www.immobilienscout24.de/Suche/de/hessen/kaufen?enteredFrom=one_step_search&price=-400000.0&livingspace=70.0-&numberofrooms=2.5-";

const SLEEP_MS = 1200;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function parseNumber(str) {
  if (!str) return null;
  const cleaned = str.replace(/[€m²\s]/g, "").replace(/\./g, "").replace(",", ".");
  const n = parseFloat(cleaned);
  return isNaN(n) ? null : Number.isInteger(n) ? n : Math.round(n * 100) / 100;
}

async function extractListingData(page, url) {
  const data = { url, source: "immobilienscout24" };

  // Try JSON-LD first — most reliable
  const jsonLd = await page.evaluate(() => {
    const scripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
    for (const s of scripts) {
      try {
        const parsed = JSON.parse(s.textContent);
        if (parsed["@type"] === "Product" || parsed["@type"] === "RealEstateListing" || parsed.name) {
          return parsed;
        }
      } catch {}
    }
    return null;
  });

  // Try the IS24 internal JS data object (window.IS24.expose or similar)
  const is24Data = await page.evaluate(() => {
    try {
      // IS24 embeds listing data in a script tag as JSON
      const scripts = Array.from(document.querySelectorAll("script:not([src])"));
      for (const s of scripts) {
        const text = s.textContent || "";
        if (text.includes('"price"') && text.includes('"address"')) {
          const match = text.match(/\{[^{}]*"price"[^{}]*\}/);
          if (match) return JSON.parse(match[0]);
        }
      }
    } catch {}
    return null;
  });

  // DOM scraping — IS24 specific
  const domData = await page.evaluate(() => {
    function getText(selector) {
      const el = document.querySelector(selector);
      return el ? el.innerText.trim() : null;
    }

    const title = getText("h1");

    // IS24 puts label→value as adjacent dt/dd or label siblings
    // Most reliable: scan all dt elements and grab their associated dd/next sibling
    function getLabelValue(labelText) {
      const all = Array.from(document.querySelectorAll("dt, label, [class*='label']"));
      for (const el of all) {
        const text = el.innerText?.trim().toLowerCase() || "";
        if (text.includes(labelText.toLowerCase())) {
          const dd = el.nextElementSibling;
          if (dd) return dd.innerText?.trim();
          const parent = el.parentElement;
          if (parent) {
            const valueEl = parent.querySelector("dd, [class*='value'], [class*='Value']");
            if (valueEl) return valueEl.innerText?.trim();
          }
        }
      }
      return null;
    }

    // Fallback: regex on full body text
    const body = document.body.innerText;
    function bodyMatch(pattern) {
      const m = body.match(pattern);
      return m ? m[1]?.trim() : null;
    }

    const facts = {
      rooms: getLabelValue("Zimmer") || bodyMatch(/\b(\d[\d,]*)\s*(?:Zi\.|Zimmer)/),
      size: getLabelValue("Wohnfläche") || bodyMatch(/Wohnfläche\s*ca\.\s*([\d,\.]+\s*m²)/),
      year: getLabelValue("Baujahr"),
      hausgeld: getLabelValue("Hausgeld") || bodyMatch(/Hausgeld\s*([\d\.,]+\s*€)/),
      brokerFee: getLabelValue("Provision") || getLabelValue("Courtage") || bodyMatch(/Provision[^\n]*?([\d,\.]+\s*%|[\d\.,]+\s*€)/),
      floor: getLabelValue("Etage"),
      condition: getLabelValue("Objektzustand"),
      heatingType: getLabelValue("Heizungsart"),
      energyClass: getLabelValue("Energieausweistyp"),
    };

    // Price from label
    const priceText = getLabelValue("Kaufpreis") || bodyMatch(/Kaufpreis\s*([\d\.,]+\s*€)/) || "";

    // Address
    const address = getText('[data-testid="expose-address"]') ||
      bodyMatch(/(\b\d{5}\s+[A-Za-zÄÖÜäöüß\-\s]+(?:am Main|bei Frankfurt|Taunus)?)/);

    // Description
    const desc = getText('[data-testid="expose-description-text"]') ||
      getText('.is24-text') || "";

    return { title, priceText, facts, address, desc };
  });

  // Merge all sources
  if (jsonLd) {
    data.title = data.title || jsonLd.name;
    if (jsonLd.address) {
      data.city = jsonLd.address.addressLocality || jsonLd.address.addressRegion;
      data.address = [jsonLd.address.streetAddress, jsonLd.address.postalCode, jsonLd.address.addressLocality].filter(Boolean).join(", ");
    }
    if (jsonLd.offers) {
      data.price = parseNumber(String(jsonLd.offers.price || ""));
    }
  }

  if (domData) {
    data.title = data.title || domData.title;
    if (!data.price) data.price = parseNumber(domData.priceText);
    if (domData.address) {
      // Strip trailing noise from IS24 address blocks
      const cleanAddr = domData.address.split("\n")[0].trim();
      if (!data.address) data.address = cleanAddr;
      // Extract city from address (German postal code pattern)
      const cityMatch = cleanAddr.match(/\b\d{5}\s+([A-Za-zÄÖÜäöüß\-\s]+)/);
      if (cityMatch && !data.city) data.city = cityMatch[1].trim();
    }
    // Clean city field if it got noise
    if (data.city && data.city.includes("\n")) {
      data.city = data.city.split("\n")[0].trim();
    }
    if (domData.facts) {
      if (!data.rooms) data.rooms = parseNumber(domData.facts.rooms);
      if (!data.sizeM2) data.sizeM2 = parseNumber(domData.facts.size);
      if (!data.yearBuilt) data.yearBuilt = parseNumber(domData.facts.year);
      if (!data.hausgeld) data.hausgeld = parseNumber(domData.facts.hausgeld);
      if (!data.brokerFee) data.brokerFee = parseNumber(domData.facts.brokerFee);
      if (domData.facts.floor) data.floor = domData.facts.floor;
      if (domData.facts.condition) data.condition = domData.facts.condition;
      if (domData.facts.heatingType) data.heatingType = domData.facts.heatingType;
      if (domData.facts.energyClass) data.energyClass = domData.facts.energyClass;
    }
    if (domData.desc) {
      data.description = domData.desc.slice(0, 400);
      // Extract yearBuilt from description text if not yet found
      if (!data.yearBuilt) {
        const ym = domData.desc.match(/BAUJAHR[:\s]+(\d{4})|Baujahr[:\s]+(\d{4})/);
        if (ym) data.yearBuilt = parseInt(ym[1] || ym[2]);
      }
      // Extract hausgeld from description if not yet found
      if (!data.hausgeld) {
        const hm = domData.desc.match(/HAUSGELD[:\s]+([\d\.,]+)/i);
        if (hm) data.hausgeld = parseNumber(hm[1]);
      }
    }
  }

  // Infer property type from title
  if (!data.propertyType && data.title) {
    const t = data.title.toLowerCase();
    if (t.includes("wohnung") || t.includes("apartment")) data.propertyType = "Wohnung";
    else if (t.includes("haus") || t.includes("villa")) data.propertyType = "Haus";
    else if (t.includes("doppelhaus")) data.propertyType = "Doppelhaushälfte";
    else if (t.includes("reihenhaus")) data.propertyType = "Reihenhaus";
    else data.propertyType = "Wohnung";
  }

  data.state = data.state || "Hessen";
  return data;
}

async function scrapeExposeIds(page, ids) {
  const results = [];
  for (const id of ids) {
    const url = `https://www.immobilienscout24.de/expose/${id}`;
    console.log(`[is24] Scraping expose: ${url}`);
    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
      // Wait for main content to render
      await page.waitForSelector("h1, .expose-title, [class*='expose']", { timeout: 8000 }).catch(() => {});
      await sleep(SLEEP_MS);
      // Dismiss cookie banner if present
      const cookieBtn = page.locator('button[data-testid="uc-accept-all-button"], #uc-accept-all-button, [aria-label*="cookie"], [aria-label*="Cookie"]').first();
      if (await cookieBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await cookieBtn.click().catch(() => {});
        await sleep(500);
      }
      const data = await extractListingData(page, url);
      results.push(data);
      console.log(`[is24] Extracted: ${data.title || url} | city=${data.city} price=${data.price}`);
    } catch (err) {
      console.error(`[is24] Failed ${url}: ${err.message}`);
    }
    await sleep(SLEEP_MS);
  }
  return results;
}

async function scrapeSearchPage(page, searchUrl, maxListings = 40) {
  console.log(`[is24] Loading search: ${searchUrl}`);
  await page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
  await sleep(SLEEP_MS * 2);

  // Dismiss cookie banner
  const cookieBtn = page.locator('button[data-testid="uc-accept-all-button"], #uc-accept-all-button').first();
  if (await cookieBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
    await cookieBtn.click().catch(() => {});
    await sleep(800);
  }

  // Collect expose URLs from search results
  const exposeUrls = await page.evaluate(() => {
    const links = Array.from(document.querySelectorAll('a[href*="/expose/"]'));
    const ids = new Set();
    links.forEach(a => {
      const m = a.href.match(/\/expose\/(\d+)/);
      if (m) ids.add(m[1]);
    });
    return [...ids];
  });

  console.log(`[is24] Found ${exposeUrls.length} expose IDs on search page`);
  const toScrape = exposeUrls.slice(0, maxListings);
  return await scrapeExposeIds(page, toScrape);
}

function mergeIntoMultiSource(newItems) {
  let existing = [];
  if (fs.existsSync(MULTI_SOURCE_PATH)) {
    try {
      existing = JSON.parse(fs.readFileSync(MULTI_SOURCE_PATH, "utf-8"));
    } catch {}
  }
  const byUrl = new Map(existing.map(x => [x.url, x]));
  newItems.forEach(item => { if (item.url) byUrl.set(item.url, item); });
  const merged = [...byUrl.values()];
  fs.writeFileSync(MULTI_SOURCE_PATH, JSON.stringify(merged, null, 2), "utf-8");
  console.log(`[is24] Merged ${newItems.length} new into ${MULTI_SOURCE_PATH} (total ${merged.length})`);
}

async function main() {
  const args = process.argv.slice(2);
  let mode = "search";
  let target = DEFAULT_SEARCH_URL;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--url" && args[i + 1]) { mode = "single"; target = args[++i]; }
    if (args[i] === "--search" && args[i + 1]) { mode = "search"; target = args[++i]; }
    if (args[i] === "--urls" && args[i + 1]) { mode = "ids"; target = args[++i]; }
  }

  console.log(`[is24] Mode: ${mode} | target: ${target}`);

  // Use headed mode + stealth args to avoid bot detection
  const headed = args.includes("--headed");
  const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const browser = await chromium.launch({
    headless: !headed,
    executablePath: CHROME_PATH,
    args: [
      "--disable-blink-features=AutomationControlled",
      "--no-sandbox",
      "--disable-web-security",
      "--disable-features=IsolateOrigins,site-per-process",
    ],
  });
  const context = await browser.newContext({
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    locale: "de-DE",
    timezoneId: "Europe/Berlin",
    viewport: { width: 1440, height: 900 },
    extraHTTPHeaders: {
      "Accept-Language": "de-DE,de;q=0.9,en;q=0.8",
    },
  });
  // Mask webdriver flag
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => undefined });
    Object.defineProperty(navigator, "plugins", { get: () => [1, 2, 3] });
    Object.defineProperty(navigator, "languages", { get: () => ["de-DE", "de", "en"] });
    window.chrome = { runtime: {} };
  });
  const page = await context.newPage();

  // Warm-up: visit homepage first to get cookies, look more human
  try {
    console.log("[is24] Warming up via homepage...");
    await page.goto("https://www.immobilienscout24.de/", { waitUntil: "domcontentloaded", timeout: 20000 });
    await sleep(SLEEP_MS * 2);
    const cookieBtn = page.locator('button[data-testid="uc-accept-all-button"], #uc-accept-all-button').first();
    if (await cookieBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await cookieBtn.click().catch(() => {});
      await sleep(800);
    }
    console.log("[is24] Warm-up done. Title:", await page.title());
  } catch (e) {
    console.warn("[is24] Warm-up failed (continuing):", e.message);
  }

  let results = [];
  try {
    if (mode === "ids") {
      const ids = target.split(",").map(s => s.trim()).filter(Boolean);
      results = await scrapeExposeIds(page, ids);
    } else if (mode === "single") {
      const m = target.match(/\/expose\/(\d+)/);
      const ids = m ? [m[1]] : [target];
      results = await scrapeExposeIds(page, ids);
    } else {
      results = await scrapeSearchPage(page, target, 40);
    }
  } finally {
    await browser.close();
  }

  fs.mkdirSync(path.join(ROOT, "data"), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(results, null, 2), "utf-8");
  console.log(`[is24] Wrote ${results.length} listings to ${OUTPUT_PATH}`);

  mergeIntoMultiSource(results);
}

main().catch(err => { console.error(err); process.exit(1); });

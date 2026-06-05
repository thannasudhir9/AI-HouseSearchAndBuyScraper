const { useEffect, useMemo, useState, useCallback, useRef } = React;

// ─── constants ───────────────────────────────────────────────────────────────
const CITY_PRESETS = ["Offenbach","Hanau","Bonn","Cologne","Dusseldorf","Darmstadt","Langen","Neu Isenburg","Frankfurt","Frankfurt Sud","Mainz"];
const DEFAULT_SELECTED_CITIES = [];

// Frankfurt city center
const FRANKFURT_LAT = 50.1109;
const FRANKFURT_LON = 8.6821;

// Approximate km to Frankfurt by city name (straight-line)
const CITY_KM_TO_FRANKFURT = {
  "frankfurt am main": 0,
  "frankfurt": 0,
  "offenbach am main": 8,
  "offenbach": 8,
  "langen": 15,
  "dreieich": 16,
  "neu-isenburg": 9,
  "neu isenburg": 9,
  "egelsbach": 17,
  "dietzenbach": 20,
  "rodgau": 22,
  "rödermark": 25,
  "heusenstamm": 14,
  "obertshausen": 16,
  "hanau": 25,
  "kahl am main": 32,
  "darmstadt": 30,
  "mainz": 38,
  "wiesbaden": 38,
  "kronberg": 18,
  "oberursel": 12,
  "friedberg": 35,
  "bad nauheim": 40,
  "flörsheim": 18,
  "florshiem": 18,
  "mühlheim": 12,
};

function kmToFrankfurt(item) {
  // Use stored coords if available (from geocoding)
  if (item.lat && item.lon) {
    const R = 6371;
    const dLat = (item.lat - FRANKFURT_LAT) * Math.PI / 180;
    const dLon = (item.lon - FRANKFURT_LON) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(item.lat * Math.PI / 180) * Math.cos(FRANKFURT_LAT * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
    return Math.round(2 * R * Math.asin(Math.sqrt(a)));
  }
  const city = (item.city || "").toLowerCase().trim();
  for (const [key, km] of Object.entries(CITY_KM_TO_FRANKFURT)) {
    if (city.includes(key) || key.includes(city)) return km;
  }
  return null;
}

// ─── translations ────────────────────────────────────────────────────────────
const DE_TO_EN_TERMS = {
  // property types
  "Etagenwohnung": "Floor Apartment",
  "Erdgeschosswohnung": "Ground Floor Apartment",
  "Dachgeschosswohnung": "Penthouse / Top Floor Apartment",
  "Maisonette": "Maisonette Apartment",
  "Einfamilienhaus": "Detached House",
  "Doppelhaushälfte": "Semi-Detached House",
  "Reihenhaus": "Terraced House",
  "Bungalow": "Bungalow",
  "Villa": "Villa",
  "Wohnung": "Apartment",
  "Haus": "House",
  // title keywords
  "Wohnen": "Living",
  "Zimmer": "Room",
  "Wohnfläche": "Living Area",
  "Kaufpreis": "Purchase Price",
  "Baujahr": "Year Built",
  "Hausgeld": "Maintenance Fee",
  "Provision": "Broker Commission",
  "Käuferprovision": "Buyer's Broker Fee",
  "Maklerprovision": "Broker Commission",
  "Grunderwerbsteuer": "Property Transfer Tax",
  "Notarkosten": "Notary Fees",
  "Grundbuchkosten": "Land Registry Fee",
  "Zwangsversteigerung": "Foreclosure Auction",
  "Kapitalanlage": "Investment Property",
  "Stellplatz": "Parking Space",
  "Tiefgarage": "Underground Garage",
  "Balkon": "Balcony",
  "Terrasse": "Terrace",
  "Garten": "Garden",
  "Aufzug": "Elevator",
  "Keller": "Basement",
  "Neubau": "New Build",
  "Altbau": "Old Building",
  "Renoviert": "Renovated",
  "Saniert": "Refurbished",
  "Gepflegt": "Well-maintained",
  "Vermietet": "Rented out",
  "Provisionsfrei": "Commission-free",
  "Privatverkauf": "Private sale",
  "Eigentumswohnung": "Condominium",
  "Penthouse": "Penthouse",
  "Sonnig": "Sunny",
  "Helle": "Bright",
  "Zentral": "Central",
  "Ruhig": "Quiet",
};

function translateTitle(text, lang) {
  if (lang === "de" || !text) return text;
  let result = text;
  for (const [de, en] of Object.entries(DE_TO_EN_TERMS)) {
    result = result.replace(new RegExp(de, "gi"), en);
  }
  return result;
}

function translateType(text, lang) {
  if (lang === "de" || !text) return text;
  return DE_TO_EN_TERMS[text] || text;
}

// ─── helpers ─────────────────────────────────────────────────────────────────
function fmt(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "–";
  return Number(value).toLocaleString("de-DE");
}
function fmtEur(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "–";
  return `${Number(value).toLocaleString("de-DE")} €`;
}
function inferState(city) {
  const l = (city || "").toLowerCase();
  return l.includes("bonn") || l.includes("cologne") || l.includes("dusseldorf") ? "NRW" : "Hessen";
}
function normalizeCity(city) {
  return (city || "").toLowerCase().replace(/-/g, " ").replace(/\s+/g, " ").trim();
}
function getPlaceScore(item) {
  let s = 0;
  const p = Number(item.price), sz = Number(item.sizeM2), r = Number(item.rooms);
  if (p > 0) { s += p <= 250000 ? 35 : p <= 320000 ? 28 : p <= 400000 ? 18 : 8; }
  if (sz > 0) { s += sz >= 100 ? 25 : sz >= 85 ? 18 : 10; }
  if (r > 0)  { s += r >= 4 ? 20 : r >= 3 ? 14 : 8; }
  if ((item.city || "").toLowerCase().includes("frankfurt")) s += 10;
  if ((item.propertyType || "").toLowerCase().includes("wohnung")) s += 5;
  return Math.min(100, s);
}
function scoreTag(score) {
  if (score >= 70) return "score-high";
  if (score >= 50) return "score-mid";
  return "score-low";
}
function scoreReason(item) {
  const r = [];
  if (Number(item.price) <= 320000) r.push("budget");
  if (Number(item.sizeM2) >= 90) r.push("spacious");
  if (Number(item.rooms) >= 3) r.push("3+ rooms");
  if ((item.city || "").toLowerCase().includes("frankfurt")) r.push("Frankfurt area");
  return r.length ? r.join(" · ") : "baseline";
}
function estimateMonthly(item) {
  const price = Number(item.price);
  if (!Number.isFinite(price) || price <= 0) return null;
  const loan = price * 0.8, rate = 0.04 / 12, n = 360;
  const mortgage = Math.round(loan * (rate * Math.pow(1 + rate, n)) / (Math.pow(1 + rate, n) - 1));
  const hausgeld = item.hausgeld || Math.round((item.sizeM2 || 80) * 3.5);
  const tax = Math.round(price * 0.0014 / 12);
  const ins = Math.round(price * 0.0003 / 12);
  return { mortgage, hausgeld, tax, ins, total: mortgage + hausgeld + tax + ins, estimated: !item.hausgeld };
}

// ─── ImageModal ───────────────────────────────────────────────────────────────
function ImageModal({ src, alt, onClose }) {
  useEffect(() => {
    const h = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-img-wrap" onClick={e => e.stopPropagation()}>
        <img src={src} alt={alt} className="modal-img" />
        <button className="modal-close" onClick={onClose}>✕</button>
      </div>
    </div>
  );
}

// ─── ScrapeLogModal ───────────────────────────────────────────────────────────
function ScrapeLogModal({ jobId, onClose, onComplete }) {
  const [lines, setLines] = useState([]);
  const [done, setDone] = useState(false);
  const logRef = useRef(null);

  useEffect(() => {
    if (!jobId) return;
    const es = new EventSource(`/api/scrape-stream?job=${jobId}`);
    es.onmessage = (e) => {
      try {
        const { line } = JSON.parse(e.data);
        if (line !== undefined) setLines(prev => [...prev, line]);
      } catch {}
    };
    es.addEventListener("done", () => {
      setDone(true);
      es.close();
      onComplete && onComplete();
    });
    es.addEventListener("ping", () => {});
    es.onerror = () => { setDone(true); es.close(); };
    return () => es.close();
  }, [jobId]);

  // Auto-scroll log to bottom
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [lines]);

  return (
    <div className="modal-overlay" onClick={() => { if (done) onClose(); }}>
      <div className="scrape-modal" onClick={e => e.stopPropagation()}>
        <div className="scrape-modal-header">
          <span className="fw-bold">
            <i className="bi bi-terminal me-2"></i>Scrape Live Log
          </span>
          {done
            ? <button className="btn btn-sm btn-success" onClick={onClose}><i className="bi bi-check2 me-1"></i>Done — Close</button>
            : <span className="spinner-border spinner-border-sm text-warning ms-2" role="status" />
          }
        </div>
        <div className="scrape-log" ref={logRef}>
          {lines.map((l, i) => {
            const cls = l.startsWith("✗") ? "log-error" : l.startsWith("✓") ? "log-ok" : l.startsWith("▶") ? "log-cmd" : l.startsWith("📍") ? "log-section" : l.startsWith("═") ? "log-divider" : "";
            return <div key={i} className={`log-line ${cls}`}>{l}</div>;
          })}
          {!done && <div className="log-line log-cursor">▋</div>}
        </div>
      </div>
    </div>
  );
}

// ─── ListingCard ──────────────────────────────────────────────────────────────
function ListingCard({ item, lang }) {
  const monthly = estimateMonthly(item);
  const totalCost = [item.price, item.brokerFee, item.notaryFee, item.transferTax, item.landRegistryFee]
    .reduce((acc, v) => (Number.isFinite(Number(v)) ? acc + Number(v) : acc), 0);

  const sourceBadge = item.source === "immobilienscout24" ? "badge-is24" : "badge-db";

  return (
    <div className="col-12 col-md-6 col-xl-4">
      <div className="listing-card card h-100">
        <div className="card-body d-flex flex-column gap-2">
          {/* Header */}
          <div className="d-flex justify-content-between align-items-start gap-2">
            <h6 className="card-title mb-0 lh-sm">{translateTitle(item.title, lang) || "Untitled"}</h6>
            <span className={`score-badge ${scoreTag(item.matchScore)}`}>{item.matchScore}</span>
          </div>

          <div className="d-flex gap-2 flex-wrap">
            <span className={`src-badge ${sourceBadge}`}>{item.source || "unknown"}</span>
            <span className="text-secondary small"><i className="bi bi-geo-alt me-1"></i>{item.city || "?"}</span>
            {item.propertyType && <span className="chip">{translateType(item.propertyType, lang)}</span>}
          </div>

          <div className="reason-tag">{scoreReason(item)}</div>

          {/* Key metrics */}
          <div className="metric-grid">
            <div className="metric-cell"><div className="metric-label">Price</div><div className="metric-val">{fmtEur(item.price)}</div></div>
            <div className="metric-cell"><div className="metric-label">Size</div><div className="metric-val">{fmt(item.sizeM2)} m²</div></div>
            <div className="metric-cell"><div className="metric-label">Rooms</div><div className="metric-val">{item.rooms ?? "–"}</div></div>
            <div className="metric-cell"><div className="metric-label">Built</div><div className="metric-val">{item.yearBuilt ?? "–"}</div></div>
          </div>

          {/* Acquisition costs */}
          {totalCost > 0 && (
            <div className="cost-block">
              <div className="cost-block-title">
                Acquisition Costs
                {item.feesEstimated && <span className="est-tag">~ est.</span>}
              </div>
              <div className="cost-row"><span>Broker fee</span><span>{fmtEur(item.brokerFee)}</span></div>
              <div className="cost-row"><span>Notary</span><span>{fmtEur(item.notaryFee)}</span></div>
              <div className="cost-row"><span>Transfer tax</span><span>{fmtEur(item.transferTax)}</span></div>
              <div className="cost-row"><span>Land registry</span><span>{fmtEur(item.landRegistryFee)}</span></div>
              <div className="cost-row cost-total"><span>Total</span><span>{fmtEur(totalCost)}</span></div>
            </div>
          )}

          {/* Monthly costs */}
          {monthly && (
            <div className="cost-block cost-monthly">
              <div className="cost-block-title">
                Monthly Costs
                {monthly.estimated && <span className="est-tag">~ est.</span>}
              </div>
              <div className="cost-row"><span>Mortgage (80% LTV 4% 30yr)</span><span>{fmtEur(monthly.mortgage)}</span></div>
              <div className="cost-row"><span>Hausgeld</span><span>{fmtEur(monthly.hausgeld)}</span></div>
              <div className="cost-row"><span>Property tax</span><span>{fmtEur(monthly.tax)}</span></div>
              <div className="cost-row"><span>Insurance</span><span>{fmtEur(monthly.ins)}</span></div>
              <div className="cost-row cost-total"><span>Total / month</span><span>{fmtEur(monthly.total)}</span></div>
            </div>
          )}

          <a className="btn btn-primary btn-sm mt-auto" href={item.url} target="_blank" rel="noopener noreferrer">
            <i className="bi bi-box-arrow-up-right me-1"></i>Open Listing
          </a>
        </div>
      </div>
    </div>
  );
}

// ─── SnapshotsTab ─────────────────────────────────────────────────────────────
function SnapshotsTab() {
  const [snaps, setSnaps] = useState([]);
  useEffect(() => {
    fetch("data/snapshots/index.json").then(r => r.ok ? r.json() : []).then(setSnaps).catch(() => {});
  }, []);
  if (!snaps.length) return <div className="alert alert-info">No snapshots yet. Trigger a scrape to create one.</div>;
  return (
    <div className="card border-0 shadow-sm">
      <div className="card-header fw-semibold"><i className="bi bi-archive me-2"></i>Scrape Snapshots ({snaps.length})</div>
      <div className="table-responsive">
        <table className="table table-hover align-middle mb-0">
          <thead className="table-light">
            <tr><th>File</th><th>Scraped At</th><th>Records</th><th>Sources</th><th>Download</th></tr>
          </thead>
          <tbody>
            {snaps.map((s, i) => (
              <tr key={i}>
                <td className="small font-monospace">{s.file}</td>
                <td className="small">{s.scraped_at}</td>
                <td><span className="badge text-bg-primary">{s.count}</span></td>
                <td className="small">{(s.sources || []).join(", ")}</td>
                <td><a className="btn btn-xs btn-outline-secondary" href={`data/snapshots/${s.file}`} download>⬇</a></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── DocsTab ──────────────────────────────────────────────────────────────────
// ─── Geocoding cache ──────────────────────────────────────────────────────────
const _geoCache = {};
async function geocode(address, city) {
  const query = address || city;
  if (!query) return null;
  if (_geoCache[query]) return _geoCache[query];
  try {
    const q = encodeURIComponent(query + ", Germany");
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${q}&limit=1`, {
      headers: { "Accept-Language": "en" }
    });
    const data = await r.json();
    if (data[0]) {
      const coords = { lat: parseFloat(data[0].lat), lon: parseFloat(data[0].lon), display: data[0].display_name };
      _geoCache[query] = coords;
      return coords;
    }
  } catch {}
  return null;
}

// ─── MapView ──────────────────────────────────────────────────────────────────
function MapView({ listings, lang }) {
  const mapRef = useRef(null);
  const mapInstance = useRef(null);
  const markersRef = useRef([]);
  const [geocoding, setGeocoding] = useState(false);
  const [geocoded, setGeocoded] = useState([]);
  const [missing, setMissing] = useState(0);

  // Init Leaflet map once
  useEffect(() => {
    if (!mapRef.current || mapInstance.current) return;
    const map = L.map(mapRef.current, { center: [50.1109, 8.6821], zoom: 11 }); // Frankfurt center
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);
    mapInstance.current = map;
    return () => { map.remove(); mapInstance.current = null; };
  }, []);

  // Geocode listings when they change
  useEffect(() => {
    if (!listings.length) return;
    setGeocoding(true);
    let cancelled = false;

    async function run() {
      const results = [];
      let miss = 0;
      // Throttle: 1 req/s to respect Nominatim policy
      for (const item of listings) {
        if (cancelled) break;
        // Use existing lat/lon if available
        if (item.lat && item.lon) {
          results.push({ item, lat: item.lat, lon: item.lon });
          continue;
        }
        const coords = await geocode(item.address, item.city);
        if (coords) {
          results.push({ item, lat: coords.lat, lon: coords.lon });
        } else {
          miss++;
        }
        await new Promise(r => setTimeout(r, 1100)); // Nominatim rate limit
      }
      if (!cancelled) { setGeocoded(results); setMissing(miss); setGeocoding(false); }
    }
    run();
    return () => { cancelled = true; };
  }, [listings]);

  // Draw markers on map
  useEffect(() => {
    const map = mapInstance.current;
    if (!map) return;

    // Remove old markers
    markersRef.current.forEach(m => m.remove());
    markersRef.current = [];

    if (!geocoded.length) return;

    const SOURCE_COLOR = {
      "immobilienscout24": "#c2410c",
      "deutsche-bank-immobilien": "#1d4ed8",
      "ohne-makler": "#15803d",
    };

    geocoded.forEach(({ item, lat, lon }) => {
      const color = SOURCE_COLOR[item.source] || "#6b7280";
      const score = item.matchScore || 0;
      const priceStr = item.price ? `${Number(item.price).toLocaleString("de-DE")} €` : "–";
      const titleStr = lang === "en" ? translateTitle(item.title, lang) : item.title;

      const icon = L.divIcon({
        className: "",
        html: `<div class="map-marker" style="background:${color}" title="${priceStr}">${priceStr}</div>`,
        iconSize: [80, 28],
        iconAnchor: [40, 28],
        popupAnchor: [0, -30],
      });

      const popup = L.popup({ maxWidth: 280 }).setContent(`
        <div class="map-popup">
          <div class="map-popup-title">${titleStr || "–"}</div>
          <div class="map-popup-addr">${item.address || item.city || "–"}</div>
          <div class="map-popup-grid">
            <span>Price</span><strong>${priceStr}</strong>
            <span>Size</span><strong>${item.sizeM2 ? item.sizeM2 + " m²" : "–"}</strong>
            <span>Rooms</span><strong>${item.rooms || "–"}</strong>
            <span>Hausgeld</span><strong>${item.hausgeld ? item.hausgeld + " €/mo" : "–"}</strong>
            <span>Source</span><strong>${item.source || "–"}</strong>
            <span>Score</span><strong>${score}/100</strong>
          </div>
          <a href="${item.url}" target="_blank" rel="noopener noreferrer" class="map-popup-link">Open Listing ↗</a>
        </div>
      `);

      const marker = L.marker([lat, lon], { icon }).addTo(map).bindPopup(popup);
      markersRef.current.push(marker);
    });

    // Fit bounds
    if (geocoded.length) {
      const bounds = L.latLngBounds(geocoded.map(g => [g.lat, g.lon]));
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 13 });
    }
  }, [geocoded, lang]);

  const srcColors = [
    { src: "IS24", color: "#c2410c" },
    { src: "Deutsche Bank", color: "#1d4ed8" },
    { src: "Ohne-Makler", color: "#15803d" },
  ];

  return (
    <div className="map-container">
      <div className="map-toolbar">
        <span className="text-secondary small">
          {geocoding
            ? <><span className="spinner-border spinner-border-sm me-1"></span> Geocoding {listings.length} listings…</>
            : <>{geocoded.length} mapped{missing > 0 ? `, ${missing} no address` : ""}</>
          }
        </span>
        <div className="d-flex gap-3">
          {srcColors.map(s => (
            <span key={s.src} className="map-legend-item">
              <span className="map-legend-dot" style={{ background: s.color }}></span>{s.src}
            </span>
          ))}
        </div>
      </div>
      <div ref={mapRef} className="map-canvas" />
    </div>
  );
}

function DocsTab({ docs }) {
  return (
    <div className="row g-3">
      {docs.map((doc) => (
        <div className="col-12" key={doc.title}>
          <div className="card shadow-sm border-0">
            <div className="card-header fw-semibold">{doc.title}</div>
            <div className="card-body p-0"><pre className="docs-pre mb-0">{doc.content || "Loading…"}</pre></div>
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── ScreenshotsTab ───────────────────────────────────────────────────────────
function ScreenshotsTab({ shots }) {
  const [lightbox, setLightbox] = useState(null);
  if (!shots.length) return <div className="alert alert-info">No screenshots yet. Run `npm run test:screenshots`.</div>;
  return (
    <>
      {lightbox && <ImageModal src={lightbox.src} alt={lightbox.alt} onClose={() => setLightbox(null)} />}
      <div className="row g-3">
        {shots.map((shot) => (
          <div className="col-12 col-lg-6" key={shot.file}>
            <div className="card shadow-sm border-0 h-100 screenshot-card" onClick={() => setLightbox({ src: `screenshots/${shot.file}`, alt: shot.title })}>
              <img src={`screenshots/${shot.file}`} className="card-img-top" alt={shot.title} />
              <div className="card-body">
                <h6 className="mb-1">{shot.title}</h6>
                <small className="text-secondary">{shot.description}</small>
              </div>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

// ─── DebugTab ─────────────────────────────────────────────────────────────────
function DebugTab({ scrapeInfo, debugLog }) {
  const stats = scrapeInfo?.stats || {};
  const failures = debugLog?.failures || [];
  const testResults = debugLog?.testResults || [];

  const statItems = [
    { label: "Last scraped", val: scrapeInfo?.last_scraped_at || "Never" },
    { label: "Deutsche Bank", val: stats.base_count ?? 0 },
    { label: "Multi-source", val: stats.multi_source_count ?? 0 },
    { label: "ImmobilienScout24", val: stats.is24_count ?? 0 },
    { label: "Total (deduped)", val: stats.merged_count ?? 0 },
    { label: "Sources", val: (stats.sources || []).join(", ") || "–" },
  ];

  return (
    <div className="row g-3">
      <div className="col-12 col-lg-6">
        <div className="card border-0 shadow-sm h-100">
          <div className="card-header fw-semibold"><i className="bi bi-bar-chart me-2"></i>Scrape Stats</div>
          <div className="card-body p-0">
            <table className="table table-sm mb-0">
              <tbody>
                {statItems.map((s, i) => (
                  <tr key={i}><td className="text-secondary ps-3">{s.label}</td><td className="fw-semibold">{s.val}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="col-12 col-lg-6">
        <div className="card border-0 shadow-sm h-100">
          <div className="card-header fw-semibold d-flex justify-content-between">
            <span><i className="bi bi-check2-circle me-2"></i>Test Results</span>
            <span className="text-secondary small">{testResults.filter(t => t.passed).length}/{testResults.length} passed</span>
          </div>
          <div className="card-body p-0">
            {testResults.length === 0
              ? <div className="p-3 text-secondary small">No test results yet.</div>
              : <table className="table table-sm mb-0">
                  <tbody>
                    {testResults.map((t, i) => (
                      <tr key={i}>
                        <td className="ps-3 small">{t.name}</td>
                        <td><span className={`badge ${t.passed ? "text-bg-success" : "text-bg-danger"}`}>{t.passed ? "PASS" : "FAIL"}</span></td>
                        <td className="small text-secondary">{t.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
            }
          </div>
        </div>
      </div>

      {failures.length > 0 && (
        <div className="col-12">
          <div className="card border-danger border shadow-sm">
            <div className="card-header fw-semibold text-danger"><i className="bi bi-exclamation-triangle me-2"></i>Failures ({failures.length})</div>
            <div className="table-responsive">
              <table className="table table-sm mb-0">
                <thead className="table-light"><tr><th>Source</th><th>Error</th><th>Time</th></tr></thead>
                <tbody>
                  {failures.map((f, i) => (
                    <tr key={i}>
                      <td className="small font-monospace text-truncate" style={{maxWidth:240}}>{f.url}</td>
                      <td className="small text-danger">{f.error}</td>
                      <td className="small text-secondary">{f.time || "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── App ──────────────────────────────────────────────────────────────────────
function App() {
  const [theme, setTheme] = useState(localStorage.getItem("theme") || "light");
  const [lang, setLang] = useState(localStorage.getItem("lang") || "en");
  useEffect(() => { localStorage.setItem("lang", lang); }, [lang]);
  const [activeTab, setActiveTab] = useState("home");
  const [allListings, setAllListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [viewMode, setViewMode] = useState("table");
  const [docs, setDocs] = useState([]);
  const [screenshots, setScreenshots] = useState([]);
  const [scrapeInfo, setScrapeInfo] = useState(null);
  const [scrapeJobId, setScrapeJobId] = useState(null);
  const [debugLog, setDebugLog] = useState({ failures: [], testResults: [] });

  const [filters, setFilters] = useState({
    selectedCities: DEFAULT_SELECTED_CITIES,
    type: "",
    source: "",
    state: "",
    maxPrice: "",
    sortBy: "matchDesc",
  });

  // Per-column search state (for table inline filters)
  const [colSearch, setColSearch] = useState({
    title: "", city: "", type: "", source: "", price: "", size: "", rooms: ""
  });

  // ── theme
  useEffect(() => {
    document.documentElement.setAttribute("data-bs-theme", theme);
    localStorage.setItem("theme", theme);
  }, [theme]);

  // ── load data
  async function loadData() {
    setLoading(true);
    try {
      const storeRes = await fetch(`data/scraped_data_store.json?_=${Date.now()}`).catch(() => null);
      let mergedData = [];
      if (storeRes && storeRes.ok) {
        const storeData = await storeRes.json();
        mergedData = Array.isArray(storeData.records) ? storeData.records : [];
        setScrapeInfo({ last_scraped_at: storeData.last_scraped_at, stats: storeData.stats || {}, files: storeData.files || {} });
      }
      const normalized = mergedData.map(item => ({
        ...item,
        state: item.state || inferState(item.city),
        matchScore: item.matchScore ?? getPlaceScore(item),
      }));
      setAllListings(normalized);
      setError("");
    } catch (err) {
      setError("Failed to load listing data.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, []);

  useEffect(() => {
    const docPaths = ["README.md","docs/PROJECT_DOCUMENTATION.md","docs/FUTURE_SCOPE.md","docs/IMMOBILIENSCOUT24_API.md","logs/prompt_logs.md"];
    Promise.all(docPaths.map(p => fetch(p).then(r => r.text()).then(content => ({ title: p, content })).catch(() => ({ title: p, content: "Failed to load." })))).then(setDocs);
    fetch("screenshots/manifest.json").then(r => r.ok ? r.json() : []).then(setScreenshots).catch(() => {});
    fetch("/api/scrape-status").then(r => r.ok ? r.json() : null).then(d => d && setScrapeInfo(d)).catch(() => {});
    fetch("/api/debug-log").then(r => r.ok ? r.json() : {}).then(d => d && setDebugLog(d)).catch(() => {});
  }, []);

  // ── trigger scrape
  async function triggerScrape() {
    try {
      const res = await fetch("/api/trigger-scrape", { method: "POST" });
      if (!res.ok) throw new Error("no job");
      const { job_id } = await res.json();
      setScrapeJobId(job_id);
    } catch {
      alert("Backend not running. Start with: python3 scripts/run_web_app.py");
    }
  }

  function onScrapeComplete() {
    // Reload data after scrape finishes
    setTimeout(() => {
      loadData();
      fetch("/api/debug-log").then(r => r.ok ? r.json() : {}).then(d => d && setDebugLog(d)).catch(() => {});
    }, 800);
  }

  // ── filtering
  const filteredListings = useMemo(() => {
    const citySet = new Set((filters.selectedCities || []).map(normalizeCity));
    const tq = filters.type.trim().toLowerCase();
    const sq = filters.source.trim().toLowerCase();
    const stq = filters.state.trim().toLowerCase();
    const maxP = Number(filters.maxPrice);
    const hasMax = filters.maxPrice !== "" && !Number.isNaN(maxP);

    // Column search
    const cs = colSearch;

    let items = allListings.filter(item => {
      const cityOk = !citySet.size || citySet.has(normalizeCity(item.city));
      const typeOk = !tq || (item.propertyType || "").toLowerCase().includes(tq);
      const srcOk = !sq || (item.source || "").toLowerCase().includes(sq);
      const stateOk = !stq || (item.state || "").toLowerCase().includes(stq);
      const priceOk = !hasMax || (Number(item.price) > 0 && Number(item.price) <= maxP);
      // column search
      const cTitle = !cs.title || (item.title || "").toLowerCase().includes(cs.title.toLowerCase());
      const cCity = !cs.city || (item.city || "").toLowerCase().includes(cs.city.toLowerCase());
      const cType = !cs.type || (item.propertyType || "").toLowerCase().includes(cs.type.toLowerCase());
      const cSrc = !cs.source || (item.source || "").toLowerCase().includes(cs.source.toLowerCase());
      const cPrice = !cs.price || String(item.price || "").includes(cs.price);
      const cSize = !cs.size || String(item.sizeM2 || "").includes(cs.size);
      const cRooms = !cs.rooms || String(item.rooms || "").includes(cs.rooms);
      return cityOk && typeOk && srcOk && stateOk && priceOk && cTitle && cCity && cType && cSrc && cPrice && cSize && cRooms;
    });

    const n = (v, fb = Number.MAX_SAFE_INTEGER) => Number.isFinite(Number(v)) ? Number(v) : fb;
    if (filters.sortBy === "matchDesc") items = [...items].sort((a, b) => n(b.matchScore, 0) - n(a.matchScore, 0));
    if (filters.sortBy === "priceAsc")  items = [...items].sort((a, b) => n(a.price) - n(b.price));
    if (filters.sortBy === "priceDesc") items = [...items].sort((a, b) => n(b.price) - n(a.price));
    if (filters.sortBy === "sizeDesc")  items = [...items].sort((a, b) => n(b.sizeM2) - n(a.sizeM2));
    if (filters.sortBy === "roomsDesc") items = [...items].sort((a, b) => n(b.rooms) - n(a.rooms));
    return items;
  }, [allListings, filters, colSearch]);

  const stats = useMemo(() => {
    const cities = new Set(allListings.map(x => x.city).filter(Boolean));
    const avg = filteredListings.length ? Math.round(filteredListings.reduce((s, x) => s + (x.matchScore || 0), 0) / filteredListings.length) : 0;
    return { total: allListings.length, filtered: filteredListings.length, cities: cities.size, avg };
  }, [allListings, filteredListings]);

  const cityList = useMemo(() => {
    const s = new Set([...CITY_PRESETS, ...allListings.map(x => x.city).filter(Boolean)]);
    return [...s].sort((a, b) => a.localeCompare(b));
  }, [allListings]);

  function setFilter(k, v) { setFilters(p => ({ ...p, [k]: v })); }
  function resetFilters() {
    setFilters({ selectedCities: [], type: "", source: "", state: "", maxPrice: "", sortBy: "matchDesc" });
    setColSearch({ title: "", city: "", type: "", source: "", price: "", size: "", rooms: "" });
  }

  const TAB_ICONS = { home: "bi-house", dashboard: "bi-table", map: "bi-map", docs: "bi-file-text", screenshots: "bi-images", snapshots: "bi-archive", debug: "bi-bug" };

  return (
    <div className="app-shell">
      {/* ── Live scrape log modal ── */}
      {scrapeJobId && (
        <ScrapeLogModal
          jobId={scrapeJobId}
          onClose={() => setScrapeJobId(null)}
          onComplete={onScrapeComplete}
        />
      )}

      {/* ── Header ── */}
      <header className="app-header">
        <div className="container-fluid px-4 py-3">
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-3">
            <div>
              <div className="header-eyebrow">Property Intelligence · Frankfurt Region</div>
              <h1 className="header-title">Housing Finder</h1>
              <div className="lang-indicator">
                {lang === "en"
                  ? <span>🇬🇧 English — titles & types translated from German</span>
                  : <span>🇩🇪 Deutsch — Originaltexte werden angezeigt</span>}
              </div>
            </div>
            <div className="d-flex gap-2 align-items-center flex-wrap">
              {/* Stats pills */}
              <div className="stat-pill"><i className="bi bi-building me-1"></i>{stats.total} listings</div>
              <div className="stat-pill"><i className="bi bi-geo me-1"></i>{stats.cities} cities</div>

              <button className="btn btn-scrape" onClick={triggerScrape} disabled={!!scrapeJobId}>
                <i className="bi bi-arrow-repeat me-1"></i>
                {scrapeJobId ? "Running…" : "Scrape Now"}
              </button>
              <button
                className="btn btn-theme"
                onClick={() => setLang(l => l === "en" ? "de" : "en")}
                title={lang === "en" ? "Switch to German" : "Switch to English"}
              >
                {lang === "en" ? "🇩🇪 DE" : "🇬🇧 EN"}
              </button>
              <button className="btn btn-theme" onClick={() => setTheme(t => t === "light" ? "dark" : "light")}>
                <i className={`bi ${theme === "light" ? "bi-moon-stars" : "bi-sun"}`}></i>
              </button>
            </div>
          </div>

          {/* Nav */}
          <nav className="app-nav mt-3">
            {Object.entries(TAB_ICONS).map(([tab, icon]) => (
              <button
                key={tab}
                className={`nav-pill ${activeTab === tab ? "active" : ""}`}
                onClick={() => setActiveTab(tab)}
              >
                <i className={`bi ${icon} me-1`}></i>
                {tab.charAt(0).toUpperCase() + tab.slice(1)}
                {tab === "debug" && debugLog.failures?.length > 0 &&
                  <span className="nav-badge">{debugLog.failures.length}</span>}
              </button>
            ))}
          </nav>
        </div>
      </header>

      {/* ── Main ── */}
      <main className="container-fluid px-4 py-4">

        {/* HOME */}
        {activeTab === "home" && (
          <div className="row g-4">
            <div className="col-12 col-lg-8">
              <div className="card border-0 shadow-sm">
                <div className="card-body">
                  <h5 className="card-title-custom mb-1">Browse by City</h5>
                  <p className="text-secondary small mb-3">Click a city to filter the dashboard.</p>
                  <div className="d-flex flex-wrap gap-2">
                    {cityList.map(city => (
                      <button key={city} className="city-chip" onClick={() => { setFilter("selectedCities", [city]); setActiveTab("dashboard"); }}>
                        {city}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
            <div className="col-12 col-lg-4">
              <div className="row g-3">
                {[
                  { icon: "bi-building", label: "Total Listings", val: stats.total, color: "blue" },
                  { icon: "bi-funnel", label: "Matched", val: stats.filtered, color: "green" },
                  { icon: "bi-geo-alt", label: "Cities", val: stats.cities, color: "purple" },
                  { icon: "bi-star", label: "Avg Score", val: `${stats.avg}/100`, color: "orange" },
                ].map(s => (
                  <div className="col-6" key={s.label}>
                    <div className={`stat-card stat-${s.color}`}>
                      <i className={`bi ${s.icon} stat-icon`}></i>
                      <div className="stat-val">{s.val}</div>
                      <div className="stat-label">{s.label}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Last scrape info */}
            {scrapeInfo && (
              <div className="col-12">
                <div className="card border-0 shadow-sm">
                  <div className="card-body d-flex flex-wrap gap-4 align-items-center">
                    <div><span className="text-secondary small">Last scraped</span><div className="fw-semibold">{scrapeInfo.last_scraped_at || "–"}</div></div>
                    <div><span className="text-secondary small">Deutsche Bank</span><div className="fw-semibold">{scrapeInfo.stats?.base_count ?? 0}</div></div>
                    <div><span className="text-secondary small">IS24</span><div className="fw-semibold">{scrapeInfo.stats?.is24_count ?? 0}</div></div>
                    <div><span className="text-secondary small">Multi-source</span><div className="fw-semibold">{scrapeInfo.stats?.multi_source_count ?? 0}</div></div>
                    <div><span className="text-secondary small">Total (deduped)</span><div className="fw-semibold text-primary">{scrapeInfo.stats?.merged_count ?? 0}</div></div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* DASHBOARD */}
        {activeTab === "dashboard" && (
          <>
            {/* Filter panel */}
            <div className="filter-panel card border-0 shadow-sm mb-4">
              <div className="card-body">
                <div className="d-flex justify-content-between align-items-center mb-3">
                  <h6 className="mb-0 fw-bold"><i className="bi bi-funnel me-2"></i>Filters
                    <span className="ms-2 badge text-bg-secondary">{stats.filtered} / {stats.total}</span>
                  </h6>
                  <div className="d-flex gap-2">
                    <div className="btn-group btn-group-sm">
                      <button className={`btn ${viewMode === "table" ? "btn-primary" : "btn-outline-secondary"}`} onClick={() => setViewMode("table")}><i className="bi bi-table me-1"></i>Table</button>
                      <button className={`btn ${viewMode === "cards" ? "btn-primary" : "btn-outline-secondary"}`} onClick={() => setViewMode("cards")}><i className="bi bi-grid me-1"></i>Cards</button>
                    </div>
                    <button className="btn btn-sm btn-outline-danger" onClick={resetFilters}><i className="bi bi-x-circle me-1"></i>Reset</button>
                  </div>
                </div>
                <div className="row g-2">
                  <div className="col-md-4 col-lg-3">
                    <label className="form-label small fw-semibold">Cities</label>
                    <div className="d-flex gap-1 mb-1">
                      <button className="btn btn-xs btn-outline-secondary" onClick={() => setFilter("selectedCities", cityList)}>All</button>
                      <button className="btn btn-xs btn-outline-secondary" onClick={() => setFilter("selectedCities", [])}>Clear</button>
                    </div>
                    <select multiple className="form-select form-select-sm city-multiselect" value={filters.selectedCities}
                      onChange={e => setFilter("selectedCities", Array.from(e.target.selectedOptions, o => o.value))}>
                      {cityList.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div className="col-6 col-md-4 col-lg-2"><label className="form-label small fw-semibold">Type</label><input className="form-control form-control-sm" value={filters.type} onChange={e => setFilter("type", e.target.value)} placeholder="Wohnung…" /></div>
                  <div className="col-6 col-md-4 col-lg-2"><label className="form-label small fw-semibold">Source</label><input className="form-control form-control-sm" value={filters.source} onChange={e => setFilter("source", e.target.value)} placeholder="is24, db…" /></div>
                  <div className="col-6 col-md-4 col-lg-2"><label className="form-label small fw-semibold">Max Price €</label><input type="number" className="form-control form-control-sm" value={filters.maxPrice} onChange={e => setFilter("maxPrice", e.target.value)} placeholder="400000" /></div>
                  <div className="col-6 col-md-4 col-lg-2">
                    <label className="form-label small fw-semibold">Sort</label>
                    <select className="form-select form-select-sm" value={filters.sortBy} onChange={e => setFilter("sortBy", e.target.value)}>
                      <option value="matchDesc">Best match</option>
                      <option value="priceAsc">Price ↑</option>
                      <option value="priceDesc">Price ↓</option>
                      <option value="sizeDesc">Biggest</option>
                      <option value="roomsDesc">Most rooms</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>

            {loading && <div className="alert alert-info"><span className="spinner-border spinner-border-sm me-2"></span>Loading listings…</div>}
            {error && <div className="alert alert-danger">{error}</div>}
            {!loading && !error && !filteredListings.length && <div className="alert alert-warning">No listings match your filters.</div>}

            {/* TABLE VIEW */}
            {!loading && filteredListings.length > 0 && viewMode === "table" && (
              <div className="card border-0 shadow-sm">
                <div className="table-scroll-wrap">
                  <table className="table table-hover align-middle listing-table mb-0">
                    <thead>
                      <tr className="table-header-row">
                        <th>#</th>
                        <th>Title</th>
                        <th>City</th>
                        <th>Type</th>
                        <th>Source</th>
                        <th>Score</th>
                        <th>Why</th>
                        <th className="num-col">Price</th>
                        <th className="num-col">Size m²</th>
                        <th className="num-col">Rooms</th>
                        <th className="num-col">Built</th>
                        <th className="num-col" title="Broker fee">Broker</th>
                        <th className="num-col" title="Notary ~1.5%">Notary</th>
                        <th className="num-col" title="Transfer tax ~6%">Tax</th>
                        <th className="num-col" title="Land registry ~0.5%">Reg.</th>
                        <th className="num-col fw-bold" title="Total acquisition">Total Cost</th>
                        <th className="num-col" title="Hausgeld / month">Hausgeld</th>
                        <th className="num-col" title="Est. monthly all-in">Monthly</th>
                        <th className="num-col" title="Straight-line distance to Frankfurt city center">km to FFM</th>
                        <th></th>
                      </tr>
                      {/* Column search row */}
                      <tr className="col-search-row">
                        <td></td>
                        <td><input className="col-search-input" value={colSearch.title} onChange={e => setColSearch(p=>({...p,title:e.target.value}))} placeholder="Search…" /></td>
                        <td><input className="col-search-input" value={colSearch.city} onChange={e => setColSearch(p=>({...p,city:e.target.value}))} placeholder="City…" /></td>
                        <td><input className="col-search-input" value={colSearch.type} onChange={e => setColSearch(p=>({...p,type:e.target.value}))} placeholder="Type…" /></td>
                        <td><input className="col-search-input" value={colSearch.source} onChange={e => setColSearch(p=>({...p,source:e.target.value}))} placeholder="Source…" /></td>
                        <td></td>
                        <td></td>
                        <td><input className="col-search-input num-col" value={colSearch.price} onChange={e => setColSearch(p=>({...p,price:e.target.value}))} placeholder="≈price" /></td>
                        <td><input className="col-search-input num-col" value={colSearch.size} onChange={e => setColSearch(p=>({...p,size:e.target.value}))} placeholder="≈m²" /></td>
                        <td><input className="col-search-input num-col" value={colSearch.rooms} onChange={e => setColSearch(p=>({...p,rooms:e.target.value}))} placeholder="≈" /></td>
                        <td></td>
                        <td colSpan="9"></td>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredListings.map((item, idx) => {
                        const totalCost = [item.price, item.brokerFee, item.notaryFee, item.transferTax, item.landRegistryFee]
                          .reduce((a, v) => Number.isFinite(Number(v)) ? a + Number(v) : a, 0);
                        const monthly = estimateMonthly(item);
                        const srcCls = item.source === "immobilienscout24" ? "src-is24" : item.source === "ohne-makler" ? "src-om" : "src-db";
                        const km = kmToFrankfurt(item);
                        return (
                          <tr key={`${item.url}-${idx}`} className="listing-row">
                            <td className="text-secondary small">{idx + 1}</td>
                            <td className="title-cell">{translateTitle(item.title, lang) || "–"}</td>
                            <td className="small">{item.city || "–"}</td>
                            <td className="small">{translateType(item.propertyType, lang) || "–"}</td>
                            <td><span className={`src-pill ${srcCls}`}>{item.source === "immobilienscout24" ? "IS24" : "DB"}</span></td>
                            <td><span className={`score-badge sm ${scoreTag(item.matchScore)}`}>{item.matchScore}</span></td>
                            <td className="small text-secondary reason-cell">{scoreReason(item)}</td>
                            <td className="num-col fw-semibold">{fmtEur(item.price)}</td>
                            <td className="num-col">{fmt(item.sizeM2)}</td>
                            <td className="num-col">{item.rooms ?? "–"}</td>
                            <td className="num-col">{item.yearBuilt ?? "–"}</td>
                            <td className="num-col text-secondary">
                              {fmtEur(item.brokerFee)}{item.feesEstimated && <sup className="text-warning ms-1">~</sup>}
                            </td>
                            <td className="num-col text-secondary">
                              {fmtEur(item.notaryFee)}{item.feesEstimated && <sup className="text-warning ms-1">~</sup>}
                            </td>
                            <td className="num-col text-secondary">
                              {fmtEur(item.transferTax)}{item.feesEstimated && <sup className="text-warning ms-1">~</sup>}
                            </td>
                            <td className="num-col text-secondary">
                              {fmtEur(item.landRegistryFee)}{item.feesEstimated && <sup className="text-warning ms-1">~</sup>}
                            </td>
                            <td className="num-col fw-bold total-cost-cell">{totalCost > 0 ? fmtEur(totalCost) : "–"}</td>
                            <td className="num-col">{item.hausgeld ? fmtEur(item.hausgeld) : <span className="text-secondary">–</span>}</td>
                            <td className="num-col">
                              {monthly ? <span title="mortgage+hausgeld+tax+insurance">{fmtEur(monthly.total)}{monthly.estimated && <sup className="text-warning ms-1">~</sup>}</span> : "–"}
                            </td>
                            <td className="num-col">
                              {km !== null
                                ? <span className={`km-badge ${km <= 10 ? "km-near" : km <= 20 ? "km-mid" : "km-far"}`}>{km} km</span>
                                : <span className="text-secondary">–</span>}
                            </td>
                            <td><a className="btn btn-xs btn-primary" href={item.url} target="_blank" rel="noopener noreferrer"><i className="bi bi-box-arrow-up-right"></i></a></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* CARD VIEW */}
            {!loading && filteredListings.length > 0 && viewMode === "cards" && (
              <div className="row g-3">
                {filteredListings.map((item, idx) => <ListingCard item={item} lang={lang} key={`${item.url}-${idx}`} />)}
              </div>
            )}
          </>
        )}

        {activeTab === "docs" && <DocsTab docs={docs} />}
        {activeTab === "map" && <MapView listings={filteredListings} lang={lang} />}
        {activeTab === "screenshots" && <ScreenshotsTab shots={screenshots} />}
        {activeTab === "snapshots" && <SnapshotsTab />}
        {activeTab === "debug" && <DebugTab scrapeInfo={scrapeInfo} debugLog={debugLog} />}
      </main>
    </div>
  );
}

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(<App />);

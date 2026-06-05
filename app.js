const tableBody = document.getElementById("listingTableBody");
const cityFilter = document.getElementById("cityFilter");
const typeFilter = document.getElementById("typeFilter");
const sourceFilter = document.getElementById("sourceFilter");
const maxPriceFilter = document.getElementById("maxPriceFilter");
const applyFiltersButton = document.getElementById("applyFilters");
const resetFiltersButton = document.getElementById("resetFilters");
const resultsMeta = document.getElementById("resultsMeta");

let allListings = [];

function formatNumber(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "-";
  }
  return Number(value).toLocaleString("de-DE");
}

function renderTable(listings) {
  tableBody.innerHTML = "";

  if (!listings.length) {
    tableBody.innerHTML = `<tr><td colspan="10">No listings match the current filters.</td></tr>`;
    resultsMeta.textContent = "Showing 0 listing(s).";
    return;
  }

  listings.forEach((item, index) => {
    const row = document.createElement("tr");
    row.innerHTML = `
      <td>${index + 1}</td>
      <td>${item.title || "-"}</td>
      <td>${item.city || "-"}</td>
      <td>${item.propertyType || "-"}</td>
      <td>${item.source || "deutsche-bank-immobilien"}</td>
      <td>${formatNumber(item.price)}</td>
      <td>${formatNumber(item.sizeM2)}</td>
      <td>${item.rooms ?? "-"}</td>
      <td>${item.yearBuilt ?? "-"}</td>
      <td>
        <a href="${item.url}" target="_blank" rel="noopener noreferrer">
          Open Listing
        </a>
      </td>
    `;
    tableBody.appendChild(row);
  });

  resultsMeta.textContent = `Showing ${listings.length} of ${allListings.length} listing(s).`;
}

function applyFilters() {
  const cityQuery = cityFilter.value.trim().toLowerCase();
  const typeQuery = typeFilter.value.trim().toLowerCase();
  const sourceQuery = sourceFilter.value.trim().toLowerCase();
  const maxPriceValue = Number(maxPriceFilter.value);
  const hasMaxPrice = !Number.isNaN(maxPriceValue) && maxPriceFilter.value !== "";

  const filtered = allListings.filter((item) => {
    const cityMatch = !cityQuery || (item.city || "").toLowerCase().includes(cityQuery);
    const typeMatch =
      !typeQuery || (item.propertyType || "").toLowerCase().includes(typeQuery);
    const sourceMatch = !sourceQuery || (item.source || "").toLowerCase().includes(sourceQuery);
    const priceMatch = !hasMaxPrice || (Number(item.price) > 0 && Number(item.price) <= maxPriceValue);
    return cityMatch && typeMatch && sourceMatch && priceMatch;
  });

  renderTable(filtered);
}

function resetFilters() {
  cityFilter.value = "";
  typeFilter.value = "";
  sourceFilter.value = "";
  maxPriceFilter.value = "";
  applyFilters();
}

async function initialize() {
  try {
    let response = await fetch("data/listings_multi_source.json");
    if (!response.ok) {
      response = await fetch("data/listings.json");
    }
    allListings = await response.json();
    renderTable(allListings);
  } catch (error) {
    tableBody.innerHTML = `<tr><td colspan="10">Failed to load listings data.</td></tr>`;
    console.error(error);
  }
}

applyFiltersButton.addEventListener("click", applyFilters);
resetFiltersButton.addEventListener("click", resetFilters);
cityFilter.addEventListener("input", applyFilters);
typeFilter.addEventListener("input", applyFilters);
sourceFilter.addEventListener("input", applyFilters);
maxPriceFilter.addEventListener("input", applyFilters);

initialize();

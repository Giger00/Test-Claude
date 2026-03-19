"use strict";

const FUEL_LABELS = {
  benzina_self:    { name: "Benzina Self",    unit: "€/L", icon: "🟢" },
  benzina_servito: { name: "Benzina Servito", unit: "€/L", icon: "🔵" },
  gasolio_self:    { name: "Gasolio Self",    unit: "€/L", icon: "🟠" },
  gasolio_servito: { name: "Gasolio Servito", unit: "€/L", icon: "🔴" },
  gpl_self:        { name: "GPL Self",        unit: "€/L", icon: "🟣" },
  metano_self:     { name: "Metano Self",     unit: "€/kg", icon: "⚪" },
};

// ── Fetch & render prezzi ──────────────────────────────────────────────────
async function loadPrices() {
  try {
    const res  = await fetch("/api/prices");
    const data = await res.json();
    renderPrices(data);
  } catch (err) {
    document.getElementById("last-update").textContent =
      "Errore nel recupero dei prezzi. Riprova più tardi.";
  }
}

function renderPrices({ prices, last_update, next_update, source }) {
  // Date info
  const dt = new Date(last_update);
  document.getElementById("last-update").textContent =
    `Ultimo aggiornamento: ${dt.toLocaleString("it-IT")}`;
  document.getElementById("source-info").textContent = source || "";

  // Next update
  const nt = new Date(next_update);
  document.getElementById("next-update-info").textContent =
    `⏱ Prossimo aggiornamento automatico: ${nt.toLocaleString("it-IT")}`;

  // Price cards
  const grid = document.getElementById("price-grid");
  grid.innerHTML = "";

  Object.entries(prices).forEach(([key, value]) => {
    if (value == null) return;
    const info = FUEL_LABELS[key] || { name: "Altro", unit: "€/L", icon: "⛽" };
    const card  = document.createElement("div");
    card.className = "price-card";

    const nameEl  = document.createElement("span"); nameEl.className  = "fuel-name";
    const priceEl = document.createElement("span"); priceEl.className = "fuel-price";
    const unitEl  = document.createElement("span"); unitEl.className  = "fuel-unit";

    nameEl.textContent  = `${info.icon} ${info.name}`;
    priceEl.textContent = Number(value).toFixed(3).replace(".", ",");
    unitEl.textContent  = info.unit;

    card.appendChild(nameEl);
    card.appendChild(priceEl);
    card.appendChild(unitEl);
    grid.appendChild(card);
  });
}

// ── Calcolatore ───────────────────────────────────────────────────────────
document.getElementById("calc-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fuelType   = document.getElementById("fuel-type").value;
  const distance   = document.getElementById("distance").value;
  const consumption= document.getElementById("consumption").value;

  const params = new URLSearchParams({ fuel_type: fuelType, distance, consumption });
  try {
    const res  = await fetch(`/api/calculate?${params}`);
    const data = await res.json();
    renderResult(data);
  } catch {
    alert("Errore nel calcolo. Riprova.");
  }
});

function renderResult({ price_per_liter, liters_needed, total_cost_eur, fuel_type }) {
  const info = FUEL_LABELS[fuel_type] || { unit: "€/L" };
  document.getElementById("r-price").textContent =
    `${Number(price_per_liter).toFixed(3).replace(".", ",")} ${info.unit}`;
  document.getElementById("r-liters").textContent =
    `${Number(liters_needed).toFixed(2).replace(".", ",")} L`;
  document.getElementById("r-total").textContent =
    `${Number(total_cost_eur).toFixed(2).replace(".", ",")} €`;

  document.getElementById("result").classList.remove("hidden");
}

// ── Init ──────────────────────────────────────────────────────────────────
loadPrices();
// Ricarica i prezzi ogni 30 min lato client (il server li aggiorna ogni 24h)
setInterval(loadPrices, 30 * 60 * 1000);

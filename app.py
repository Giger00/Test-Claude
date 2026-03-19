"""
Calcolatore Prezzi Benzina Italia
Dati aggiornati ogni 24 ore da fonti ufficiali MIMIT / Osservatorio Prezzi Carburanti
"""

import logging
from datetime import datetime, timedelta

import requests
from apscheduler.schedulers.background import BackgroundScheduler
from flask import Flask, jsonify, render_template

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = Flask(__name__)

# ── Cache in memoria ──────────────────────────────────────────────────────────
_cache = {
    "prices": None,
    "last_update": None,
    "source": None,
}

# ── Prezzi di fallback (medie nazionali recenti) ──────────────────────────────
FALLBACK_PRICES = {
    "benzina_self":   1.789,
    "gasolio_self":   1.689,
    "benzina_servito": 1.924,
    "gasolio_servito": 1.829,
    "gpl_self":       0.739,
    "metano_self":    1.349,
}

# ── URL fonte ufficiale MIMIT ─────────────────────────────────────────────────
MIMIT_URL = (
    "https://dgsaie.mise.gov.it/open_data_export.php"
    "?forma=0&id-rilevazione=4"
)

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (compatible; ItalyFuelPriceApp/1.0; "
        "+https://github.com/example/italy-fuel)"
    ),
    "Accept-Language": "it-IT,it;q=0.9",
}


def fetch_mimit_prices() -> dict | None:
    """
    Tenta di scaricare i prezzi medi nazionali settimanali da MIMIT/DGSAIE.
    Restituisce un dict con i prezzi o None in caso di errore.
    """
    try:
        resp = requests.get(MIMIT_URL, headers=HEADERS, timeout=15)
        resp.raise_for_status()

        # Il CSV ha intestazione + righe; proviamo a parsarlo
        lines = resp.text.strip().splitlines()
        if len(lines) < 2:
            return None

        # Tentiamo di trovare i prezzi nell'ultima riga disponibile
        # Formato atteso: data, benzina_self, gasolio_self, gpl, metano, ...
        last = lines[-1].split(";") if ";" in lines[-1] else lines[-1].split(",")
        if len(last) < 4:
            return None

        prices = {
            "benzina_self":    round(float(last[1].replace(",", ".")), 3),
            "gasolio_self":    round(float(last[2].replace(",", ".")), 3),
            "gpl_self":        round(float(last[3].replace(",", ".")), 3),
            "metano_self":     round(float(last[4].replace(",", ".")), 3) if len(last) > 4 else None,
            "benzina_servito": None,
            "gasolio_servito": None,
        }
        # Calcola prezzo servito stimato (+~7.5%)
        prices["benzina_servito"] = round(prices["benzina_self"] * 1.075, 3)
        prices["gasolio_servito"] = round(prices["gasolio_self"] * 1.085, 3)
        return prices

    except Exception as exc:
        logger.warning("Fetch MIMIT fallito: %s", exc)
        return None


def update_prices():
    """Aggiorna i prezzi nella cache."""
    logger.info("Aggiornamento prezzi carburanti…")
    prices = fetch_mimit_prices()

    if prices:
        _cache["prices"] = prices
        _cache["source"] = "MIMIT – Osservatorio Prezzi Carburanti"
        logger.info("Prezzi aggiornati da MIMIT: %s", prices)
    else:
        _cache["prices"] = FALLBACK_PRICES
        _cache["source"] = "Dati di riferimento (fonte MIMIT non raggiungibile)"
        logger.warning("Usando prezzi di fallback")

    _cache["last_update"] = datetime.now().isoformat()


# ── Avvio scheduler ───────────────────────────────────────────────────────────
update_prices()  # Primo aggiornamento immediato

scheduler = BackgroundScheduler()
scheduler.add_job(update_prices, "interval", hours=24)
scheduler.start()


# ── Route API ─────────────────────────────────────────────────────────────────

@app.after_request
def set_security_headers(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"]        = "DENY"
    response.headers["Referrer-Policy"]        = "strict-origin-when-cross-origin"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; "
        "style-src 'self' 'unsafe-inline'; "
        "script-src 'self'; "
        "img-src 'self' data:; "
        "connect-src 'self';"
    )
    return response


@app.get("/api/prices")
def api_prices():
    return jsonify(
        prices=_cache["prices"],
        last_update=_cache["last_update"],
        source=_cache["source"],
        next_update=(
            datetime.fromisoformat(_cache["last_update"]) + timedelta(hours=24)
        ).isoformat(),
    )


VALID_FUEL_TYPES = {
    "benzina_self", "benzina_servito",
    "gasolio_self", "gasolio_servito",
    "gpl_self", "metano_self",
}


@app.get("/api/calculate")
def api_calculate():
    """
    Query params:
      fuel_type : benzina_self | gasolio_self | benzina_servito | gasolio_servito | gpl_self | metano_self
      distance  : km da percorrere (1–10000)
      consumption: litri/100km (0.1–30)
    """
    from flask import request

    fuel_type = request.args.get("fuel_type", "benzina_self")
    if fuel_type not in VALID_FUEL_TYPES:
        return jsonify(error="Tipo carburante non valido"), 400

    try:
        distance    = float(request.args.get("distance", 100))
        consumption = float(request.args.get("consumption", 7))
    except (ValueError, TypeError):
        return jsonify(error="Parametri numerici non validi"), 400

    import math
    if math.isnan(distance) or math.isinf(distance) or not (1 <= distance <= 10_000):
        return jsonify(error="Distanza deve essere tra 1 e 10000 km"), 400
    if math.isnan(consumption) or math.isinf(consumption) or not (0.1 <= consumption <= 30):
        return jsonify(error="Consumo deve essere tra 0.1 e 30 L/100km"), 400

    prices = _cache["prices"] or FALLBACK_PRICES
    price  = prices.get(fuel_type)
    if price is None:
        return jsonify(error="Prezzo non disponibile per questo carburante"), 400

    liters_needed = (distance * consumption) / 100
    total_cost    = round(liters_needed * price, 2)

    return jsonify(
        fuel_type=fuel_type,
        price_per_liter=price,
        distance_km=distance,
        consumption_per_100km=consumption,
        liters_needed=round(liters_needed, 2),
        total_cost_eur=total_cost,
    )


@app.get("/")
def index():
    return render_template("index.html")


if __name__ == "__main__":
    app.run(debug=False, host="0.0.0.0", port=5000)

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from urllib.request import urlopen
from urllib.error import URLError
from datetime import date, timedelta
from pydantic import BaseModel, Field
from decimal import Decimal, ROUND_HALF_UP
import json
import time

app = FastAPI(
    title="Global Finance API",
    description="Global financial intelligence platform",
    version="0.4.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

currencies = [
    # América
    {"code": "COP", "name": "Peso colombiano"},
    {"code": "USD", "name": "Dólar estadounidense"},
    {"code": "MXN", "name": "Peso mexicano"},
    {"code": "BRL", "name": "Real brasileño"},
    {"code": "ARS", "name": "Peso argentino"},
    {"code": "CLP", "name": "Peso chileno"},
    {"code": "PEN", "name": "Sol peruano"},
    {"code": "CAD", "name": "Dólar canadiense"},

    # Europa
    {"code": "EUR", "name": "Euro"},
    {"code": "GBP", "name": "Libra esterlina"},
    {"code": "CHF", "name": "Franco suizo"},
    {"code": "SEK", "name": "Corona sueca"},
    {"code": "NOK", "name": "Corona noruega"},

    # Asia
    {"code": "JPY", "name": "Yen japonés"},
    {"code": "CNY", "name": "Yuan chino"},
    {"code": "KRW", "name": "Won surcoreano"},
    {"code": "INR", "name": "Rupia india"},
    {"code": "SGD", "name": "Dólar de Singapur"},

    # Oceanía
    {"code": "AUD", "name": "Dólar australiano"},
    {"code": "NZD", "name": "Dólar neozelandés"},

    # África
    {"code": "ZAR", "name": "Rand sudafricano"},
    {"code": "EGP", "name": "Libra egipcia"},
]

SUPPORTED_CODES = {c["code"] for c in currencies}

# Caché de 24 horas
CACHE_TTL = 86400
rate_cache = {}
history_cache = {}


# ==========================================
# MODELOS DEL SIMULADOR
# ==========================================

class TransferRequest(BaseModel):
    origin_currency: str = Field(min_length=3, max_length=3)
    target_currency: str = Field(min_length=3, max_length=3)
    amount: Decimal = Field(gt=0)
    exchange_rate: Decimal = Field(gt=0)
    commission_percentage: Decimal = Field(
        default=2,
        ge=0,
        le=100
    )


def round_money(value: Decimal) -> Decimal:
    return value.quantize(
        Decimal("0.01"),
        rounding=ROUND_HALF_UP
    )


# ==========================================
# ENDPOINTS GENERALES
# ==========================================

@app.get("/")
def root():
    return {"message": "Global Finance API"}


@app.get("/api/v1/health")
def health():
    return {"status": "online"}


@app.get("/api/v1/currencies")
def get_currencies():
    return currencies


# ==========================================
# TASAS DE CAMBIO
# ==========================================

@app.get("/api/v1/rates/{base}")
def get_rates(base: str):
    base = base.upper()

    if base not in SUPPORTED_CODES:
        raise HTTPException(
            status_code=400,
            detail="Moneda no soportada"
        )

    cached = rate_cache.get(base)

    if cached and time.time() < cached["expires_at"]:
        return cached["data"]

    try:
        url = f"https://open.er-api.com/v6/latest/{base}"

        with urlopen(url, timeout=10) as response:
            data = json.load(response)

        if data.get("result") != "success":
            raise ValueError("Respuesta inválida")

        result = {
            "base": base,
            "rates": data["rates"],
            "last_update": data["time_last_update_utc"]
        }

        rate_cache[base] = {
            "data": result,
            "expires_at": time.time() + CACHE_TTL
        }

        return result

    except (URLError, TimeoutError, ValueError, KeyError):
        raise HTTPException(
            status_code=502,
            detail="No se pudieron obtener las tasas de cambio"
        )


# ==========================================
# HISTORIAL DE TASAS
# ==========================================

@app.get("/api/v1/history/{base}/{target}")
def get_history(
    base: str,
    target: str,
    days: int = Query(default=7, ge=1, le=30)
):
    base = base.upper()
    target = target.upper()

    if base not in SUPPORTED_CODES or target not in SUPPORTED_CODES:
        raise HTTPException(
            status_code=400,
            detail="Moneda no soportada"
        )

    today = date.today()
    cache_key = (base, target, days, today.isoformat())

    cached = history_cache.get(cache_key)

    if cached and time.time() < cached["expires_at"]:
        return cached["data"]

    history = []
    missing_dates = []

    for i in range(days, 0, -1):
        current_date = today - timedelta(days=i)
        date_str = current_date.isoformat()

        urls = [
            (
                "https://cdn.jsdelivr.net/npm/"
                f"@fawazahmed0/currency-api@{date_str}"
                f"/v1/currencies/{base.lower()}.json"
            ),
            (
                f"https://{date_str}.currency-api.pages.dev"
                f"/v1/currencies/{base.lower()}.json"
            )
        ]

        rate = None

        for url in urls:
            try:
                with urlopen(url, timeout=5) as response:
                    data = json.load(response)

                rate = data[base.lower()].get(target.lower())

                if rate is not None:
                    break

            except (
                URLError,
                TimeoutError,
                ValueError,
                KeyError
            ):
                continue

        if rate is not None:
            history.append({
                "date": date_str,
                "rate": rate
            })
        else:
            missing_dates.append(date_str)

    if not history:
        raise HTTPException(
            status_code=502,
            detail="No se pudieron obtener datos históricos"
        )

    result = {
        "base": base,
        "target": target,
        "days": days,
        "history": history,
        "missing_dates": missing_dates,
        "source": "Currency API"
    }

    # Si faltan fechas, reintentar antes de 24 horas.
    ttl = 300 if missing_dates else CACHE_TTL

    history_cache[cache_key] = {
        "data": result,
        "expires_at": time.time() + ttl
    }

    return result


# ==========================================
# SIMULADOR DE TRANSFERENCIAS
# ==========================================

@app.post("/api/v1/transfers/simulate")
def simulate_transfer(data: TransferRequest):
    origin = data.origin_currency.upper()
    target = data.target_currency.upper()

    if origin not in SUPPORTED_CODES or target not in SUPPORTED_CODES:
        raise HTTPException(
            status_code=400,
            detail="Moneda no soportada"
        )

    if origin == target:
        raise HTTPException(
            status_code=400,
            detail="Las monedas deben ser diferentes"
        )

    amount = data.amount
    rate = data.exchange_rate
    percentage = data.commission_percentage

    commission = round_money(
        amount * percentage / Decimal("100")
    )

    total_payment = round_money(
        amount + commission
    )

    received_amount = round_money(
        amount * rate
    )

    return {
        "status": "success",
        "origin_currency": origin,
        "target_currency": target,
        "amount": float(amount),
        "exchange_rate": float(rate),
        "commission_percentage": float(percentage),
        "commission": float(commission),
        "total_payment": float(total_payment),
        "received_amount": float(received_amount),
        "simulation": True
    }
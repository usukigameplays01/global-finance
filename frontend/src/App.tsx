import { useEffect, useState } from "react";
import "./App.css";

const API_URL = "http://127.0.0.1:8000/api/v1";

type Currency = {
  code: string;
  name: string;
};

type RatesResponse = {
  base: string;
  rates: Record<string, number>;
  last_update: string;
};

type HistoryPoint = {
  date: string;
  rate: number;
};

type HistoryResponse = {
  base: string;
  target: string;
  days: number;
  history: HistoryPoint[];
  missing_dates: string[];
  source: string;
};

type Simulation = {
  amount: number;
  commission: number;
  total: number;
  received: number;
  rate: number;
  feePercent: number;
  from: string;
  to: string;
};

function formatNumber(value: number): string {
  return new Intl.NumberFormat("es-CO", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatRate(value: number): string {
  return new Intl.NumberFormat("es-CO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 10,
  }).format(value);
}

function formatDate(value: string): string {
  const parts = value.split("-");
  return `${parts[2]}/${parts[1]}`;
}

/* ==========================================
   CONSULTA DE TASAS
   ========================================== */

function useExchangeRate(from: string, to: string) {
  const [rates, setRates] = useState<RatesResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    setRates(null);
    setError("");

    if (from === to) {
      setLoading(false);
      return () => controller.abort();
    }

    setLoading(true);

    async function loadRates() {
      try {
        const response = await fetch(
          `${API_URL}/rates/${from}`,
          { signal: controller.signal }
        );

        if (!response.ok) {
          throw new Error("Error consultando tasas");
        }

        const data: RatesResponse = await response.json();

        if (!controller.signal.aborted) {
          setRates(data);
        }
      } catch {
        if (!controller.signal.aborted) {
          setError("No se pudo obtener la tasa de cambio.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadRates();

    return () => controller.abort();
  }, [from, to]);

  const rate =
    from === to
      ? 1
      : rates?.base === from
        ? rates.rates[to]
        : undefined;

  const validRate =
    !loading &&
    rate !== undefined &&
    Number.isFinite(rate) &&
    rate > 0;

  return {
    rate,
    validRate,
    loading,
    error,
    rates,
  };
}

/* ==========================================
   GRÁFICA HISTÓRICA
   ========================================== */

function HistoryChart({ points }: { points: HistoryPoint[] }) {
  if (points.length === 0) {
    return <p>No hay datos históricos disponibles.</p>;
  }

  const width = 720;
  const height = 240;
  const paddingX = 16;
  const paddingY = 20;

  const values = points.map((point) => point.rate);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min;

  const coordinates = points.map((point, index) => {
    const x =
      points.length === 1
        ? width / 2
        : paddingX +
          (index / (points.length - 1)) *
            (width - paddingX * 2);

    const y =
      range === 0
        ? height / 2
        : height -
          paddingY -
          ((point.rate - min) / range) *
            (height - paddingY * 2);

    return { x, y, ...point };
  });

  const line = coordinates
    .map((point) => `${point.x},${point.y}`)
    .join(" ");

  return (
    <div className="chart-container">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Gráfica histórica del tipo de cambio"
      >
        {[0, 1, 2, 3, 4].map((index) => {
          const y =
            paddingY +
            (index / 4) * (height - paddingY * 2);

          return (
            <line
              key={index}
              className="chart-grid"
              x1={paddingX}
              x2={width - paddingX}
              y1={y}
              y2={y}
            />
          );
        })}

        <polyline
          className="chart-line"
          points={line}
          fill="none"
          strokeWidth="3"
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {coordinates.map((point) => (
          <circle
            key={point.date}
            className="chart-dot"
            cx={point.x}
            cy={point.y}
            r="4.5"
          >
            <title>
              {point.date}: {formatRate(point.rate)}
            </title>
          </circle>
        ))}
      </svg>

      <div className="chart-dates">
        <span>{formatDate(points[0].date)}</span>
        <span>
          {formatDate(points[points.length - 1].date)}
        </span>
      </div>
    </div>
  );
}

/* ==========================================
   SELECTOR REUTILIZABLE DE MONEDAS
   ========================================== */

function CurrencySelect({
  id,
  label,
  value,
  onChange,
  currencies,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  currencies: Currency[];
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>

      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={currencies.length === 0}
      >
        {currencies.length === 0 && (
          <option value={value}>Cargando monedas...</option>
        )}

        {currencies.map((currency) => (
          <option key={currency.code} value={currency.code}>
            {currency.code} — {currency.name}
          </option>
        ))}
      </select>
    </div>
  );
}

/* ==========================================
   SIMULADOR DE TRANSFERENCIAS
   ========================================== */

function TransferSimulator({
  currencies,
}: {
  currencies: Currency[];
}) {
  const [from, setFrom] = useState("COP");
  const [to, setTo] = useState("USD");

  const [amount, setAmount] = useState("10000");
  const [commission, setCommission] = useState("2");
  const [desired, setDesired] = useState("");

  const [simulation, setSimulation] =
    useState<Simulation | null>(null);

  const {
    rate,
    validRate,
    loading,
    error,
  } = useExchangeRate(from, to);

  const numericAmount = Number(amount);
  const feePercent = Number(commission);
  const desiredAmount = Number(desired);

  const validAmount =
    amount.trim() !== "" &&
    Number.isFinite(numericAmount) &&
    numericAmount > 0;

  const validFee =
    commission.trim() !== "" &&
    Number.isFinite(feePercent) &&
    feePercent >= 0 &&
    feePercent <= 100;

  const inverseAmount =
    desired.trim() !== "" &&
    Number.isFinite(desiredAmount) &&
    desiredAmount > 0 &&
    validFee &&
    validRate &&
    rate !== undefined
      ? desiredAmount / rate
      : null;

  const inverseCommission =
    inverseAmount !== null
      ? inverseAmount * feePercent / 100
      : null;

  const inverseTotal =
    inverseAmount !== null && inverseCommission !== null
      ? inverseAmount + inverseCommission
      : null;

  useEffect(() => {
    setSimulation(null);
  }, [from, to, amount, commission]);

  function simulateTransfer() {
    if (
      !validAmount ||
      !validFee ||
      !validRate ||
      rate === undefined
    ) {
      return;
    }

    const fee = numericAmount * feePercent / 100;

    setSimulation({
      amount: numericAmount,
      commission: fee,
      total: numericAmount + fee,
      received: numericAmount * rate,
      rate,
      feePercent,
      from,
      to,
    });
  }

  function swapCurrencies() {
    setFrom(to);
    setTo(from);
    setSimulation(null);
  }

  return (
    <section className="transfer-panel">
      <div className="transfer-header">
        <p className="result-label">
          Transferencias internacionales
        </p>
        <h2>Simulador de transferencias</h2>
      </div>

      <div className="transfer-form">
        <div
          className="currency-row"
          style={{ marginTop: 0 }}
        >
          <CurrencySelect
            id="transfer-from"
            label="Moneda de origen"
            value={from}
            onChange={setFrom}
            currencies={currencies}
          />

          <button
            type="button"
            className="swap-button"
            aria-label="Intercambiar monedas de transferencia"
            onClick={swapCurrencies}
          >
            ⇄
          </button>

          <CurrencySelect
            id="transfer-to"
            label="Moneda de destino"
            value={to}
            onChange={setTo}
            currencies={currencies}
          />
        </div>

        <p className="transfer-hint">
          Selecciona las monedas de forma independiente
          al conversor.
        </p>

        <div className="transfer-fields">
          <div className="field">
            <label htmlFor="transfer-amount">
              Monto a enviar ({from})
            </label>

            <input
              id="transfer-amount"
              type="number"
              min="0"
              step="any"
              value={amount}
              onChange={(event) =>
                setAmount(event.target.value)
              }
            />
          </div>

          <div className="field">
            <label htmlFor="commission">
              Comisión (%)
            </label>

            <input
              id="commission"
              type="number"
              min="0"
              max="100"
              step="any"
              value={commission}
              onChange={(event) =>
                setCommission(event.target.value)
              }
            />
          </div>
        </div>

        <p className="transfer-rate">
          {loading
            ? "Consultando tasa de cambio..."
            : error
              ? error
              : validRate && rate !== undefined
                ? `Tipo de cambio: 1 ${from} = ${formatRate(rate)} ${to}`
                : "Tipo de cambio no disponible."}
        </p>

        <button
          type="button"
          className="simulate-button"
          disabled={!validAmount || !validFee || !validRate}
          onClick={simulateTransfer}
        >
          Simular transferencia
        </button>
      </div>

      {simulation && (
        <div className="transfer-summary" aria-live="polite">
          <p className="result-label">
            Resumen de la simulación
          </p>

          <div className="summary-row">
            <span>Monto enviado</span>
            <strong>
              {formatNumber(simulation.amount)} {simulation.from}
            </strong>
          </div>

          <div className="summary-row">
            <span>
              Comisión ({formatNumber(simulation.feePercent)} %)
            </span>
            <strong>
              {formatNumber(simulation.commission)} {simulation.from}
            </strong>
          </div>

          <div className="summary-row">
            <span>Tipo de cambio</span>
            <strong>
              {formatRate(simulation.rate)}
            </strong>
          </div>

          <div className="summary-row">
            <span>Total a pagar</span>
            <strong>
              {formatNumber(simulation.total)} {simulation.from}
            </strong>
          </div>

          <div className="received-box">
            <p className="result-label">
              El destinatario recibiría
            </p>

            <p className="received-value">
              {formatNumber(simulation.received)}{" "}
              <span>{simulation.to}</span>
            </p>
          </div>
        </div>
      )}

      <div className="transfer-form">
        <p className="result-label">
          Cálculo inverso
        </p>

        <h2>¿Cuánto necesitas enviar?</h2>

        <div className="field">
          <label htmlFor="desired-amount">
            Monto que debe recibir el destinatario ({to})
          </label>

          <input
            id="desired-amount"
            type="number"
            min="0"
            step="any"
            placeholder="Ej. 100"
            value={desired}
            onChange={(event) =>
              setDesired(event.target.value)
            }
          />
        </div>

        <p className="transfer-hint">
          Se aplica la comisión del {commission || "—"} %
          configurada arriba.
        </p>

        {inverseAmount !== null &&
          inverseCommission !== null &&
          inverseTotal !== null && (
            <div className="received-box" aria-live="polite">
              <div className="summary-row">
                <span>Monto a enviar</span>
                <strong>
                  {formatNumber(inverseAmount)} {from}
                </strong>
              </div>

              <div className="summary-row">
                <span>Comisión estimada</span>
                <strong>
                  {formatNumber(inverseCommission)} {from}
                </strong>
              </div>

              <p
                className="result-label"
                style={{ marginTop: 16 }}
              >
                Total estimado a pagar
              </p>

              <p className="received-value">
                {formatNumber(inverseTotal)}{" "}
                <span>{from}</span>
              </p>
            </div>
          )}
      </div>

      <p className="simulation-note">
        Simulación informativa. La comisión se suma al monto
        que paga el emisor y no se descuenta al destinatario.
        No se realiza ninguna transferencia real.
      </p>
    </section>
  );
}

/* ==========================================
   APLICACIÓN PRINCIPAL
   ========================================== */

function App() {
  const [currencies, setCurrencies] = useState<Currency[]>([]);
  const [fromCurrency, setFromCurrency] = useState("COP");
  const [toCurrency, setToCurrency] = useState("USD");
  const [amount, setAmount] = useState("10000");
  const [currencyError, setCurrencyError] = useState("");

  const [days, setDays] = useState(7);
  const [history, setHistory] =
    useState<HistoryResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");

  const {
    rate,
    validRate,
    loading: rateLoading,
    error: rateError,
    rates,
  } = useExchangeRate(fromCurrency, toCurrency);

  useEffect(() => {
    const controller = new AbortController();

    async function loadCurrencies() {
      try {
        const response = await fetch(
          `${API_URL}/currencies`,
          { signal: controller.signal }
        );

        if (!response.ok) {
          throw new Error("Error cargando monedas");
        }

        const data: Currency[] = await response.json();

        if (!controller.signal.aborted) {
          setCurrencies(data);
        }
      } catch {
        if (!controller.signal.aborted) {
          setCurrencyError("No se pudieron cargar las monedas.");
        }
      }
    }

    void loadCurrencies();

    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    setHistory(null);
    setHistoryError("");

    if (fromCurrency === toCurrency) {
      setHistoryLoading(false);
      return () => controller.abort();
    }

    setHistoryLoading(true);

    async function loadHistory() {
      try {
        const response = await fetch(
          `${API_URL}/history/${fromCurrency}/${toCurrency}?days=${days}`,
          { signal: controller.signal }
        );

        if (!response.ok) {
          throw new Error("Error cargando histórico");
        }

        const data: HistoryResponse = await response.json();

        if (!controller.signal.aborted) {
          setHistory(data);
        }
      } catch {
        if (!controller.signal.aborted) {
          setHistoryError("No se pudo cargar el histórico.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setHistoryLoading(false);
        }
      }
    }

    void loadHistory();

    return () => controller.abort();
  }, [fromCurrency, toCurrency, days]);

  const numericAmount = Number(amount);

  const convertedAmount =
    validRate &&
    rate !== undefined &&
    amount.trim() !== "" &&
    Number.isFinite(numericAmount) &&
    numericAmount > 0
      ? numericAmount * rate
      : null;

  const historyPoints = history?.history ?? [];
  const historyValues = historyPoints.map((point) => point.rate);

  const minimum = historyValues.length
    ? Math.min(...historyValues)
    : null;

  const maximum = historyValues.length
    ? Math.max(...historyValues)
    : null;

  return (
    <div className="app">
      <header className="site-header">
        <div className="brand">
          <span className="brand-mark">GF</span>
          <span>Global Finance</span>
        </div>

        <span className="header-section">Divisas</span>
      </header>

      <main className="page">
        <div className="page-heading">
          <p className="breadcrumb">
            Mercados / Divisas
          </p>

          <h1>Conversor de divisas</h1>

          <p className="subtitle">
            Consulta equivalencias y evolución histórica
            entre monedas.
          </p>
        </div>

        {currencyError && (
          <p className="error">{currencyError}</p>
        )}

        <section className="converter">
          <div className="converter-form">
            <div className="field">
              <label htmlFor="amount">Monto</label>

              <input
                id="amount"
                type="number"
                min="0"
                step="any"
                value={amount}
                onChange={(event) =>
                  setAmount(event.target.value)
                }
              />
            </div>

            <div className="currency-row">
              <CurrencySelect
                id="from-currency"
                label="De"
                value={fromCurrency}
                onChange={setFromCurrency}
                currencies={currencies}
              />

              <button
                type="button"
                className="swap-button"
                aria-label="Intercambiar monedas del conversor"
                onClick={() => {
                  setFromCurrency(toCurrency);
                  setToCurrency(fromCurrency);
                }}
              >
                ⇄
              </button>

              <CurrencySelect
                id="to-currency"
                label="A"
                value={toCurrency}
                onChange={setToCurrency}
                currencies={currencies}
              />
            </div>
          </div>

          <div className="result-panel" aria-live="polite">
            <p className="result-label">Resultado</p>

            {rateLoading ? (
              <p>Consultando tasa de cambio...</p>
            ) : rateError ? (
              <p className="error">{rateError}</p>
            ) : convertedAmount !== null ? (
              <p className="result-value">
                {formatNumber(convertedAmount)}
                <span className="result-currency">
                  {toCurrency}
                </span>
              </p>
            ) : (
              <p>Ingresa un monto válido.</p>
            )}

            {validRate && rate !== undefined && (
              <p className="rate">
                1 {fromCurrency} = {formatRate(rate)} {toCurrency}
              </p>
            )}

            {rates && (
              <p className="updated">
                Última actualización: {rates.last_update}
              </p>
            )}
          </div>
        </section>

        <section className="history-panel">
          <div className="history-header">
            <div>
              <p className="result-label">
                Mercado de divisas
              </p>

              <h2>Evolución histórica</h2>

              <p className="history-pair">
                {fromCurrency} / {toCurrency}
              </p>
            </div>

            <div className="period-selector">
              {[7, 15, 30].map((period) => (
                <button
                  key={period}
                  type="button"
                  className={`period-button${
                    days === period ? " active" : ""
                  }`}
                  aria-pressed={days === period}
                  onClick={() => setDays(period)}
                >
                  {period}D
                </button>
              ))}
            </div>
          </div>

          {fromCurrency === toCurrency ? (
            <p>
              Selecciona dos monedas distintas para consultar
              el histórico.
            </p>
          ) : historyLoading ? (
            <p>Cargando histórico...</p>
          ) : historyError ? (
            <p className="error">{historyError}</p>
          ) : (
            <>
              <HistoryChart points={historyPoints} />

              {minimum !== null && maximum !== null && (
                <div className="history-stats">
                  <div className="stat">
                    <span>Mínimo</span>
                    <strong>
                      {formatRate(minimum)} {toCurrency}
                    </strong>
                  </div>

                  <div className="stat">
                    <span>Máximo</span>
                    <strong>
                      {formatRate(maximum)} {toCurrency}
                    </strong>
                  </div>
                </div>
              )}

              {history && history.missing_dates.length > 0 && (
                <p className="updated">
                  Algunas fechas no tienen datos disponibles.
                </p>
              )}

              {history && (
                <p className="attribution">
                  Fuente histórica: {history.source}
                </p>
              )}
            </>
          )}
        </section>

        <TransferSimulator currencies={currencies} />

        <p className="attribution">
          Fuente de tasas:{" "}
          <a
            href="https://www.exchangerate-api.com/"
            target="_blank"
            rel="noreferrer"
          >
            ExchangeRate-API
          </a>
        </p>
      </main>
    </div>
  );
}

export default App;
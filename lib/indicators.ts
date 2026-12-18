/** One candle. Non-null volume adds a volume pane. */
export type Candle = {
  time: string
  open: number
  high: number
  low: number
  close: number
  volume?: number
}

export type IndicatorLine = {
  name: string
  /** Same length as candles; null where not computable */
  values: (number | null)[]
  color: string
  /** histogram: bars around 0 (positive up-color, negative down-color) */
  kind?: "line" | "histogram"
}

/** Indicator. Pass hand-computed values in this shape for custom indicators */
export type Indicator = {
  name: string
  /** true: overlay on candles, false: separate pane below */
  overlay: boolean
  lines: IndicatorLine[]
  /** dashed level lines (e.g. RSI 30/70) */
  levels?: number[]
  /** fixed y range (e.g. RSI 0–100) */
  range?: [number, number]
}

// math ported from funnest-charts core/indicators/math.ts; output matches input
// length, NaN where unknown

const empty = (n: number) => new Array<number>(n).fill(NaN)

function smaOf(src: number[], period: number) {
  const out = empty(src.length)
  if (period < 1) return out
  let sum = 0
  let valid = 0
  for (let i = 0; i < src.length; i++) {
    const v = src[i]
    if (Number.isNaN(v)) {
      sum = 0
      valid = 0
      continue
    }
    sum += v
    valid++
    if (valid > period) sum -= src[i - period]
    if (valid >= period) out[i] = sum / period
  }
  return out
}

/** EMA seeded with the SMA of the first period values (leading NaNs skipped) */
function emaOf(src: number[], period: number) {
  const out = empty(src.length)
  if (period < 1) return out
  const k = 2 / (period + 1)
  let prev = NaN
  let seedSum = 0
  let seedCount = 0
  for (let i = 0; i < src.length; i++) {
    const v = src[i]
    if (Number.isNaN(v)) continue
    if (Number.isNaN(prev)) {
      seedSum += v
      seedCount++
      if (seedCount === period) out[i] = prev = seedSum / period
      continue
    }
    out[i] = prev = v * k + prev * (1 - k)
  }
  return out
}

/** Rolling population stdev */
function stdevOf(src: number[], period: number) {
  const out = empty(src.length)
  const mean = smaOf(src, period)
  for (let i = period - 1; i < src.length; i++) {
    const m = mean[i]
    if (Number.isNaN(m)) continue
    let acc = 0
    for (let j = i - period + 1; j <= i; j++) acc += (src[j] - m) ** 2
    out[i] = Math.sqrt(acc / period)
  }
  return out
}

/** Wilder RSI */
function rsiOf(src: number[], period: number) {
  const out = empty(src.length)
  if (period < 1 || src.length <= period) return out
  let gain = 0
  let loss = 0
  for (let i = 1; i <= period; i++) {
    const d = src[i] - src[i - 1]
    if (d > 0) gain += d
    else loss -= d
  }
  gain /= period
  loss /= period
  const value = () =>
    loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss)
  out[period] = value()
  for (let i = period + 1; i < src.length; i++) {
    const d = src[i] - src[i - 1]
    gain = (gain * (period - 1) + Math.max(d, 0)) / period
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period
    out[i] = value()
  }
  return out
}

// built-in indicators

/** line colors distinct from the up/down candle colors (funnest SERIES_COLORS) */
const COLORS = ["#12B886", "#FF9F0A", "#7048E8", "#8B95A1", "#F06595", "#15AABF"]

const closes = (data: Candle[]) => data.map((d) => d.close)
const line = (
  name: string,
  values: number[],
  color: string,
  kind?: IndicatorLine["kind"]
): IndicatorLine => ({
  name,
  values: values.map((v) => (Number.isNaN(v) ? null : v)),
  color,
  ...(kind && { kind }),
})

/** simple moving averages */
export function ma(data: Candle[], periods = [5, 20, 60, 120]): Indicator {
  return {
    name: `MA ${periods.join("·")}`,
    overlay: true,
    lines: periods.map((p, i) =>
      line(`MA${p}`, smaOf(closes(data), p), COLORS[i % COLORS.length])
    ),
  }
}

/** exponential moving averages */
export function ema(data: Candle[], periods = [12, 26]): Indicator {
  return {
    name: `EMA ${periods.join("·")}`,
    overlay: true,
    lines: periods.map((p, i) =>
      line(`EMA${p}`, emaOf(closes(data), p), COLORS[(i + 4) % COLORS.length])
    ),
  }
}

/** Bollinger bands: SMA ± mult × stdev */
export function bollinger(data: Candle[], period = 20, mult = 2): Indicator {
  const src = closes(data)
  const mid = smaOf(src, period)
  const sd = stdevOf(src, period)
  return {
    name: `BB ${period} ${mult}`,
    overlay: true,
    lines: [
      line("BB upper", mid.map((m, i) => m + mult * sd[i]), "#7048E8"),
      line("BB mid", mid, "#FF9F0A"),
      line("BB lower", mid.map((m, i) => m - mult * sd[i]), "#7048E8"),
    ],
  }
}

/** relative strength index (overbought 70 / oversold 30) */
export function rsi(data: Candle[], period = 14): Indicator {
  return {
    name: `RSI ${period}`,
    overlay: false,
    lines: [line("RSI", rsiOf(closes(data), period), "#7048E8")],
    levels: [30, 70],
    range: [0, 100],
  }
}

/** MACD: fast−slow EMA diff, signal line, histogram */
export function macd(data: Candle[], fast = 12, slow = 26, signal = 9): Indicator {
  const src = closes(data)
  const f = emaOf(src, fast)
  const s = emaOf(src, slow)
  const m = f.map((v, i) => v - s[i])
  const sig = emaOf(m, signal)
  return {
    name: `MACD ${fast} ${slow} ${signal}`,
    overlay: false,
    lines: [
      line("Hist", m.map((v, i) => v - sig[i]), "#8B95A1", "histogram"),
      line("MACD", m, "#12B886"),
      line("Signal", sig, "#FF9F0A"),
    ],
    levels: [0],
  }
}

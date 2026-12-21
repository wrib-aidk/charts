import { CandlestickChart } from "@/components/ui/candlestick-chart"
import {
  Surface3DChart,
  type SurfaceRow,
} from "@/components/ui/surface-3d-chart"
import { bollinger, ma, macd, rsi, type Candle } from "@/lib/indicators"

const TENORS = ["3M", "6M", "1Y", "2Y", "3Y", "5Y", "10Y", "20Y", "30Y"]
const YEARS = [0.25, 0.5, 1, 2, 3, 5, 10, 20, 30]

// Demo Nelson-Siegel curves: level/slope random walk (fixed seed)
function sampleCurves(count = 250): SurfaceRow[] {
  let seed = 7
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5
  let level = 3.5
  let slope = -0.6
  return Array.from({ length: count }, (_, i) => {
    level += rand() * 0.02
    slope += rand() * 0.02
    return {
      date: new Date(Date.UTC(2024, 0, 1) + i * 86_400_000)
        .toISOString()
        .slice(0, 10),
      values: YEARS.map((t) => {
        const f = (1 - Math.exp(-t / 2)) / (t / 2)
        return +(level + slope * f + 0.8 * (f - Math.exp(-t / 2))).toFixed(3)
      }),
    }
  })
}

// Demo random walk (fixed seed so SSR matches)
function sampleCandles(count = 500): Candle[] {
  let seed = 42
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  let close = 70000
  return Array.from({ length: count }, (_, i) => {
    const open = close
    close = Math.round(open * (1 + (rand() - 0.5) * 0.04))
    return {
      time: new Date(Date.UTC(2024, 0, 1) + i * 86_400_000)
        .toISOString()
        .slice(0, 10),
      open,
      high: Math.round(Math.max(open, close) * (1 + rand() * 0.015)),
      low: Math.round(Math.min(open, close) * (1 - rand() * 0.015)),
      close,
      volume: Math.round((0.5 + rand()) * 1_000_000),
    }
  })
}

export default function Page() {
  const data = sampleCandles()
  return (
    <main className="flex min-h-svh flex-col gap-4 p-6">
      <h1 className="font-medium">Candlestick</h1>
      <CandlestickChart
        data={data}
        indicators={[ma(data, [5, 20, 60]), bollinger(data), rsi(data), macd(data)]}
        className="h-[640px]"
      />
      <p className="font-mono text-xs text-muted-foreground">
        Wheel: zoom · Drag: pan (inertia) · Price-axis drag: scale · Dblclick:
        reset · (Press <kbd>d</kbd> to toggle dark mode)
      </p>
      <h1 className="font-medium">3D surface (demo: yield curves)</h1>
      <Surface3DChart
        yLabels={TENORS}
        data={sampleCurves()}
        unit="%"
        slice
        aria-label="Yield-curve 3D surface: date × tenor × rate"
        className="h-[560px]"
      />
      <p className="font-mono text-xs text-muted-foreground">
        Drag: rotate · Wheel: zoom · Wheel-button drag: pan · Dblclick: reset ·
        Click: slice there (x = date / y = tenor toggle above the line)
      </p>
    </main>
  )
}

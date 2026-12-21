import { CandlestickChart } from "@/components/ui/candlestick-chart"
import {
  NodeLinkChart,
  type LinkDatum,
  type NodeDatum,
} from "@/components/ui/node-link-chart"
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

const SECTORS = ["Tech", "Finance", "Energy"]

// Demo correlation network: 8 names per sector, size = market cap, links denser
// within a sector; cross-sector links are one-way spillovers, some in-sector
// ones mutual (fixed seed)
function sampleNetwork() {
  let seed = 11
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const nodes: NodeDatum[] =SECTORS.flatMap((sector, category) =>
    Array.from({ length: 8 }, (_, i) => {
      const cap = Math.round(20 + rand() * 480)
      return {
        name: `${sector[0]}${i + 1}`,
        category,
        value: cap,
        symbolSize: 8 + Math.sqrt(cap) * 1.2,
      }
    })
  )
  const links: LinkDatum[] = []
  for (const [a, from] of nodes.entries())
    for (const to of nodes.slice(a + 1)) {
      const same = from.category === to.category
      if (rand() < (same ? 0.35 : 0.04))
        links.push({
          source: from.name,
          target: to.name,
          value: +((same ? 0.6 : 0.4) + rand() * 0.3).toFixed(2),
          direction: !same ? "forward" : rand() < 0.3 ? "both" : "none",
        })
    }
  return { nodes, links }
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
      <h1 className="font-medium">
        Node-link (demo: simulated sector correlation network)
      </h1>
      <NodeLinkChart
        {...sampleNetwork()}
        categories={SECTORS}
        aria-label="Simulated correlation network: node size = market cap, link = correlation"
        className="h-[560px]"
      />
      <p className="font-mono text-xs text-muted-foreground">
        Wheel: zoom · Drag: pan / move node · Dblclick: reset · Hover: neighbors · Legend: toggle
        sector · Node size = market cap, link width = correlation · → spillover,
        ↔ mutual, plain line = correlation only
      </p>
    </main>
  )
}

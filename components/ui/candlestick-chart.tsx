"use client"

import { useEffect, useRef } from "react"
import {
  MinusSignIcon,
  PlusSignIcon,
  RefreshIcon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  BarChart,
  CandlestickChart as CandlestickSeries,
  LineChart,
} from "echarts/charts"
import {
  DataZoomComponent,
  GraphicComponent,
  GridComponent,
  MarkLineComponent,
  TooltipComponent,
} from "echarts/components"
import * as echarts from "echarts/core"
import { CanvasRenderer } from "echarts/renderers"

import { Button } from "@/components/ui/button"
import { themeColors } from "@/lib/chart-theme"
import type { Candle, Indicator, IndicatorLine } from "@/lib/indicators"
import { cn } from "@/lib/utils"

export type { Candle, Indicator }

echarts.use([
  CandlestickSeries,
  LineChart,
  BarChart,
  GridComponent,
  TooltipComponent,
  DataZoomComponent,
  MarkLineComponent,
  GraphicComponent,
  CanvasRenderer,
])

const UP = "#F04452" // Korean style: up=red, down=blue (funnest CandlePlot defaults)
const DOWN = "#3182F6"
const BAR_SPACING = 8 // px per candle on reset (FnChart TimeScale default)
const RIGHT_OFFSET = 5 // empty slots right of the last candle (FnChart rightOffset)
const MIN_BARS = 10 // candles visible when fully zoomed in
const GRID_BARS = 5 // vertical grid interval (bars)
const LABEL_MIN_PX = 80 // min spacing between x labels
const ZOOM_STEP = 1.25 // zoom per button click
const AXIS_DRAG_SPEED = 0.004 // zoom per px of price-axis drag (FnChart interaction)
const KINETIC_MIN_VELOCITY = 0.05 // px/ms; slower release = no inertia
const KINETIC_STOP_VELOCITY = 0.02
const KINETIC_FRICTION = 0.9965 // decay per ms (FnChart mouse inertia)
const WHEEL_ZOOM_SPEED = 0.0007 // ~7% zoom per 100px wheel notch (FnChart)
const WHEEL_LINE_PX = 33 // one line for line-mode wheels (Firefox)
const PINCH_WHEEL_ZOOM_SPEED = 0.01 // trackpad pinch arrives as ctrl+wheel
// fixed price-axis width so all panes align horizontally (px)
const LEFT = 8
const RIGHT = 64
const TOP = 8
const AXIS_H = 24
const GAP = 8

type Pane = { top: number; height: number }
type PriceRange = { min: number; max: number }
/** Visible x range. Bar i is centered at x=i, so panning moves in 1px steps */
type Win = { s: number; e: number }
type Drag = {
  id: number
  mode: "price" | "pan"
  x: number
  y: number
  fromPrice: boolean
  samples: { t: number; x: number }[]
}
type Gesture = {
  drag: Drag | null
  touches: Map<number, { x: number; y: number }>
  pinch: { d: number; mid: number } | null
}

/** Price pane + sub panes (volume/indicators); each sub ≤ 20% of height */
function layout(height: number, subs: number): Pane[] {
  const sub = subs
    ? Math.min(height * 0.2, ((height - TOP - AXIS_H) * 0.5) / subs)
    : 0
  const price = height - TOP - AXIS_H - sub * subs
  return [
    { top: TOP, height: price },
    ...Array.from({ length: subs }, (_, i) => ({
      top: TOP + price + i * sub + GAP,
      height: sub - GAP,
    })),
  ]
}

// toLocaleString builds a formatter per call and slows tooltip updates
const fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format
const compact = new Intl.NumberFormat("ko-KR", { notation: "compact" }).format
const UP_FADED = echarts.color.modifyAlpha(UP, 0.5)
const DOWN_FADED = echarts.color.modifyAlpha(DOWN, 0.5)

function buildOption(
  data: Candle[],
  indicators: Indicator[],
  panes: Pane[],
  c: ReturnType<typeof themeColors>,
  price: PriceRange | null,
  zoom: { startValue: number; endValue: number } | null,
  xLabel: (v: number) => string
): echarts.EChartsCoreOption {
  const overlays = indicators.filter((i) => i.overlay)
  const below = indicators.filter((i) => !i.overlay)
  const hasVolume = data.some((d) => d.volume != null)
  const first = hasVolume ? 2 : 1 // first indicator pane index
  const last = panes.length - 1
  const labels = [
    overlays.map((i) => i.name).join(" · "),
    ...(hasVolume ? ["Volume"] : []),
    ...below.map((i) => i.name),
  ]
  // bars split into up/down series in large mode: one path per color instead of
  // per-bar elements (funnest drawCandles fills per color)
  const barPair = (
    name: string,
    axis: number,
    values: (number | null)[],
    up: (i: number) => boolean
  ) =>
    [UP_FADED, DOWN_FADED].map((color, k) => ({
      type: "bar",
      name,
      xAxisIndex: axis,
      yAxisIndex: axis,
      large: true,
      largeThreshold: 0,
      barGap: "-100%", // overlay the two series
      data: values.map((v, i) => [i, up(i) === (k === 0) ? v : null]),
      itemStyle: { color },
    }))
  const seriesFor = (l: IndicatorLine, axis: number): object[] =>
    l.kind === "histogram"
      ? barPair(l.name, axis, l.values, (i) => !((l.values[i] ?? 0) < 0))
      : [
          {
            type: "line",
            name: l.name,
            xAxisIndex: axis,
            yAxisIndex: axis,
            data: l.values.map((v, i) => [i, v]),
            // "none" alone still diffs symbols per point; showSymbol:false skips them
            showSymbol: false,
            lineStyle: { width: 1, color: l.color },
            itemStyle: { color: l.color },
          },
        ]
  // bars at multiples of 5. interval:5 ticks from the viewport start (non-integer
  // labels off the bars); customValues sticks to bars, out-of-range is filtered
  const gridValues = Array.from(
    { length: Math.floor((data.length - 1 + RIGHT_OFFSET) / GRID_BARS) + 1 },
    (_, k) => k * GRID_BARS
  )
  const row = (label: string, value: string, color = c.fg) =>
    `<div style="display:flex;justify-content:space-between;gap:16px"><span style="color:${c.muted}">${label}</span><b style="color:${color};font-variant-numeric:tabular-nums">${value}</b></div>`

  return {
    animation: false,
    grid: panes.map((p) => ({ left: LEFT, right: RIGHT, ...p })),
    xAxis: panes.map((_, i) => ({
      // numeric axis: bar i at x=i. category axis rounds the zoom range to whole
      // bars (AxisProxy), so panning jumped bar-width steps
      type: "value",
      gridIndex: i,
      min: -0.5,
      max: data.length - 1 + RIGHT_OFFSET + 0.5, // through the right empty slots
      axisLine: { lineStyle: { color: c.border } },
      // splitLine follows axisTick customValues so the grid sticks to bars
      axisTick: { show: false, customValues: gridValues },
      axisLabel: {
        show: i === last,
        color: c.muted,
        showMinLabel: false,
        showMaxLabel: false,
        customValues: gridValues,
        formatter: xLabel,
      },
      splitLine: { show: true, lineStyle: { color: c.border } },
      axisPointer: {
        snap: true,
        label: {
          show: i === last,
          formatter: ({ value }: { value: number }) =>
            data[Math.round(value)]?.time ?? "",
        },
      },
    })),
    yAxis: panes.map((_, i) => {
      const range = below[i - first]?.range
      return {
        gridIndex: i,
        position: "right",
        scale: i !== 1 || !hasVolume, // fit visible range (volume from 0)
        splitNumber: i ? 2 : 5,
        axisLabel: {
          color: c.muted,
          // edge labels overlap pane borders; manual price-axis drag makes
          // fractional range values
          showMinLabel: false,
          showMaxLabel: false,
          ...(i === 1 && hasVolume && { formatter: compact }),
        },
        splitLine: { lineStyle: { color: c.border } },
        ...(i === 0 && price),
        ...(range && { min: range[0], max: range[1] }),
      }
    }),
    // crosshair on a separate canvas (zlevel 1): mouse-only moves skip the candle
    // canvas. triggerEmphasis off, else hover emphasis repaints candles every move
    axisPointer: { link: [{ xAxisIndex: "all" }], zlevel: 1, triggerEmphasis: false },
    dataZoom: [
      {
        type: "inside",
        xAxisIndex: panes.map((_, i) => i),
        // wheel/drag/pinch are handled directly; echarts only filters by range
        disabled: true,
        ...zoom,
      },
    ],
    graphic: labels.map((text, i) => ({
      type: "text",
      id: `label${i}`, // resize only moves position
      left: LEFT + 4,
      top: panes[i].top + 4,
      silent: true,
      style: { text, fill: c.muted, font: "11px sans-serif" },
    })),
    tooltip: {
      trigger: "axis",
      confine: true,
      axisPointer: {
        type: "cross",
        label: { backgroundColor: c.fg, color: c.bg },
      },
      backgroundColor: c.bg,
      borderColor: c.border,
      textStyle: { color: c.fg, fontSize: 12 },
      formatter: (params: { dataIndex: number }[]) => {
        const i = params[0]?.dataIndex
        if (i == null || !data[i]) return "" // empty string hides the tooltip
        const d = data[i]
        const base = data[i - 1]?.close ?? d.open
        const chg = base ? ((d.close - base) / base) * 100 : 0
        return [
          `<div style="margin-bottom:4px">${echarts.format.encodeHTML(d.time)}</div>`,
          row("Open", fmt(d.open)),
          row("High", fmt(d.high), UP),
          row("Low", fmt(d.low), DOWN),
          row(
            "Close",
            `${fmt(d.close)} (${chg > 0 ? "+" : ""}${chg.toFixed(2)}%)`,
            chg > 0 ? UP : chg < 0 ? DOWN : c.fg
          ),
          d.volume != null ? row("Volume", fmt(d.volume)) : "",
          ...indicators.flatMap((ind) =>
            ind.lines.map((l) => {
              const v = l.values[i]
              return v == null ? "" : row(echarts.format.encodeHTML(l.name), fmt(v), l.color)
            })
          ),
        ].join("")
      },
    },
    series: [
      {
        type: "candlestick",
        // [x, open, close, low, high] (echarts order)
        data: data.map((d, i) => [i, d.open, d.close, d.low, d.high]),
        itemStyle: {
          color: UP,
          color0: DOWN,
          borderColor: UP,
          borderColor0: DOWN,
        },
      },
      ...overlays.flatMap((ind) => ind.lines.flatMap((l) => seriesFor(l, 0))),
      ...(hasVolume
        ? barPair(
            "Volume",
            1,
            data.map((d) => d.volume ?? null),
            (i) => data[i].close >= data[i].open
          )
        : []),
      ...below.flatMap((ind, k) =>
        ind.lines
          .flatMap((l) => seriesFor(l, first + k))
          .map((s, j) =>
            j === 0 && ind.levels
              ? {
                  ...s,
                  markLine: {
                    silent: true,
                    symbol: "none",
                    label: { show: false },
                    lineStyle: { color: c.muted, type: "dashed", width: 1 },
                    data: ind.levels.map((y) => ({ yAxis: y })),
                  },
                }
              : s
          )
      ),
    ],
  }
}

const NO_INDICATORS: Indicator[] = [] // a fresh default array would rerun the effect every render

export function CandlestickChart({
  data,
  indicators = NO_INDICATORS,
  className,
}: {
  data: Candle[]
  /** results of lib/indicators ma·ema·bollinger·rsi·macd, or a custom Indicator */
  indicators?: Indicator[]
  className?: string
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<echarts.EChartsType | null>(null)
  const viewRef = useRef<((factor?: number) => void) | null>(null)
  const viewed = useRef(false)
  // price range set by direct axis drag; null = auto-fit to visible bars
  const priceRef = useRef<PriceRange | null>(null)
  // single source of truth for the visible range; input/buttons/inertia mutate
  // only this, applied to echarts once per frame
  const winRef = useRef<Win | null>(null)
  const firstRef = useRef<string | undefined>(undefined)
  const lenRef = useRef(0)
  // in a ref so data updates re-running the effect don't interrupt drags/pinches
  const gestureRef = useRef<Gesture>({ drag: null, touches: new Map(), pinch: null })

  useEffect(() => {
    const chart = echarts.init(hostRef.current!)
    chartRef.current = chart
    viewed.current = false
    priceRef.current = null
    return () => {
      chart.dispose()
      chartRef.current = null
    }
  }, [])

  useEffect(() => {
    const chart = chartRef.current
    const host = hostRef.current
    if (!chart || !host) return
    // different first candle = different symbol: re-fit zoom/price axis
    // (appends in realtime keep state)
    if (data[0]?.time !== firstRef.current) {
      firstRef.current = data[0]?.time
      viewed.current = false
      priceRef.current = null
    }
    const prevLen = lenRef.current
    lenRef.current = data.length
    const g = gestureRef.current
    const zr = chart.getZr()
    const subs =
      (data.some((d) => d.volume != null) ? 1 : 0) +
      indicators.filter((i) => !i.overlay).length
    // chart.getWidth/Height() is stale before resize(); use the host size
    const panes = () => layout(host.clientHeight, subs)
    const plotWidth = () => host.clientWidth - LEFT - RIGHT
    const lo = -0.5
    const hi = data.length - 1 + RIGHT_OFFSET + 0.5 // end of right empty slots
    const clampSpan = (n: number) => Math.min(hi - lo, Math.max(MIN_BARS, n))
    const clampWin = (s: number, span: number): Win => {
      span = clampSpan(span)
      s = Math.max(lo, Math.min(hi - span, s))
      return { s, e: s + span }
    }
    /** Reset range: BAR_SPACING px per candle, ending at the right edge (FnChart TimeScale.reset) */
    const home = () => {
      const span = clampSpan(plotWidth() / BAR_SPACING)
      return clampWin(hi - span, span)
    }
    /** x labels: double the 5-bar step until labels are ≥ LABEL_MIN_PX apart */
    const xLabel = (v: number) => {
      const w = winRef.current
      if (!w || !Number.isInteger(v) || !data[v]) return ""
      let step = GRID_BARS
      while ((step * plotWidth()) / (w.e - w.s) < LABEL_MIN_PX) step *= 2
      return v % step === 0 ? data[v].time : ""
    }

    let applied = ""
    const paint = () => {
      const w = winRef.current
      applied = w ? `${w.s}:${w.e}` : ""
      chart.setOption(
        buildOption(
          data,
          indicators,
          panes(),
          themeColors(host),
          priceRef.current,
          w && { startValue: w.s, endValue: w.e },
          xLabel
        ),
        // drop leftover grids/axes/series when pane or indicator count changes
        // (dataZoom merges, keeping zoom)
        { replaceMerge: ["grid", "xAxis", "yAxis", "series", "graphic"] }
      )
    }

    // funnest Interaction pattern: input mutates winRef/priceRef only; echarts
    // updates once per frame via rAF
    let raf = 0
    let priceDirty = false
    const flush = () => {
      cancelAnimationFrame(raf)
      raf = 0
      const w = winRef.current
      if (!w || (!priceDirty && `${w.s}:${w.e}` === applied)) return
      applied = `${w.s}:${w.e}`
      // values passed directly skip echarts rounding (AxisProxy rounds only
      // percent-derived values)
      const zoom = { startValue: w.s, endValue: w.e }
      // fold a changed price axis into the same setOption: no double update
      if (priceDirty && priceRef.current)
        chart.setOption({ yAxis: [priceRef.current], dataZoom: [zoom] })
      else chart.dispatchAction({ type: "dataZoom", ...zoom })
      priceDirty = false
    }
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(flush)
    }
    const setWindow = (s: number, span: number) => {
      winRef.current = clampWin(s, span)
      schedule()
    }
    const pan = (dx: number) => {
      const w = winRef.current
      if (w && plotWidth() > 0)
        setWindow(w.s - (dx * (w.e - w.s)) / plotWidth(), w.e - w.s)
    }
    /** Zoom factor× around the bar under x(px) (FnChart TimeScale.zoom) */
    const zoomAt = (x: number, factor: number) => {
      const w = winRef.current
      if (!w || plotWidth() <= 0) return
      const f = Math.min(1, Math.max(0, (x - LEFT) / plotWidth()))
      const span = clampSpan((w.e - w.s) / factor)
      setWindow(w.s + f * (w.e - w.s - span), span)
    }
    const setPrice = (range: PriceRange) => {
      priceRef.current = range
      priceDirty = true
      schedule()
    }

    let frame = 0
    const stopKinetic = () => {
      cancelAnimationFrame(frame)
      frame = 0
    }

    /** factor > 1 zoom in, < 1 out, omit to reset (recent candles + auto price axis) */
    const view = (factor?: number) => {
      stopKinetic() // inertia frames must not override button zoom
      const w = winRef.current
      if (!w) return
      if (!factor) {
        winRef.current = home()
        priceRef.current = null
        return paint()
      }
      const span = clampSpan((w.e - w.s) / factor)
      // pin the right edge when the last candle is visible, else the center (FnChart)
      setWindow(w.e >= data.length - 1 ? w.e - span : (w.s + w.e - span) / 2, span)
      flush()
    }
    viewRef.current = view

    const w0 = winRef.current
    if (!viewed.current) {
      // fit recent candles on first data; at width 0 (hidden tab) retry in the
      // ResizeObserver
      if (data.length && plotWidth() > 0) {
        winRef.current = home()
        viewed.current = true
      }
    } else if (w0 && prevLen !== data.length) {
      // on length change re-fit; keep the right edge if the last bar was visible
      // (FnChart rightOffset)
      const shift = w0.e >= prevLen - 1 ? data.length - prevLen : 0
      winRef.current = clampWin(w0.s + shift, w0.e - w0.s)
    }
    paint()

    // price-axis drag scale + inertia after release (ported from FnChart Interaction)
    const pos = (e: MouseEvent) => {
      const r = host.getBoundingClientRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top }
    }
    const inPricePane = (y: number) => {
      const p = panes()[0]
      return y >= p.top && y <= p.top + p.height
    }
    const onPriceAxis = (x: number, y: number) =>
      x > host.clientWidth - RIGHT && inPricePane(y)
    const inPlot = (x: number, y: number) =>
      x >= LEFT &&
      x <= host.clientWidth - RIGHT &&
      panes().some((p) => y >= p.top && y <= p.top + p.height)
    const visiblePrice = (): PriceRange => {
      const p = panes()[0]
      const at = (y: number) =>
        chart.convertFromPixel({ yAxisIndex: 0 }, y) as unknown as number
      return { min: at(p.top + p.height), max: at(p.top) }
    }
    // touch pinch: distance and midpoint of the two touches (FnChart pinch)
    const pinchState = () => {
      const [a, b] = [...g.touches.values()]
      return { d: Math.hypot(a.x - b.x, a.y - b.y), mid: (a.x + b.x) / 2 }
    }
    const startKinetic = (samples: { t: number; x: number }[], now: number) => {
      const a = samples[0]
      const b = samples[samples.length - 1]
      // released after a pause (50ms): no inertia
      if (!a || !b || b.t <= a.t || now - b.t > 50 || plotWidth() <= 0) return
      let v = (b.x - a.x) / (b.t - a.t)
      if (Math.abs(v) < KINETIC_MIN_VELOCITY) return
      let prev = now
      const step = (t: number) => {
        const dt = Math.max(0, Math.min(32, t - prev))
        prev = t
        const before = winRef.current?.s
        pan(v * dt)
        flush() // already inside rAF; don't wait for the next frame
        v *= KINETIC_FRICTION ** dt
        // stop when an edge blocks further movement
        const moved = dt === 0 || winRef.current?.s !== before
        frame =
          Math.abs(v) > KINETIC_STOP_VELOCITY && moved
            ? requestAnimationFrame(step)
            : 0
      }
      frame = requestAnimationFrame(step)
    }

    const onDown = (e: PointerEvent) => {
      stopKinetic()
      const { x, y } = pos(e)
      if (e.pointerType === "touch") {
        g.touches.set(e.pointerId, { x, y })
        if (g.touches.size > 2) return // ignore third+ fingers
        if (g.touches.size === 2) {
          g.drag = null
          g.pinch = pinchState()
          return
        }
      }
      if (e.button !== 0) return
      const id = e.pointerId
      if (onPriceAxis(x, y)) {
        host.setPointerCapture(id)
        g.drag = { id, mode: "price", x, y, fromPrice: true, samples: [] }
      } else if (inPlot(x, y)) {
        g.drag = {
          id,
          mode: "pan",
          x,
          y,
          fromPrice: inPricePane(y),
          samples: [{ t: e.timeStamp, x }],
        }
      }
    }
    const onMove = (e: PointerEvent) => {
      const { x, y } = pos(e)
      if (g.touches.has(e.pointerId)) g.touches.set(e.pointerId, { x, y })
      if (g.pinch && g.touches.size === 2) {
        const next = pinchState()
        if (g.pinch.d > 0 && next.d > 0) zoomAt(next.mid, next.d / g.pinch.d)
        pan(next.mid - g.pinch.mid)
        g.pinch = next
        return
      }
      const drag = g.drag
      if (drag?.id !== e.pointerId) return
      const dx = x - drag.x
      const dy = y - drag.y
      drag.x = x
      drag.y = y
      const range = priceRef.current
      if (drag.mode === "price") {
        // drag down widens (zoom out), up narrows
        const { min, max } = range ?? visiblePrice()
        if (!(max > min)) return
        const mid = (min + max) / 2
        const half = ((max - min) / 2) * Math.exp(dy * AXIS_DRAG_SPEED)
        setPrice({ min: mid - half, max: mid + half })
        return
      }
      pan(dx)
      // after a direct price-axis resize, vertical drag also shifts price (FnChart panPrice)
      const h = panes()[0].height
      if (range && dy && drag.fromPrice && h > 0) {
        const d = (dy * (range.max - range.min)) / h
        setPrice({ min: range.min + d, max: range.max + d })
      }
      drag.samples.push({ t: e.timeStamp, x })
      while (drag.samples.length > 2 && e.timeStamp - drag.samples[0].t > 100)
        drag.samples.shift()
    }
    const onUp = (e: PointerEvent) => {
      g.touches.delete(e.pointerId)
      if (g.pinch && e.pointerType === "touch") {
        g.pinch = g.touches.size === 2 ? pinchState() : null
        return
      }
      const drag = g.drag
      if (drag?.id !== e.pointerId) return
      if (drag.mode === "pan") startKinetic(drag.samples, e.timeStamp)
      g.drag = null
    }
    const onCancel = (e: PointerEvent) => {
      g.touches.delete(e.pointerId)
      g.pinch = null
      g.drag = null
    }
    const onWheel = (e: WheelEvent) => {
      const { x } = pos(e)
      // let the page scroll above the price axis and with no data
      if (!winRef.current || x < LEFT || x > host.clientWidth - RIGHT) return
      e.preventDefault()
      stopKinetic()
      const unit =
        e.deltaMode === 1 ? WHEEL_LINE_PX : e.deltaMode === 2 ? host.clientHeight : 1
      let dx = e.deltaX * unit
      const dy = e.deltaY * unit
      if (e.ctrlKey) return zoomAt(x, Math.exp(-dy * PINCH_WHEEL_ZOOM_SPEED))
      if (e.shiftKey && dx === 0) dx = dy
      // horizontal wheel/shift+wheel pans; vertical wheel zooms at the cursor (FnChart onWheel)
      if (Math.abs(dx) > Math.abs(dy) || e.shiftKey) pan(-dx)
      else zoomAt(x, Math.exp(-dy * WHEEL_ZOOM_SPEED))
    }
    const onLeave = () => {
      if (g.drag?.mode === "pan") g.drag = null
    }
    const onDblClick = (e: { offsetX: number; offsetY: number }) => {
      if (!onPriceAxis(e.offsetX, e.offsetY)) return view()
      priceRef.current = null
      paint()
    }
    // must override the hover cursor zrender sets
    const onHover = (e: { offsetX: number; offsetY: number }) => {
      if (g.drag?.mode === "pan") zr.setCursorStyle("grabbing")
      else if (onPriceAxis(e.offsetX, e.offsetY)) zr.setCursorStyle("ns-resize")
    }

    // capture: arrive before zrender (some browsers let zrender consume pointer events)
    host.addEventListener("pointerdown", onDown, true)
    host.addEventListener("pointermove", onMove, true)
    host.addEventListener("pointerup", onUp, true)
    host.addEventListener("pointercancel", onCancel, true)
    host.addEventListener("pointerleave", onLeave)
    host.addEventListener("wheel", onWheel, { passive: false })
    zr.on("dblclick", onDblClick)
    zr.on("mousemove", onHover)
    // resize only moves pane placement, no full rebuild (evilcharts). The lazy
    // option folds into the very next resize() update
    const resize = new ResizeObserver(() => {
      if (!viewed.current && data.length && plotWidth() > 0) {
        winRef.current = home()
        viewed.current = true
        paint()
      }
      const ps = panes()
      chart.setOption(
        {
          grid: ps.map((p) => ({ top: p.top, height: p.height })),
          graphic: ps.map((p, i) => ({ id: `label${i}`, top: p.top + 4 })),
        },
        { lazyUpdate: true }
      )
      chart.resize()
    })
    resize.observe(host)
    // next-themes sets .dark after child effects; watch the class directly (evilcharts)
    const theme = new MutationObserver(paint)
    theme.observe(document.documentElement, { attributeFilter: ["class"] })

    return () => {
      stopKinetic()
      cancelAnimationFrame(raf)
      host.removeEventListener("pointerdown", onDown, true)
      host.removeEventListener("pointermove", onMove, true)
      host.removeEventListener("pointerup", onUp, true)
      host.removeEventListener("pointercancel", onCancel, true)
      host.removeEventListener("pointerleave", onLeave)
      host.removeEventListener("wheel", onWheel)
      zr.off("dblclick", onDblClick)
      zr.off("mousemove", onHover)
      resize.disconnect()
      theme.disconnect()
    }
  }, [data, indicators])

  const zoom = (factor?: number) => viewRef.current?.(factor)

  return (
    <div className={cn("group relative h-80 w-full", className)}>
      {/* pan-y: chart takes horizontal drag/pinch, page keeps vertical swipes (FnChart) */}
      <div ref={hostRef} className="size-full touch-pan-y" />
      <div className="absolute bottom-10 left-1/2 flex -translate-x-1/2 gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
        <Button
          variant="outline"
          size="icon-sm"
          className="bg-background"
          aria-label="Zoom out"
          onClick={() => zoom(1 / ZOOM_STEP)}
        >
          <HugeiconsIcon icon={MinusSignIcon} />
        </Button>
        <Button
          variant="outline"
          size="icon-sm"
          className="bg-background"
          aria-label="Zoom in"
          onClick={() => zoom(ZOOM_STEP)}
        >
          <HugeiconsIcon icon={PlusSignIcon} />
        </Button>
        <Button
          variant="outline"
          size="icon-sm"
          className="bg-background"
          aria-label="Reset"
          onClick={() => zoom()}
        >
          <HugeiconsIcon icon={RefreshIcon} />
        </Button>
      </div>
    </div>
  )
}

"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import {
  MinusSignIcon,
  PlusSignIcon,
  RefreshIcon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { LineChart } from "echarts/charts"
import {
  GridComponent,
  TooltipComponent,
  VisualMapComponent,
} from "echarts/components"
import * as echarts from "echarts/core"
import { CanvasRenderer } from "echarts/renderers"
import { SurfaceChart as SurfaceSeries } from "echarts-gl/charts"
import { Grid3DComponent } from "echarts-gl/components"

import { Button } from "@/components/ui/button"
import { themeColors } from "@/lib/chart-theme"
import { cn } from "@/lib/utils"

echarts.use([
  SurfaceSeries,
  Grid3DComponent,
  VisualMapComponent,
  TooltipComponent,
  LineChart,
  GridComponent,
  CanvasRenderer,
])

/** One date slice. values[i] maps to yLabels[i]; null = hole */
export type SurfaceRow = { date: string; values: (number | null)[] }

// Sequential blue ramp; dark mode reverses it for contrast against the background
const RAMP = ["#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac"]
const RAMP_DARK = [...RAMP].reverse()
// grid3D default camera; dblclick and the reset button return here
const HOME_VIEW = { alpha: 20, beta: 40, distance: 200, center: [0, 0, 0] }
const ZOOM_STEP = 1.25 // zoom per button click (same as candlestick)
// perspective fov is vertical, so a canvas narrower than this width/height (e.g. the
// slice layout's half) crops the box sides and their axis labels: back the camera off
const FIT_ASPECT = 1.15
const fitScale = (host: HTMLElement) =>
  Math.max(1, FIT_ASPECT / (host.clientWidth / host.clientHeight || FIT_ASPECT))

// setOption on the camera rebuilds axis/label atlases and loses labels, so move
// the camera via OrbitControl.animateTo like a user gesture (echarts-gl syncs the model)
// shortcut: echarts-gl internal API (getModel/getViewOfComponentModel/_control),
// replace if a camera API is exposed; fallback is setOption
type Internals = {
  getModel(): { getComponent(type: string): unknown } | undefined
  getViewOfComponentModel(
    model: unknown
  ): {
    _control?: {
      animateTo(opts: object): unknown
      getDistance(): number
      setDistance(distance: number): void
      stopAllAnimation(): void
    }
  } | undefined
}
function orbitControl(chart: echarts.EChartsType) {
  const c = chart as unknown as Internals
  const grid = c.getModel()?.getComponent("grid3D")
  return c.getViewOfComponentModel(grid)?._control
}
function resetView(chart: echarts.EChartsType, host: HTMLElement) {
  const view = { ...HOME_VIEW, distance: HOME_VIEW.distance * fitScale(host) }
  const control = orbitControl(chart)
  if (control) control.animateTo({ ...view, duration: 500, easing: "cubicOut" })
  else chart.setOption({ grid3D: { viewControl: view } })
}
// shortcut: Firefox's GPU-accelerated 2D canvas (gfx.canvas.accelerated) sometimes
// uploads echarts-gl's label atlas canvases to WebGL blank, so axis labels vanish on
// repaint. 2D contexts created inside fn (the atlases, made on the first setOption) get
// willReadFrequently, which keeps them in software. Drop once Firefox fixes the upload
function softwareCanvas(fn: () => void) {
  const proto = HTMLCanvasElement.prototype
  const getContext = proto.getContext
  proto.getContext = function (this: HTMLCanvasElement, id: string, opts?: object) {
    return getContext.call(
      this,
      id,
      id === "2d" ? { willReadFrequently: true, ...opts } : opts
    )
  } as typeof getContext
  try {
    fn()
  } finally {
    proto.getContext = getContext
  }
}
/** factor > 1 zooms in. animateTo only touches given props, so angle/center stay */
function zoomView(chart: echarts.EChartsType, factor: number) {
  const control = orbitControl(chart)
  const distance = (control?.getDistance() ?? HOME_VIEW.distance) / factor
  if (control)
    control.animateTo({ distance, duration: 200, easing: "cubicOut" })
  else chart.setOption({ grid3D: { viewControl: { distance } } })
}

const fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 })
  .format

function buildOption(
  yLabels: string[],
  rows: SurfaceRow[],
  unit: string,
  c: ReturnType<typeof themeColors>,
  dark: boolean
): echarts.EChartsCoreOption {
  const n = rows.length
  // "T00:00" parses as local midnight (date-only parses as UTC)
  const xs = rows.map((d) => Date.parse(`${d.date}T00:00`))
  let min = Infinity
  let max = -Infinity
  for (const d of rows)
    for (const v of d.values)
      if (v != null) {
        min = Math.min(min, v)
        max = Math.max(max, v)
      }

  return {
    tooltip: {
      backgroundColor: c.bg,
      borderColor: c.border,
      textStyle: { color: c.fg, fontSize: 12 },
      formatter: ({ dataIndex }: { dataIndex: number }) => {
        const d = rows[dataIndex % n]
        const j = Math.floor(dataIndex / n)
        const v = d?.values[j]
        if (v == null) return ""
        return [
          `<div style="margin-bottom:4px">${echarts.format.encodeHTML(d.date)}</div>`,
          `<div style="display:flex;justify-content:space-between;gap:16px"><span style="color:${c.muted}">${echarts.format.encodeHTML(yLabels[j])}</span><b style="font-variant-numeric:tabular-nums">${fmt(v)}${echarts.format.encodeHTML(unit)}</b></div>`,
        ].join("")
      },
    },
    visualMap: {
      show: false,
      dimension: 2,
      ...(max >= min && { min, max }),
      inRange: { color: dark ? RAMP_DARK : RAMP },
    },
    // axis names (default X/Y/Z) overlap labels; " " not "" — shortcut: echarts-gl
    // 2.1.0 skips geometry.dirty() without a name and breaks labels on repaint,
    // revert to "" once fixed
    xAxis3D: {
      type: "time",
      name: " ",
      axisLabel: {
        // time axis ticks at first/last date overlap neighbors; drop them here
        // (showMin/MaxLabel is 2D-only)
        formatter: (v: number) =>
          v === xs[0] || v === xs[n - 1]
            ? ""
            : echarts.time.format(
                v,
                new Date(v).getDate() === 1 ? "{yyyy}-{MM}" : "{MM}-{dd}",
                false
              ),
      },
    },
    yAxis3D: {
      type: "category",
      name: " ",
      data: yLabels,
      boundaryGap: false,
      axisLabel: { interval: 0 },
    },
    zAxis3D: {
      type: "value",
      name: " ",
      scale: true, // starting at 0 flattens the surface
      axisLabel: { formatter: (v: number) => `${v}${unit}` },
    },
    grid3D: {
      // fits the default camera distance (200)
      boxWidth: 150,
      boxDepth: 80,
      boxHeight: 50,
      // no viewControl: setOption would reset the camera on every update.
      // keep default perspective projection: echarts-gl doesn't persist ortho zoom
      axisLine: { lineStyle: { color: c.muted } }, // labels/ticks follow this color
      splitLine: { lineStyle: { color: c.border } },
      axisPointer: { lineStyle: { color: c.fg }, label: { color: c.fg } },
    },
    series: [
      {
        type: "surface",
        wireframe: { show: false },
        // surface grid varies x fastest: dates (columns) within each row
        dataShape: [yLabels.length, n],
        data: yLabels.flatMap((label, j) =>
          rows.map((d, i) => [xs[i], label, d.values[j] ?? NaN])
        ),
      },
    ],
  }
}

/** 2D cut of the surface along one axis: the other axis' categories on x, values on y */
function buildSliceOption(
  categories: string[],
  values: (number | null)[],
  name: string,
  unit: string,
  c: ReturnType<typeof themeColors>
): echarts.EChartsCoreOption {
  const axis = {
    axisLine: { lineStyle: { color: c.muted } },
    axisLabel: { color: c.muted },
    splitLine: { lineStyle: { color: c.border } },
  }
  return {
    tooltip: {
      trigger: "axis",
      backgroundColor: c.bg,
      borderColor: c.border,
      textStyle: { color: c.fg, fontSize: 12 },
      valueFormatter: (v: number | null) =>
        v == null ? "-" : `${fmt(v)}${unit}`,
    },
    grid: { left: 8, right: 24, top: 16, bottom: 8, containLabel: true },
    xAxis: {
      ...axis,
      type: "category",
      data: categories,
      boundaryGap: false,
      splitLine: { show: false },
    },
    yAxis: {
      ...axis,
      type: "value",
      scale: true, // same reason as zAxis3D
      axisLabel: { color: c.muted, formatter: (v: number) => `${v}${unit}` },
    },
    series: [
      {
        type: "line",
        name,
        data: values,
        color: RAMP[2], // middle of the ramp: same in light and dark
        symbolSize: 6,
      },
    ],
  }
}

/** x: dates (YYYY-MM-DD), y: categories, z: value. Drag rotates, wheel zooms, dblclick/buttons reset */
export function Surface3DChart({
  yLabels,
  data,
  unit = "",
  slice = false,
  className,
  "aria-label": ariaLabel = "3D surface chart",
}: {
  /** y-axis category labels, front to back */
  yLabels: string[]
  data: SurfaceRow[]
  /** unit appended to z labels and tooltip values, e.g. "%" */
  unit?: string
  /**
   * split left/right: clicking the surface shows its cut as a line chart on the right.
   * "x" (= true) cuts at the clicked date, "y" at the clicked category; this is the
   * initial axis, the panel's toggle switches it
   */
  slice?: boolean | "x" | "y"
  className?: string
  "aria-label"?: string
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<echarts.EChartsType | null>(null)
  const sliceHostRef = useRef<HTMLDivElement>(null)
  const sliceChartRef = useRef<echarts.EChartsType | null>(null)
  const split = slice !== false
  const [axis, setAxis] = useState<"x" | "y">(slice === "y" ? "y" : "x")
  const [pick, setPick] = useState<{ date?: string; label?: string }>({})

  // surface folds if dates are unsorted
  const rows = useMemo(
    () => [...data].sort((a, b) => a.date.localeCompare(b.date)),
    [data]
  )
  // before any click (or if the pick left the data): latest date, first category
  const row = rows.find((d) => d.date === pick.date) ?? rows[rows.length - 1]
  const j = Math.max(0, yLabels.findIndex((l) => l === pick.label))
  const cut = axis === "x" ? row?.date : yLabels[j]

  useEffect(() => {
    const host = hostRef.current!
    const chart = echarts.init(host)
    chartRef.current = chart
    const reset = () => resetView(chart, host)
    chart.getZr().on("dblclick", reset)
    let scale = 1 // the camera starts at HOME_VIEW.distance
    const resize = new ResizeObserver(() => {
      chart.resize()
      // refit to the new aspect, keeping the user's zoom relative to it
      const next = fitScale(host)
      const control = orbitControl(chart)
      if (!control || next === scale) return
      // resize re-renders grid3D, which animates the camera back to the model's distance
      // shortcut: echarts-gl clamps at maxDistance 400 (canvas aspect < ~0.57, or the user
      // zoomed fully out), so `scale` drifts from the real ratio; set viewControl.maxDistance
      // if such narrow canvases matter
      control.stopAllAnimation()
      control.setDistance((control.getDistance() * next) / scale)
      scale = next
    })
    resize.observe(host)
    return () => {
      chart.getZr().off("dblclick", reset)
      resize.disconnect()
      chart.dispose()
      chartRef.current = null
    }
  }, [])

  useEffect(() => {
    const chart = chartRef.current
    const host = hostRef.current
    if (!chart || !host) return
    // merge update keeps the user's camera
    const paint = () =>
      softwareCanvas(() =>
        chart.setOption(
          buildOption(
            yLabels,
            rows,
            unit,
            themeColors(host),
            document.documentElement.classList.contains("dark")
          )
        )
      )
    paint()
    // next-themes sets .dark after child effects; watch the class directly
    const theme = new MutationObserver(paint)
    theme.observe(document.documentElement, { attributeFilter: ["class"] })
    // surface dataIndex runs dates fastest (see series.data)
    const onClick = ({ dataIndex }: { dataIndex: number }) =>
      setPick({
        date: rows[dataIndex % rows.length]?.date,
        label: yLabels[Math.floor(dataIndex / rows.length)],
      })
    chart.on("click", onClick)
    return () => {
      theme.disconnect()
      // the init effect's cleanup may have disposed it already (it runs first)
      if (!chart.isDisposed()) chart.off("click", onClick)
    }
  }, [yLabels, rows, unit])

  useEffect(() => {
    if (!split) return
    const host = sliceHostRef.current!
    const chart = echarts.init(host)
    sliceChartRef.current = chart
    const resize = new ResizeObserver(() => chart.resize())
    resize.observe(host)
    return () => {
      resize.disconnect()
      chart.dispose()
      sliceChartRef.current = null
    }
  }, [split])

  useEffect(() => {
    const chart = sliceChartRef.current
    const host = sliceHostRef.current
    if (!chart || !host) return
    const paint = () =>
      chart.setOption(
        axis === "x"
          ? buildSliceOption(yLabels, row?.values ?? [], cut ?? "", unit, themeColors(host))
          : buildSliceOption(
              rows.map((d) => d.date),
              rows.map((d) => d.values[j] ?? null),
              cut ?? "",
              unit,
              themeColors(host)
            )
      )
    paint()
    const theme = new MutationObserver(paint)
    theme.observe(document.documentElement, { attributeFilter: ["class"] })
    return () => theme.disconnect()
  }, [split, axis, yLabels, rows, row, j, cut, unit])

  const zoom = (factor: number) => {
    if (chartRef.current) zoomView(chartRef.current, factor)
  }
  const reset = () => {
    if (chartRef.current && hostRef.current)
      resetView(chartRef.current, hostRef.current)
  }

  return (
    <div className={cn("flex h-96 w-full", className)}>
      <div className="group relative min-w-0 flex-1">
        <div
          ref={hostRef}
          role="img"
          aria-label={ariaLabel}
          className="size-full"
        />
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
            onClick={reset}
          >
            <HugeiconsIcon icon={RefreshIcon} />
          </Button>
        </div>
      </div>
      {split && (
        <div className="flex min-w-0 flex-1 flex-col border-l">
          <div
            role="group"
            aria-label="Slice axis"
            className="flex gap-1 px-4 pt-2"
          >
            {(["x", "y"] as const).map((a) => (
              <Button
                key={a}
                size="sm"
                variant={axis === a ? "secondary" : "ghost"}
                aria-pressed={axis === a}
                className="tabular-nums"
                onClick={() => setAxis(a)}
              >
                {a} = {a === "x" ? row?.date : yLabels[j]}
              </Button>
            ))}
          </div>
          <div
            ref={sliceHostRef}
            role="img"
            aria-label={`${ariaLabel}: slice at ${axis} = ${cut ?? ""}`}
            className="min-h-0 flex-1"
          />
        </div>
      )}
    </div>
  )
}

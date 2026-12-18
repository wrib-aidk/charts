"use client"

import { useEffect, useRef } from "react"
import {
  MinusSignIcon,
  PlusSignIcon,
  RefreshIcon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { TooltipComponent, VisualMapComponent } from "echarts/components"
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

// setOption on the camera rebuilds axis/label atlases and loses labels, so move
// the camera via OrbitControl.animateTo like a user gesture (echarts-gl syncs the model)
// shortcut: echarts-gl internal API (getModel/getViewOfComponentModel/_control),
// replace if a camera API is exposed; fallback is setOption
type Internals = {
  getModel(): { getComponent(type: string): unknown } | undefined
  getViewOfComponentModel(
    model: unknown
  ): {
    _control?: { animateTo(opts: object): unknown; getDistance(): number }
  } | undefined
}
function orbitControl(chart: echarts.EChartsType) {
  const c = chart as unknown as Internals
  const grid = c.getModel()?.getComponent("grid3D")
  return c.getViewOfComponentModel(grid)?._control
}
function resetView(chart: echarts.EChartsType) {
  const control = orbitControl(chart)
  if (control)
    control.animateTo({ ...HOME_VIEW, duration: 500, easing: "cubicOut" })
  else chart.setOption({ grid3D: { viewControl: HOME_VIEW } })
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

/** x: dates (YYYY-MM-DD), y: categories, z: value. Drag rotates, wheel zooms, dblclick/buttons reset */
export function Surface3DChart({
  yLabels,
  data,
  unit = "",
  className,
  "aria-label": ariaLabel = "3D surface chart",
}: {
  /** y-axis category labels, front to back */
  yLabels: string[]
  data: SurfaceRow[]
  /** unit appended to z labels and tooltip values, e.g. "%" */
  unit?: string
  className?: string
  "aria-label"?: string
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<echarts.EChartsType | null>(null)

  useEffect(() => {
    const host = hostRef.current!
    const chart = echarts.init(host)
    chartRef.current = chart
    const reset = () => resetView(chart)
    chart.getZr().on("dblclick", reset)
    const resize = new ResizeObserver(() => chart.resize())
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
    // surface folds if dates are unsorted
    const rows = [...data].sort((a, b) => a.date.localeCompare(b.date))
    // merge update keeps the user's camera
    const paint = () =>
      chart.setOption(
        buildOption(
          yLabels,
          rows,
          unit,
          themeColors(host),
          document.documentElement.classList.contains("dark")
        )
      )
    paint()
    // next-themes sets .dark after child effects; watch the class directly
    const theme = new MutationObserver(paint)
    theme.observe(document.documentElement, { attributeFilter: ["class"] })
    return () => theme.disconnect()
  }, [yLabels, data, unit])

  const zoom = (factor: number) => {
    if (chartRef.current) zoomView(chartRef.current, factor)
  }
  const reset = () => {
    if (chartRef.current) resetView(chartRef.current)
  }

  return (
    <div className={cn("group relative h-96 w-full", className)}>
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
  )
}

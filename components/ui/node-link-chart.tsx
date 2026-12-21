"use client"

import { useEffect, useRef } from "react"
import {
  MinusSignIcon,
  PlusSignIcon,
  RefreshIcon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { GraphChart as GraphSeries } from "echarts/charts"
import { LegendComponent, TooltipComponent } from "echarts/components"
import * as echarts from "echarts/core"
import { CanvasRenderer } from "echarts/renderers"

import { Button } from "@/components/ui/button"
import { themeColors } from "@/lib/chart-theme"
import { cn } from "@/lib/utils"

echarts.use([GraphSeries, LegendComponent, TooltipComponent, CanvasRenderer])

/** Links refer to a node by id, or by name when it has none */
export type NodeDatum = {
  id?: string
  name: string
  value?: number
  /** index into categories */
  category?: number
  symbolSize?: number
  /** x/y on every node = fixed layout; otherwise force layout */
  x?: number
  y?: number
}
/** "forward" = arrow at target (source → target), "both" = arrows at both ends, "none" = plain line */
export type LinkDirection = "none" | "forward" | "both"
/** value sets the line width: the data's smallest value 1px, largest 4px */
export type LinkDatum = {
  source: string
  target: string
  value?: number
  /** overrides the chart's direction for this link */
  direction?: LinkDirection
}

// Categorical hues in fixed order; dark steps are picked for the dark surface, not flipped.
// Nodes sit anywhere, so every pair must stay apart: only the first 3 slots validate
// that way (light orange/aqua need the always-on labels) - fold extra categories into "Other"
const PALETTE = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"]
const PALETTE_DARK = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"]

const NO_CATEGORIES: string[] = [] // stable default: a fresh [] would repaint every render
const fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 })
  .format
const esc = echarts.format.encodeHTML
const isFiniteNumber = (v?: number): v is number => Number.isFinite(v)
// echarts edge symbols [at source, at target], and the matching tooltip connector.
// echarts ends an arrowed link at its node's symbol edge and offers no way to pull
// the line back behind the head. Its "arrow" puts the tip on that end, where the tip
// is narrower than the line, so a thick line's square end pokes out. So: a triangle
// centred on the line end (the line end sits mid-head, where the head is wider than
// the line), and nodes drawn with an invisible RING half a head wide, so the line
// ends RING outside the visible circle and the tip lands exactly on its rim
const ARROWS = {
  none: { symbol: ["none", "none"], sign: "—" },
  forward: { symbol: ["none", "triangle"], sign: "→" },
  both: { symbol: ["triangle", "triangle"], sign: "↔" },
}
const RING = 6
const NODE_SIZE = 10 // default visible diameter
/** echarts reads a link's symbolSize as [at source, at target]; each head is
 * [base, length]: length fixed at 2 × RING, half the base > line width */
const arrowSize = (lineWidth: number) => {
  const head = [2 * lineWidth + 6, 2 * RING]
  return [head, head]
}
/** circle of diameter d inside a RING-wide margin; the lone moveTo corners only
 * stretch the bounding box echarts fits a path symbol to */
function ringedCircle(d: number) {
  const D = d + 2 * RING
  return `path://M0,0M${D},${D}M${RING},${D / 2}a${d / 2},${d / 2} 0 1,0 ${d},0a${d / 2},${d / 2} 0 1,0 ${-d},0Z`
}
const ZOOM_STEP = 1.25 // zoom per button click (same as the other charts)

function zoomBy(chart: echarts.EChartsType, factor: number) {
  chart.dispatchAction({
    type: "graphRoam",
    seriesIndex: 0,
    zoom: factor,
    originX: chart.getWidth() / 2,
    originY: chart.getHeight() / 2,
  })
}
/** center: null = echarts' default view center */
function resetView(chart: echarts.EChartsType) {
  chart.setOption({ series: [{ zoom: 1, center: null }] })
}

function buildOption(
  nodes: NodeDatum[],
  links: LinkDatum[],
  categories: string[],
  direction: LinkDirection,
  c: ReturnType<typeof themeColors>,
  dark: boolean
): echarts.EChartsCoreOption {
  const nameOf = new Map(nodes.map((n) => [n.id ?? n.name, n.name]))
  const categoryOf = new Map(nodes.map((n) => [n.id ?? n.name, n.category]))
  const palette = dark ? PALETTE_DARK : PALETTE
  // finite only: one NaN would make the whole extent NaN
  const values = links.map((l) => l.value).filter(isFiniteNumber)
  const extent = [Math.min(...values), Math.max(...values)]
  // opaque blends toward the surface, not opacity: a translucent arrowhead doubles
  // up where it overlaps its line
  const fade = (color: string, t: number) => echarts.color.lerp(t, [color, c.surface])

  return {
    color: palette,
    tooltip: {
      backgroundColor: c.bg,
      borderColor: c.border,
      textStyle: { color: c.fg, fontSize: 12 },
      formatter: ({
        dataType,
        data: d,
      }: {
        dataType: "node" | "edge"
        data: NodeDatum & LinkDatum
      }) => {
        const lines = [
          esc(
            dataType === "edge"
              ? `${nameOf.get(d.source) ?? d.source} ${ARROWS[d.direction ?? direction].sign} ${nameOf.get(d.target) ?? d.target}`
              : d.name
          ),
        ]
        const category = dataType === "node" ? categories[d.category ?? -1] : undefined
        if (category)
          lines.push(`<span style="color:${c.muted}">${esc(category)}</span>`)
        if (d.value != null)
          lines.push(
            `<b style="font-variant-numeric:tabular-nums">${fmt(d.value)}</b>`
          )
        return lines.join("<br>")
      },
    },
    legend: {
      show: categories.length > 0,
      data: categories,
      icon: "circle",
      textStyle: { color: c.muted },
      inactiveColor: c.border,
    },
    series: [
      {
        type: "graph",
        layout: nodes.some((n) => n.x == null || n.y == null) ? "force" : "none",
        data: nodes.map((n) => {
          const d = n.symbolSize ?? NODE_SIZE
          return { ...n, symbol: ringedCircle(d), symbolSize: d + 2 * RING }
        }),
        links: links.map((l) => {
          // the source node's category color, like echarts' lineStyle.color "source"
          const k = categoryOf.get(l.source)
          const color = k == null ? c.muted : palette[k % palette.length]
          // equal values all map to the middle width; no value = 1px
          const width = isFiniteNumber(l.value)
            ? echarts.number.linearMap(l.value, extent, [1, 4], true)
            : 1
          return {
            ...l,
            symbol: ARROWS[l.direction ?? direction].symbol,
            symbolSize: arrowSize(width),
            lineStyle: { color: fade(color, 0.6), width },
            emphasis: { lineStyle: { color } },
            // opacity 1 overrides echarts' default blur fade (opacity 0.1)
            blur: { lineStyle: { color: fade(color, 0.9), opacity: 1 } },
          }
        }),
        categories: categories.map((name) => ({ name })),
        bottom: categories.length > 0 ? 40 : 8, // clear the legend (echarts 6 puts it at the bottom)
        roam: true,
        // nodes keep their pixel size under zoom like links, heads and labels do
        // (echarts default 0.6 grows them partway), so head tips stay on the rim.
        // Not 0: echarts reads `nodeScaleRatio || 1`
        nodeScaleRatio: 1e-6,
        draggable: true,
        force: {
          repulsion: 140,
          edgeLength: [40, 100],
          gravity: 0.08,
          // small graphs settle before the first paint, so a repaint (theme, reset)
          // restarts from a converged layout instead of visibly re-shuffling.
          // shortcut: big graphs keep the animated layout (a synchronous one blocks
          // every drag move); raise the cap if drag stays smooth for your sizes
          layoutAnimation: nodes.length > 300,
        },
        // surface ring keeps overlapping nodes apart
        itemStyle: { borderColor: c.bg, borderWidth: 1 },
        // labels wear text ink, not the category color; overlapping ones hide
        // distance counts from the symbol box, which includes the invisible RING
        label: { show: true, position: "right", distance: 5 - RING, formatter: "{b}", color: c.fg, fontSize: 11 },
        labelLayout: { hideOverlap: true },
        lineStyle: { curveness: 0.3, opacity: 1 },
        emphasis: { focus: "adjacency" },
      },
    ],
  }
}

/** Node-link network. Wheel/buttons zoom, drag pans or moves a node, dblclick/button resets, hover highlights neighbors, legend toggles categories */
export function NodeLinkChart({
  nodes,
  links,
  categories = NO_CATEGORIES,
  direction = "none",
  className,
  "aria-label": ariaLabel = "Node-link chart",
}: {
  nodes: NodeDatum[]
  links: LinkDatum[]
  /** category names; NodeDatum.category indexes this. Up to 3 stay distinguishable */
  categories?: string[]
  /** arrows for links without their own direction; "forward" for a directed graph */
  direction?: LinkDirection
  className?: string
  "aria-label"?: string
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<echarts.EChartsType | null>(null)

  useEffect(() => {
    const host = hostRef.current!
    const chart = echarts.init(host)
    chartRef.current = chart
    // empty canvas only: a node or legend dblclick is a different gesture
    const reset = (e: { target?: unknown }) => {
      if (!e.target) resetView(chart)
    }
    chart.getZr().on("dblclick", reset)
    // a hidden host (e.g. an inactive tab panel) measures 0x0; resizing the graph to that throws inside echarts
    const resize = new ResizeObserver(() => {
      if (host.clientWidth && host.clientHeight) chart.resize()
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
    // merge update: echarts keeps force-layout positions for the same node ids
    const paint = () =>
      chart.setOption(
        buildOption(
          nodes,
          links,
          categories,
          direction,
          themeColors(host),
          document.documentElement.classList.contains("dark")
        )
      )
    paint()
    // next-themes sets .dark after child effects; watch the class directly
    const theme = new MutationObserver(paint)
    theme.observe(document.documentElement, { attributeFilter: ["class"] })
    return () => theme.disconnect()
  }, [nodes, links, categories, direction])

  const zoom = (factor: number) => {
    if (chartRef.current) zoomBy(chartRef.current, factor)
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

# charts

Repo shipping three quant chart components as a shadcn registry.
This repo is the **home of the source** — edit and publish here.

## Components

- `candlestick-chart` — ECharts candlestick chart (indicator overlays, dark mode)
- `surface-3d-chart` — echarts-gl 3D surface chart
- `node-link-chart` — ECharts node-link network (force or fixed layout, link arrows)

## Install

Add the registry to `components.json`:

```json
"registries": {
  "@wrib": "https://raw.githubusercontent.com/wrib-aidk/charts/main/r/{name}.json"
}
```

```sh
npx shadcn add @wrib/candlestick-chart
npx shadcn add @wrib/surface-3d-chart
npx shadcn add @wrib/node-link-chart
```

## Development (preview)

```sh
bun install
bun run dev        # preview all charts at http://localhost:3000 (press d to toggle dark mode)
bun run typecheck  # type check
bun test           # indicators tests
bun run build:r    # generate publish JSON into r/
```

`app/page.tsx` is the preview page (fixed-seed mock data, no network).
Edit components → `bun run build:r` → commit & push → consumers reinstall.

## Dependencies

`shadcn add` installs all of these with the component:

- All components: `lib/chart-theme.ts`, `lib/utils.ts` (cn), `components/ui/button`
  (from the default shadcn registry), and the npm packages `echarts`,
  `@hugeicons/react`, `@hugeicons/core-free-icons`
- `candlestick-chart` also: `lib/indicators.ts`
- `surface-3d-chart` also: `echarts-gl`, and `types/echarts-gl.d.ts` because
  echarts-gl ships no type definitions (strict TypeScript fails without it)

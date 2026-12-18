# aidkr-charts

quant용 차트 컴포넌트 2개를 shadcn 레지스트리로 배포하는 repo.
이 repo가 **원 코드의 집**입니다 — 수정도 여기서, 배포도 여기서.

## 컴포넌트

- `candlestick-chart` — ECharts 캔들스틱 차트 (지표 오버레이, 다크 모드)
- `surface-3d-chart` — echarts-gl 3D 서피스 차트

## 설치 (소비자 프로젝트)

`components.json`에 레지스트리 추가:

```json
"registries": {
  "@aidkr": "https://raw.githubusercontent.com/wrib-aidkr/charts/main/r/{name}.json"
}
```

```sh
npx shadcn add candlestick-chart@aidkr
npx shadcn add surface-3d-chart@aidkr
```

## 개발 (미리보기)

```sh
bun install
bun run dev        # http://localhost:3000 에서 두 차트 미리보기 (Cmd/Ctrl+D로 다크 모드 토글)
bun run typecheck  # 타입 검사
bun test           # indicators 테스트
bun run build:r    # r/ 에 배포 JSON 생성
```

`app/page.tsx`가 미리보기 페이지 (고정 시드 목데이터 사용, 네트워크 불필요).
컴포넌트 수정 → `bun run build:r` → commit & push → 소비자는 재설치.

## 의존 관계

- 두 컴포넌트 모두 `lib/chart-theme.ts`, `lib/utils.ts`(cn) 사용
- candlestick은 `components/ui/button`(registryDependencies로 소비자 쪽에서 shadcn 기본 registry에서 설치), `lib/indicators.ts` 사용
- echarts-gl은 타입 정의가 없어서 `types/echarts-gl.d.ts`로 선언 (소비자는 자기 프로젝트에 있거나 불필요)

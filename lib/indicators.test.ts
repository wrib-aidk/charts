import assert from "node:assert/strict"
import { test } from "node:test"

import { bollinger, ema, ma, macd, rsi, type Candle } from "./indicators"

const candles = (closes: number[]): Candle[] =>
  closes.map((close, i) => ({
    time: String(i),
    open: close,
    high: close,
    low: close,
    close,
  }))

test("ma: null for the first period-1 bars", () => {
  assert.deepEqual(ma(candles([1, 2, 3, 4, 5]), [3]).lines[0].values, [
    null, null, 2, 3, 4,
  ])
})

test("ema: seeded with SMA", () => {
  assert.deepEqual(ema(candles([1, 2, 3, 4, 5]), [3]).lines[0].values, [
    null, null, 2, 3, 4,
  ])
})

test("bollinger: mean 5, population stdev 2 → 9 / 5 / 1", () => {
  const [upper, mid, lower] = bollinger(candles([2, 4, 4, 4, 5, 5, 7, 9]), 8, 2)
    .lines
  assert.deepEqual([upper.values[7], mid.values[7], lower.values[7]], [9, 5, 1])
})

test("rsi: 100 all-up, 0 all-down, Wilder smoothing otherwise", () => {
  assert.equal(rsi(candles([1, 2, 3, 4, 5, 6]), 3).lines[0].values[5], 100)
  assert.equal(rsi(candles([6, 5, 4, 3, 2, 1]), 3).lines[0].values[5], 0)
  const v = rsi(candles([1, 2, 1, 2, 1, 2, 1, 2, 1]), 4).lines[0].values[8]!
  assert.ok(Math.abs(v - 45.117) < 0.01, `got ${v}`)
})

test("macd: hist = macd - signal, null where data is short", () => {
  const closes = Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i / 3) * 5)
  const [hist, line, signal] = macd(candles(closes)).lines
  assert.equal(line.values[24], null)
  assert.notEqual(line.values[25], null)
  assert.equal(signal.values[32], null)
  assert.ok(Math.abs(hist.values[59]! - (line.values[59]! - signal.values[59]!)) < 1e-10)
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { EDGE_HOLD, PREVIEW_HOLD, actCopyRide, actWindows, actAt, approach, clamp01, copyRide, dwell, lerp, localOf, phoneRideScale, previewEnd, previewProgress, previewTravel, ramp, smoothRamp, smoother, totalSpan, trackRests } from '../../src/components/stage/timeline.ts'

const ACTS = [
  { key: 'arrival', span: 1 }, { key: 'hand', span: 0.9 }, { key: 'day', span: 1.4 }, { key: 'quiet', span: 0.4 },
  { key: 'glass', span: 2.2 }, { key: 'proof', span: 0.9 }, { key: 'coach', span: 0.8 }, { key: 'close', span: 0.8 },
]
const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps

test('act windows are contiguous, ordered, and cover 0 to 1', () => {
  const windows = actWindows(ACTS)
  assert.equal(windows.length, 8)
  assert.equal(windows[0].start, 0)
  assert.equal(windows.at(-1).end, 1)
  for (let i = 1; i < windows.length; i++) assert.ok(Math.abs(windows[i].start - windows[i - 1].end) < 1e-12)
  assert.ok(Math.abs(totalSpan(ACTS) - 8.4) < 1e-9)
})

test('the peak act has the largest window by a visible margin', () => {
  const windows = actWindows(ACTS)
  const widths = windows.map((w) => w.end - w.start)
  const glass = widths[4]
  const others = widths.filter((_, i) => i !== 4)
  assert.ok(others.every((w) => glass > w * 1.4))
})

test('actAt maps boundaries to the act that starts there and progress 1 to the last act', () => {
  const windows = actWindows(ACTS)
  assert.deepEqual(actAt(windows, 0), { index: 0, key: 'arrival', local: 0 })
  assert.equal(actAt(windows, windows[2].start).key, 'day')
  assert.equal(actAt(windows, windows[2].start).local, 0)
  const last = actAt(windows, 1)
  assert.equal(last.key, 'close')
  assert.equal(last.local, 1)
  assert.equal(actAt(windows, -3).key, 'arrival')
  assert.equal(actAt(windows, 7).key, 'close')
})

test('localOf clamps to 0 before an act and 1 after it', () => {
  const windows = actWindows(ACTS)
  assert.equal(localOf(windows, 'glass', 0), 0)
  assert.equal(localOf(windows, 'glass', 1), 1)
  const mid = (windows[4].start + windows[4].end) / 2
  assert.ok(Math.abs(localOf(windows, 'glass', mid) - 0.5) < 1e-9)
})

test('clamp01 and lerp', () => {
  assert.equal(clamp01(1.5), 1)
  assert.equal(clamp01(-0.5), 0)
  assert.equal(lerp(2, 4, 0.25), 2.5)
})

test('ramp is linear between its ends and clamped outside them', () => {
  assert.equal(ramp(0.375, 0.25, 0.75), 0.25)
  assert.equal(ramp(0.1, 0.25, 0.75), 0)
  assert.equal(ramp(0.9, 0.25, 0.75), 1)
})

test('smoothRamp is a clamped smoothstep', () => {
  assert.equal(smoothRamp(0, 0.2, 0.6), 0)
  assert.equal(smoothRamp(1, 0.2, 0.6), 1)
  assert.ok(Math.abs(smoothRamp(0.4, 0.2, 0.6) - 0.5) < 1e-12)
})

test('smoother is a clamped quintic that starts and ends at rest', () => {
  assert.equal(smoother(-1), 0)
  assert.equal(smoother(0), 0)
  assert.equal(smoother(1), 1)
  assert.equal(smoother(2), 1)
  assert.equal(smoother(0.5), 0.5)
  assert.ok(near(smoother(0.5), 0.5))
  // Zero slope at both ends: a small step away from an end moves the value by far less than the step.
  assert.ok(smoother(0.01) < 1e-5 && 1 - smoother(0.99) < 1e-5)
})

test('approach lands exactly on its goal once within 1e-4', () => {
  let value = 0
  for (let i = 0; i < 600 && value !== 1; i++) value = approach(value, 1, 1 / 60, 0.2)
  assert.equal(value, 1)
})

test('dwell is monotonic from 0 to 1, passes through the middle, and lingers there', () => {
  assert.equal(dwell(0), 0)
  assert.ok(near(dwell(0.5), 0.5))
  assert.ok(near(dwell(1), 1))
  assert.equal(dwell(-1), 0)
  assert.ok(near(dwell(2), 1))
  let last = 0
  for (let i = 1; i <= 100; i++) {
    const v = dwell(i / 100)
    assert.ok(v > last, `dwell rises at ${i / 100}`)
    last = v
  }
  // The middle 60% of the input covers well under 60% of the output, and the outer 40% covers the rest.
  const middle = dwell(0.8) - dwell(0.2)
  assert.ok(middle > 0.25 && middle < 0.45, `middle share ${middle}`)
})

test('copyRide carries the copy from below centre to above it, readable through the middle', () => {
  assert.ok(near(copyRide(0).y, 0.45))
  assert.ok(near(copyRide(0.5).y, 0))
  assert.ok(near(copyRide(1).y, -0.45))
  assert.equal(copyRide(0).opacity, 0)
  assert.equal(copyRide(1).opacity, 0)
  assert.equal(copyRide(0.5).opacity, 1)
  let lastY = Infinity
  for (let i = 0; i <= 50; i++) {
    const { y, opacity } = copyRide(i / 50)
    assert.ok(y < lastY, `y falls at ${i / 50}`)
    lastY = y
    assert.ok(opacity >= 0 && opacity <= 1)
    if (Math.abs(y) <= 0.32) assert.equal(opacity, 1, `fully shown at ${i / 50} where y is ${y}`)
    if (Math.abs(y) >= 0.45 - 1e-9) assert.equal(opacity, 0, `gone at ${i / 50} where y is ${y}`)
  }
  // Slow through the middle and a late fade: the copy is fully shown from about 0.085 to 0.915 of the act.
  assert.equal(copyRide(0.1).opacity, 1)
  assert.equal(copyRide(0.9).opacity, 1)
  assert.ok(copyRide(0.05).opacity < 1 && copyRide(0.95).opacity < 1)
})

test('the glass copy rides in late, fully opaque from about 0.195 of the act, as the first leader draws', () => {
  // The glass leaders wait for the stack's explode to pass 0.5, at 0.2 of the act. The callouts ride in after the
  // act's first 12%, so they never stand opaque beside an unparted phone, and still leave by the act's end.
  const windows = actWindows(ACTS)
  const index = windows.findIndex((w) => w.key === 'glass')
  const at = (local) => actCopyRide(windows, index, windows[index].start + (windows[index].end - windows[index].start) * local)
  assert.equal(at(0).opacity, 0)
  assert.equal(at(0.12).opacity, 0)
  assert.ok(at(0.18).opacity < 1, `the glass copy is still fading in at 0.18: ${at(0.18).opacity}`)
  for (const local of [0.2, 0.5, 0.9]) assert.equal(at(local).opacity, 1, `the glass copy is fully shown at ${local}`)
  assert.ok(at(0.95).opacity < 1)
  assert.ok(at(1).opacity < 1e-9)
  // The other middle acts keep the plain ride, fully shown from about 0.085.
  const hand = windows.findIndex((w) => w.key === 'hand')
  assert.equal(actCopyRide(windows, hand, windows[hand].start + (windows[hand].end - windows[hand].start) * 0.1).opacity, 1)
})

test('the preview runs the arrival to its reveal and then holds', () => {
  const end = previewEnd(ACTS)
  assert.ok(near(end, (EDGE_HOLD * ACTS[0].span) / totalSpan(ACTS), 1e-12))
  assert.ok(near(previewTravel(ACTS), end * totalSpan(ACTS) + PREVIEW_HOLD, 1e-12))
  assert.equal(previewProgress(0, ACTS), 0)
  assert.equal(previewProgress(1, ACTS), end)
  // The formation keeps the journey's scroll rate: a fraction f of the track is f * travel viewport-heights.
  const f = 0.3
  assert.ok(near(previewProgress(f, ACTS), (f * previewTravel(ACTS)) / totalSpan(ACTS), 1e-12))
})

test('the arrival copy holds the centre until the preview ends', () => {
  const windows = actWindows(ACTS)
  const at = (local) => actCopyRide(windows, 0, windows[0].start + local * (windows[0].end - windows[0].start))
  assert.deepEqual(at(0.64), at(0))
  assert.ok(at(0.8).y < 0, 'the copy rides out after the hold')
})

test('a phone ride is scaled to its headroom, kept moving without any, and fits its region', () => {
  const stageH = 800
  // A block whose top rests 80 px below a floor at 400: its top meets the floor where the fade starts.
  assert.ok(near(phoneRideScale(stageH, 400, 480) * 0.32, 80))
  // No headroom still moves the block by the smallest scale.
  assert.ok(near(phoneRideScale(stageH, 400, 400), 0.08 * stageH))
  // The full travel never exceeds the region below the floor.
  assert.ok(phoneRideScale(stageH, 700, 0) * 0.9 <= stageH - 700 + 1e-9)
})

test('the preview track keeps only the rests up to its end, scaled to its own travel', () => {
  const end = previewEnd(ACTS)
  const rests = [end / 2, end, end + 0.1, 0.9]
  assert.deepEqual(trackRests(rests, ACTS, false), rests)
  const scaled = trackRests(rests, ACTS, true)
  assert.equal(scaled.length, 2)
  assert.ok(near(scaled[1], (end * totalSpan(ACTS)) / previewTravel(ACTS)))
})

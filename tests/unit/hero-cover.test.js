import assert from 'node:assert/strict'
import test from 'node:test'
import { coveredBySketchbook, isHeroCovering, onHeroCover, onSketchbookCover, setCovering, setHeroCovering, setSketchbookCovering } from '../../src/components/hero/heroCover.ts'

test('the hero cover signal starts uncovered and notifies only on change', () => {
  assert.equal(isHeroCovering(), false)
  const seen = []
  const stop = onHeroCover((covering) => seen.push(covering))
  setHeroCovering(true)
  setHeroCovering(true)
  setHeroCovering(false)
  assert.deepEqual(seen, [true, false])
  assert.equal(isHeroCovering(), false)
  stop()
  setHeroCovering(true)
  assert.deepEqual(seen, [true, false], 'unsubscribed listeners stay quiet')
  assert.equal(isHeroCovering(), true)
  setHeroCovering(false)
})

test('the cover signal stays covered while any producer covers', () => {
  const seen = []
  const stop = onHeroCover((covering) => seen.push(covering))
  setCovering('hero', true)
  setCovering('teardown', true)
  setCovering('hero', false)
  assert.equal(isHeroCovering(), true)
  setCovering('teardown', false)
  assert.equal(isHeroCovering(), false)
  assert.deepEqual(seen, [true, false])
  stop()
})

test('the sketchbook pauses a pinned scene without waking the background when it closes', () => {
  const scene = []
  const background = []
  const stop = onHeroCover(value => background.push(value))
  const stopScene = onSketchbookCover(value => scene.push(value))
  setHeroCovering(true)
  setSketchbookCovering(true)
  setSketchbookCovering(true)
  assert.equal(coveredBySketchbook(), true)
  setSketchbookCovering(false)
  assert.equal(coveredBySketchbook(), false)
  assert.deepEqual(background, [true])
  assert.deepEqual(scene, [true, false])
  setHeroCovering(false)
  stopScene()
  stop()
})

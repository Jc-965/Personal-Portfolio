import { MAX_PITCH } from '../ridgeProfile'

// Print the selected photograph on a second canvas. The original stays available for Save and Copy.
export function postcard(photo: HTMLImageElement, place: string, ridge: number[] | null) {
  const print = document.createElement('canvas')
  const w = photo.naturalWidth, h = photo.naturalHeight
  const margin = Math.round(w * .035)
  print.width = w + margin * 2
  print.height = h + margin + Math.round(w * .15)
  const ctx = print.getContext('2d')
  if (!ctx || !w || !h) throw new Error('Photo unavailable')
  ctx.fillStyle = '#fffaec'
  ctx.fillRect(0, 0, print.width, print.height)
  ctx.drawImage(photo, margin, margin)
  ctx.fillStyle = '#e7ad51bb'
  ctx.save()
  ctx.translate(print.width * .5, margin)
  ctx.rotate(-.053)
  ctx.fillRect(-w * .095, -margin * .6, w * .19, margin * 1.2)
  ctx.restore()
  ctx.translate(margin, margin + h)
  ctx.scale(w / 1000, w / 1000)
  ctx.fillStyle = '#254839'
  ctx.font = '700 60px Caveat, cursive'
  ctx.fillText(place, 4, 72, 518)
  ctx.font = '500 27px Alegreya, serif'
  ctx.fillText('Jesse’s sketchbook', 6, 111)
  if (ridge) {
    ctx.strokeStyle = '#ae5b29'
    ctx.lineWidth = 3
    ctx.beginPath()
    ridge.forEach((pitch, i) => ctx.lineTo(603 + i * 378 / (ridge.length - 1), 106 - pitch * 70 / MAX_PITCH))
    ctx.stroke()
    ridge.forEach((pitch, i) => {
      ctx.beginPath()
      ctx.arc(603 + i * 378 / (ridge.length - 1), 106 - pitch * 5, 6, 0, Math.PI * 2)
      ctx.fill()
    })
  } else {
    ctx.textAlign = 'right'
    ctx.font = '500 26px Alegreya, serif'
    ctx.fillText(new Date().toLocaleDateString('en-US', { dateStyle: 'long' }), 986, 96)
  }
  return print.toDataURL('image/png')
}

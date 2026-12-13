// Convert every JPG under public/ to WebP and delete the JPG. The site
// references .webp files, so a JPG is only a drop-in format for a new
// screenshot:
//   1. Put the .jpg or .jpeg export in public/<project>/.
//   2. Run npm run images:webp.
//   3. Reference the .webp path in the code.
// Social preview images stay JPEG because LinkedIn does not render WebP
// previews: public/og-image.jpg, and the og.jpg files that
// generate-project-pages.mjs writes under public/projects/.
import { readdirSync, statSync, unlinkSync } from 'node:fs'
import { join, extname } from 'node:path'
import sharp from 'sharp'

const ROOT = 'public'
const SKIPPED = new Set([join(ROOT, 'og-image.jpg'), join(ROOT, 'projects')])

function walk(dir) {
  const out = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (SKIPPED.has(full)) continue
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else if (/\.jpe?g$/i.test(extname(full))) out.push(full)
  }
  return out
}

const jpgs = walk(ROOT)
if (jpgs.length === 0) {
  console.log('No JPGs under public/ — nothing to convert.')
  process.exit(0)
}

let originalTotal = 0
let webpTotal = 0

await Promise.all(
  jpgs.map(async (src) => {
    const dest = src.replace(/\.jpe?g$/i, '.webp')
    await sharp(src).webp({ quality: 80, effort: 6 }).toFile(dest)
    const before = statSync(src).size
    const after = statSync(dest).size
    originalTotal += before
    webpTotal += after
    unlinkSync(src)
    console.log(`${src} → ${dest}  (${(before / 1024) | 0}KB → ${(after / 1024) | 0}KB, jpg removed)`)
  }),
)

const pct = originalTotal ? Math.round((1 - webpTotal / originalTotal) * 100) : 0
console.log(`\nConverted ${jpgs.length} images. ${(originalTotal / 1024) | 0}KB → ${(webpTotal / 1024) | 0}KB (−${pct}%)`)

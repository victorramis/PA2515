/**
 * Spelar in introduktionsfilmen som mp4 (1920×1080, 30 bilder/s) bildruta för bildruta med en styrd klocka,
 * så att animationerna blir jämna oavsett hur snabb datorn är. Kräver Playwright med Chromium och ffmpeg.
 *
 *   npm run dev:web -- --port 5199        (i ett annat fönster)
 *   node scripts/record-intro.js media/saldo-intro.mp4 light
 *   node scripts/record-intro.js media/saldo-intro-morkt.mp4 dark
 *
 * Tredje argumentet är längden i sekunder (standard hela filmen plus en sekund i slutet).
 */
const { chromium } = require('playwright')
const { spawn } = require('child_process')
const [, , out = 'media/saldo-intro.mp4', theme = 'light', limitS] = process.argv
const URL = process.env.SALDO_URL ?? 'http://localhost:5199/'
const FPS = 30
;(async () => {
  const b = await chromium.launch()
  const p = await b.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1.5, colorScheme: theme })
  const errs = []; p.on('pageerror', (e) => errs.push(e.message))
  const T0 = new Date('2026-12-01T10:00:00')
  await p.clock.install({ time: T0 })
  await p.clock.pauseAt(new Date(T0.getTime() + 1000))
  await p.goto(URL)
  await p.clock.runFor(1500); await p.waitForTimeout(800)
  await p.getByRole('button', { name: 'Se introduktionen' }).click()
  await p.clock.runFor(50); await p.waitForTimeout(200)
  await p.addStyleTag({ content: `[role=dialog] > div:nth-child(2) > div { transform: translate(-50%,-50%) scale(1) !important; border-radius:0 !important; border:0 !important }` })
  await p.waitForTimeout(100)
  const stage = p.locator('[role=dialog] > div:nth-child(2) > div').first()
  const box = await stage.boundingBox()
  const clip = { x: Math.round(box.x), y: Math.round(box.y), width: 1280, height: 720 }
  const total = limitS ? Number(limitS) * 1000 : 73500
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-', '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] })
  const n = Math.round((total / 1000) * FPS)
  for (let f = 0; f < n; f++) {
    const png = await p.screenshot({ clip, type: 'png' })
    if (!ff.stdin.write(png)) await new Promise((r) => ff.stdin.once('drain', r))
    await p.clock.runFor(1000 / FPS)
    await p.waitForTimeout(5)
    if (f % 300 === 0) console.log('bild', f, 'av', n, await p.locator('[role=dialog] [aria-live=polite]').innerText())
  }
  ff.stdin.end()
  await new Promise((r) => ff.on('close', r))
  console.log(errs.join('\n') || 'inga fel'); await b.close()
})().catch((e) => { console.error(e); process.exit(1) })

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'

const SITE = 'https://spriviagames.com'

/**
 * Party invites link to /party/?code=K7QM2: a real page (party/index.html), so it loads with a 200
 * and message apps show a preview. It's the app's index.html with its own preview tags, an
 * "invited" title, description and image in place of the site's.
 */
function invitePage(): Plugin {
  let outDir = 'dist'
  return {
    name: 'invite-page',
    apply: 'build',
    configResolved(c) {
      outDir = c.build.outDir
    },
    closeBundle() {
      const html = readFileSync(join(outDir, 'index.html'), 'utf8')
      const title = 'You’re invited to a Sprivia party'
      const description = 'Play Rank Roulette, Deep Cut or Blind Bid Five with friends, each on your own phone. Tap to join.'
      const tags = `<!-- og -->
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Sprivia" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:url" content="${SITE}/party/" />
    <meta property="og:image" content="${SITE}/og-party.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="You’re invited to a Sprivia party." />
    <meta name="twitter:card" content="summary_large_image" />
    <!-- /og -->`
      const page = html
        .replace(/<!-- og -->[\s\S]*?<!-- \/og -->/, tags)
        .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
        .replace(/<meta name="description" content="[^"]*"/, `<meta name="description" content="${description}"`)
      if (page === html) throw new Error('invite page: preview tags not found in index.html')
      mkdirSync(join(outDir, 'party'), { recursive: true })
      writeFileSync(join(outDir, 'party', 'index.html'), page)
    },
  }
}

// BASE_PATH lets the same build serve from a sub-path, e.g. GitHub Pages at /<repo>/.
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [react(), tailwindcss(), invitePage()],
})

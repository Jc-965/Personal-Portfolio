import { defineConfig, type Connect } from 'vite'
import react from '@vitejs/plugin-react'

// The dev and preview servers do not resolve directory indexes in public/, so
// their SPA fallback serves the portfolio for the static case-study URLs
// (/projects/<name>/). Rewrite extensionless /projects paths to their
// index.html. Vercel resolves these paths itself in production.
const projectsIndexRewrite: Connect.NextHandleFunction = (req, _res, next) => {
  const url = (req.url ?? '').split('?')[0]
  if ((url === '/projects' || url.startsWith('/projects/')) && !/\.[a-z0-9]+$/i.test(url)) {
    req.url = url.replace(/\/?$/, '/') + 'index.html'
  }
  next()
}

export default defineConfig({
  plugins: [
    react(),
    {
      // The hero's GLSL is a template literal, so its comments and
      // indentation would ship in the entry chunk. Remove indentation and
      // whole-line comments from that module. Neither carries meaning in
      // TypeScript or GLSL, and the emptied lines keep every other line at
      // its original number.
      name: 'compact-hero-shaders',
      apply: 'build',
      enforce: 'pre',
      transform(code, id) {
        if (!id.endsWith('/src/components/hero/shaders.ts')) return null
        return { code: code.replace(/^[ \t]+/gm, '').replace(/^\/\/.*$/gm, ''), map: null }
      },
    },
    {
      name: 'public-directory-indexes',
      configureServer(server) {
        server.middlewares.use(projectsIndexRewrite)
      },
      configurePreviewServer(server) {
        server.middlewares.use(projectsIndexRewrite)
      },
    },
  ],
  build: {
    target: 'es2020',
    minify: 'esbuild',
    cssMinify: true,
    rolldownOptions: {
      output: {
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
        manualChunks(id) {
          // The roles stage, the project stages, and the hidden sketchbook
          // import the full three.js package entry. One named chunk holds it,
          // so they share a single copy and the entry chunk, whose hero uses
          // raw WebGL2, never includes it.
          if (id.includes('/node_modules/three/build/three.module.js')) {
            return 'three'
          }
        },
      },
    },
    // Gzip-aware budgets are enforced by scripts/check-bundle-budget.mjs.
    chunkSizeWarningLimit: 1100,
  },
})

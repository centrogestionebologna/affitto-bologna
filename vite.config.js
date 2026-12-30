import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rolldownOptions: {
      output: {
        // I pezzi comuni restano in file a parte, scaricati una volta sola
        // e riusati quando si cambia pagina.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          if (id.includes('firebase')) return 'firebase'
          if (id.includes('leaflet')) return 'leaflet'
          return 'vendor'
        },
      },
    },
  },
})

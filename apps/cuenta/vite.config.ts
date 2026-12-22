import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

// Web estática (Cloudflare Pages): public/_redirects manda cualquier ruta a index.html.
// VITE_CUENTA_SERVER = Supabase (o el servidor falso de PhootFlow: tests/fake_cuenta_web.py).
export default defineConfig({
  server: { port: 5175, strictPort: true },
  preview: { port: 5175, strictPort: true },
  plugins: [preact()],
});

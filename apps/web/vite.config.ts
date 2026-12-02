import path from "path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
  server: { proxy: { "/api": "http://localhost:4000" } },
  preview: { allowedHosts: [".ngrok-free.app", ".ngrok.app", "marine-punch-game.ngrok-free.dev"] },
  optimizeDeps: {
    // Bundle these when the dev server starts, not when a page first needs them. Otherwise
    // Vite finds them while the app is open, bundles React again and reloads, and the open
    // tab can show "Cannot read properties of null (reading 'useContext')" (two Reacts).
    // Lazy pages (charts, PDF) and the shadcn parts built on Base UI subpaths are listed.
    include: [
      "recharts",
      "jspdf",
      "jspdf-autotable",
      "react-day-picker",
      "@base-ui/react",
      "@base-ui/react/avatar",
      "@base-ui/react/button",
      "@base-ui/react/dialog",
      "@base-ui/react/input",
      "@base-ui/react/menu",
      "@base-ui/react/merge-props",
      "@base-ui/react/popover",
      "@base-ui/react/select",
      "@base-ui/react/separator",
      "@base-ui/react/switch",
      "@base-ui/react/tabs",
      "@base-ui/react/toggle",
      "@base-ui/react/toggle-group",
      "@base-ui/react/tooltip",
      "@base-ui/react/use-render",
    ],
  },
});

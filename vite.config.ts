import react from "@vitejs/plugin-react";
import { eveVite } from "eve/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), eveVite()],
  build: {
    outDir: "dist/ui",
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "react-vendor", test: /node_modules[\\/](react|react-dom|scheduler)/ },
            { name: "motion-vendor", test: /node_modules[\\/]framer-motion/ },
            { name: "eve-client", test: /node_modules[\\/]eve/ },
            { name: "icons-vendor", test: /node_modules[\\/]lucide-react/ },
          ],
        },
      },
    },
  },
});

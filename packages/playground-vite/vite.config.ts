import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import rsfc from "@g-casau/rsfc-vite-plugin";

export default defineConfig({
  plugins: [
    rsfc({ reactRefresh: true }),
    react({ include: /\.(?:[jt]sx?|rsfc)$/ }),
  ],
});

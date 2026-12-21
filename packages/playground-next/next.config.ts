import type { NextConfig } from "next";
import { RsfcWebpackCssPlugin } from "@g-casau/rsfc-webpack-loader/webpack-css";

const loader = "@g-casau/rsfc-webpack-loader";
const rsfcStyle = /[?&]rsfc-style=[^&]+/;

const nextConfig: NextConfig = {
  agentRules: false,
  experimental: { agentUpgrade: false },
  // Tell Webpack’s Next.js integration to apply the App Router React aliases.
  pageExtensions: ["tsx", "ts", "jsx", "js", "rsfc"],
  turbopack: {
    rules: {
      "*.rsfc": [
        {
          condition: { query: rsfcStyle },
          as: "*.css",
          loaders: [{ loader, options: { styles: "turbopack" } }],
        },
        {
          condition: { not: { query: rsfcStyle } },
          as: "*.tsx",
          loaders: [{
            loader,
            options: { styles: "turbopack", reactRefresh: process.env.NODE_ENV === "development" },
          }],
        },
      ],
    },
  },
  webpack(config, { dev, defaultLoaders }) {
    config.plugins.push(new RsfcWebpackCssPlugin());
    // Next adds its Fast Refresh loader when this rule uses defaultLoaders.babel.
    config.module.rules.push({
      test: /\.rsfc\.__rsfc-\d+\.css$/,
      enforce: "pre",
      use: [{ loader, options: { styles: "webpack" } }],
    }, {
      test: /\.rsfc$/,
      use: [
        defaultLoaders.babel,
        {
          loader: "babel-loader",
          options: {
            babelrc: false,
            configFile: false,
            presets: [
              ["@babel/preset-typescript", { allExtensions: true, isTSX: true }],
            ],
          },
        },
        { loader, options: { styles: "webpack", reactRefresh: dev } },
      ],
    });
    return config;
  },
};

export default nextConfig;

import type { NextConfig } from "next";

const config: NextConfig = {
  output: "export", // plain static files: no server needed on Netlify
  trailingSlash: true, // /tool/ -> /tool/index.html
  images: { unoptimized: true },
};

export default config;

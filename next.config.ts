import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // pdfkit reads its font metrics from disk; keep it out of the bundle
  serverExternalPackages: ["pdfkit", "exceljs"],
  // make sure the Thai TTF fonts are deployed with the PDF route
  outputFileTracingIncludes: {
    "/api/export/**": ["./assets/fonts/**"],
  },
  poweredByHeader: false,
};

export default nextConfig;

import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Toaster } from "sonner";
import "./globals.css";

const sarabun = localFont({
  src: [
    { path: "../fonts/Sarabun-Regular.ttf", weight: "400", style: "normal" },
    { path: "../fonts/Sarabun-Bold.ttf", weight: "700", style: "normal" },
  ],
  variable: "--font-sarabun",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "ระบบจัดตารางสอนอัตโนมัติ", template: "%s | ระบบจัดตารางสอน" },
  description: "ระบบจัดตารางสอนอัตโนมัติด้วย Constraint Satisfaction และ Optimization",
};
export const viewport: Viewport = { themeColor: "#f97316", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th" className={sarabun.variable}>
      <body className="font-sans">
        {children}
        <Toaster position="top-right" richColors closeButton />
      </body>
    </html>
  );
}

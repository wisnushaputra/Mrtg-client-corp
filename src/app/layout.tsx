import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Passnet Corporate MRTG Portal",
  description:
    "Portal pemantauan traffic MRTG, laporan SLA bulanan, dan tiket kendala PT PASS INTERNET INDONESIA.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="id">
      <body className="min-h-screen bg-[#F4F7FB] text-[#12264A] antialiased">
        <header className="print-only mb-4 border-b-2 border-[#12264A] pb-3">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="font-heading text-[18px] font-bold text-[#12264A]">
                PT PASS INTERNET INDONESIA
              </p>
              <p className="text-[12px] text-[#4E5D73]">
                Passnet Corporate MRTG Portal &amp; Laporan SLA Resmi
              </p>
            </div>
            <div className="text-right text-[12px] text-[#4E5D73]">
              <p>
                Jl Kalijati Indah Barat No 48, Antapani Kulon, Bandung, Jawa
                Barat 40291
              </p>
              <p>CS: +62 813-2442-2005 | WA: +62 89 9224 4777</p>
            </div>
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}

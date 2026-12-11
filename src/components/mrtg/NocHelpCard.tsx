import Link from "next/link";
import { Headphones, MessageCircle, Phone, Ticket } from "lucide-react";
import { type CustomerCircuitDto, resolveCircuitDisplayName } from "./types";

export interface NocHelpCardProps {
  circuit: CustomerCircuitDto | null;
}

export function NocHelpCard({ circuit }: NocHelpCardProps) {
  const circuitName = circuit ? resolveCircuitDisplayName(circuit) : null;
  const ticketHref = circuit
    ? `/tickets?circuitId=${encodeURIComponent(circuit.id)}`
    : "/tickets";
  const ctaLabel = circuitName
    ? `Buat Tiket untuk ${circuitName}`
    : "Buat Tiket Kendala";

  return (
    <aside
      aria-label="Bantuan NOC Passnet"
      className="flex h-full flex-col justify-between gap-4 rounded-[8px] border border-[#D7E0EC] bg-white p-5"
    >
      <div className="space-y-3">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] bg-[#EBF2FC] text-[#2155A4]">
            <Headphones className="h-4 w-4" aria-hidden="true" />
          </span>
          <h3 className="font-heading text-[18px] font-bold text-[#12264A]">
            Bantuan NOC Passnet
          </h3>
        </div>

        <p className="text-[14px] leading-relaxed text-[#4E5D73]">
          Jika traffic terlihat terhenti, terjadi packet loss, atau link
          mengalami gangguan, hubungi tim NOC PT PASS INTERNET INDONESIA atau
          kirim tiket laporan.
        </p>

        <div className="space-y-1.5 rounded-[6px] bg-[#EDF2F8] p-3">
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-wide text-[#4E5D73]">
              NOC &amp; Customer Service
            </p>
            <a
              href="tel:+6281324422005"
              className="inline-flex min-h-11 items-center gap-2 font-mono text-[14px] font-semibold text-[#2155A4] hover:text-[#12264A] md:min-h-0"
            >
              <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>+62 813-2442-2005</span>
            </a>
          </div>
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-wide text-[#4E5D73]">
              WhatsApp Support
            </p>
            <a
              href="https://wa.me/628992244777"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-2 font-mono text-[14px] font-semibold text-[#2155A4] hover:text-[#12264A] md:min-h-0"
            >
              <MessageCircle
                className="h-3.5 w-3.5 shrink-0"
                aria-hidden="true"
              />
              <span>+62 89 9224 4777</span>
            </a>
          </div>
        </div>
      </div>

      <Link
        href={ticketHref}
        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-[6px] bg-[#19376D] px-4 py-2.5 text-center text-[14px] font-semibold text-white transition-colors hover:bg-[#12264A]"
      >
        <Ticket className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="truncate">{ctaLabel}</span>
      </Link>
    </aside>
  );
}

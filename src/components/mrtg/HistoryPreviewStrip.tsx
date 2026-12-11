"use client";

import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import {
  buildGraphImageUrl,
  type CustomerCircuitDto,
  GRAPH_RANGE_OPTIONS,
  type GraphRange,
  resolveCircuitDisplayName,
} from "./types";

export interface HistoryPreviewStripProps {
  circuit: CustomerCircuitDto | null;
  activeRange: GraphRange;
  cacheBust: number | null;
  disabled?: boolean;
  onSelectRange: (range: GraphRange) => void;
}

interface PreviewThumbnailProps {
  circuit: CustomerCircuitDto;
  rangeOption: (typeof GRAPH_RANGE_OPTIONS)[number];
  cacheBust: number | null;
  onSelectRange: (range: GraphRange) => void;
}

function PreviewCard({
  circuit,
  rangeOption,
  cacheBust,
  onSelectRange,
}: PreviewThumbnailProps) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const src = buildGraphImageUrl(circuit.id, rangeOption.value, cacheBust);
  const circuitName = resolveCircuitDisplayName(circuit);

  useEffect(() => {
    setThumbFailed(false);
  }, [src]);

  return (
    <button
      type="button"
      onClick={() => onSelectRange(rangeOption.value)}
      className="flex min-h-11 w-full flex-col justify-between gap-3 rounded-[8px] border border-[#D7E0EC] bg-white p-4 text-left transition-colors hover:border-[#2155A4] hover:bg-[#F4F7FB]"
    >
      <div className="flex w-full items-center justify-between gap-2">
        <div>
          <p className="font-heading text-[14px] font-bold text-[#12264A]">
            {rangeOption.label}
          </p>
          <p className="text-[12px] text-[#4E5D73]">
            Pratinjau {rangeOption.shortLabel}
          </p>
        </div>
        <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#2155A4]">
          <span>Buka</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </div>

      <div className="w-full overflow-hidden rounded-[6px] border border-[#D7E0EC] bg-[#F4F7FB] p-2">
        {thumbFailed ? (
          <div className="flex h-24 items-center justify-center text-[12px] text-[#4E5D73]">
            Klik untuk memuat grafik {rangeOption.shortLabel}
          </div>
        ) : (
          /* eslint-disable-next-line @next/next/no-img-element -- Streams dynamic authenticated Cacti PNG thumbnails directly from /api/graphs/[circuitId] */
          <img
            src={src}
            alt={`Pratinjau grafik ${circuitName} (${rangeOption.shortLabel})`}
            onError={() => setThumbFailed(true)}
            className="h-auto w-full rounded-[4px] bg-white object-contain"
          />
        )}
      </div>
    </button>
  );
}

export function HistoryPreviewStrip({
  circuit,
  activeRange,
  cacheBust,
  disabled = false,
  onSelectRange,
}: HistoryPreviewStripProps) {
  if (!circuit || disabled) {
    return null;
  }

  const secondaryRanges = GRAPH_RANGE_OPTIONS.filter(
    (option) => option.value !== activeRange
  );

  return (
    <section aria-label="Pratinjau Rentang Riwayat Lainnya" className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-heading text-[14px] font-bold uppercase tracking-wide text-[#4E5D73]">
          Riwayat Grafik Lainnya
        </h3>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {secondaryRanges.map((option) => (
          <PreviewCard
            key={option.value}
            circuit={circuit}
            rangeOption={option}
            cacheBust={cacheBust}
            onSelectRange={onSelectRange}
          />
        ))}
      </div>
    </section>
  );
}

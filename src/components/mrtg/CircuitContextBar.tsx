"use client";

import Link from "next/link";
import { Plus, RefreshCw } from "lucide-react";
import {
  type CustomerCircuitDto,
  getThresholdVisualStyle,
  resolveCircuitDisplayName,
} from "./types";

export interface CircuitContextBarProps {
  circuits: CustomerCircuitDto[];
  selectedCircuitId: string | null;
  onSelectCircuit: (circuitId: string) => void;
  onRefresh: () => void;
  isRefreshing?: boolean;
}

export function CircuitContextBar({
  circuits,
  selectedCircuitId,
  onSelectCircuit,
  onRefresh,
  isRefreshing = false,
}: CircuitContextBarProps) {
  const selectedCircuit =
    circuits.find((circuit) => circuit.id === selectedCircuitId) ??
    circuits[0] ??
    null;

  const ticketHref = selectedCircuit
    ? `/tickets?circuitId=${encodeURIComponent(selectedCircuit.id)}`
    : "/tickets";

  return (
    <section
      aria-label="Pemilih Link Circuit"
      className="rounded-[8px] border border-[#D7E0EC] bg-white p-4"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 flex-1">
          {circuits.length > 0 ? (
            <>
              <div className="hidden flex-wrap items-center gap-2 md:flex">
                {circuits.map((circuit) => {
                  const isSelected = selectedCircuit?.id === circuit.id;
                  const state = circuit.threshold?.currentState ?? "UNKNOWN";
                  const visual = getThresholdVisualStyle(state);
                  const displayName = resolveCircuitDisplayName(circuit);

                  return (
                    <button
                      key={circuit.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => onSelectCircuit(circuit.id)}
                      className={`inline-flex min-h-11 items-center gap-2 rounded-[6px] border px-3 py-2 text-left text-[14px] transition-colors ${
                        isSelected
                          ? "border-[#2155A4] bg-[#EBF2FC] font-semibold text-[#12264A]"
                          : "border-[#D7E0EC] bg-white font-medium text-[#4E5D73] hover:bg-[#F4F7FB] hover:text-[#12264A]"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${visual.dotClass}`}
                      />
                      <span className="truncate">{displayName}</span>
                      <span className="font-mono text-[12px] text-[#4E5D73]">
                        ID #{circuit.cactiGraphId}
                      </span>
                      <span
                        className={`rounded-[4px] px-1.5 py-0.5 text-[12px] font-semibold ${visual.badgeClass}`}
                      >
                        {visual.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1.5 md:hidden">
                <label
                  htmlFor="mobile-circuit-select"
                  className="block text-[12px] font-semibold uppercase tracking-wide text-[#4E5D73]"
                >
                  Ganti Link
                </label>
                <select
                  id="mobile-circuit-select"
                  value={selectedCircuit?.id ?? ""}
                  onChange={(event) => onSelectCircuit(event.target.value)}
                  className="min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 text-[14px] font-medium text-[#12264A] focus:border-[#2155A4] focus:outline-none"
                >
                  {circuits.map((circuit) => {
                    const state = circuit.threshold?.currentState ?? "UNKNOWN";
                    const displayName = resolveCircuitDisplayName(circuit);
                    return (
                      <option key={circuit.id} value={circuit.id}>
                        {displayName} (ID #{circuit.cactiGraphId}) - {state}
                      </option>
                    );
                  })}
                </select>
              </div>
            </>
          ) : (
            <p className="text-[14px] font-medium text-[#4E5D73]">
              Tidak ada link circuit aktif yang terdaftar.
            </p>
          )}

          {selectedCircuit?.description ? (
            <p className="mt-2 text-[12px] text-[#4E5D73]">
              {selectedCircuit.description}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center lg:shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing || circuits.length === 0}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[6px] border border-[#D7E0EC] bg-white px-4 py-2 text-[14px] font-semibold text-[#12264A] transition-colors hover:bg-[#EDF2F8] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 shrink-0 ${isRefreshing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>{isRefreshing ? "Memuat..." : "Muat Ulang"}</span>
          </button>

          <Link
            href={ticketHref}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[6px] bg-[#19376D] px-4 py-2 text-[14px] font-semibold text-white transition-colors hover:bg-[#12264A]"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>+ Buat Tiket Kendala</span>
          </Link>
        </div>
      </div>
    </section>
  );
}

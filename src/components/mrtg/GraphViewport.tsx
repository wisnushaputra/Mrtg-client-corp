"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, Phone, RefreshCw, Unplug } from "lucide-react";
import {
  apiErrorEnvelopeSchema,
  buildGraphImageUrl,
  type CustomerCircuitDto,
  getThresholdVisualStyle,
  GRAPH_RANGE_OPTIONS,
  type GraphRange,
  resolveCircuitDisplayName,
} from "./types";

type ViewportLoadState = "loading" | "loaded" | "error" | "session_expired";

export interface GraphViewportProps {
  circuitsLoading: boolean;
  circuitsError: string | null;
  circuit: CustomerCircuitDto | null;
  range: GraphRange;
  cacheBust: number | null;
  sessionExpired?: boolean;
  onRangeChange: (range: GraphRange) => void;
  onRetry: () => void;
  onRetryLoadCircuits?: () => void;
  onSessionExpired?: () => void;
}

export function GraphViewport({
  circuitsLoading,
  circuitsError,
  circuit,
  range,
  cacheBust,
  sessionExpired = false,
  onRangeChange,
  onRetry,
  onRetryLoadCircuits,
  onSessionExpired,
}: GraphViewportProps) {
  const [loadState, setLoadState] = useState<ViewportLoadState>("loading");

  const imgSrc = circuit
    ? buildGraphImageUrl(circuit.id, range, cacheBust)
    : null;
  const activeImgSrcRef = useRef<string | null>(imgSrc);
  const probeControllerRef = useRef<AbortController | null>(null);
  activeImgSrcRef.current = imgSrc;

  useEffect(() => {
    activeImgSrcRef.current = imgSrc;
    probeControllerRef.current?.abort();
    probeControllerRef.current = null;

    if (sessionExpired) {
      setLoadState("session_expired");
      return;
    }
    if (imgSrc) {
      setLoadState("loading");
    }

    return () => {
      probeControllerRef.current?.abort();
      probeControllerRef.current = null;
    };
  }, [imgSrc, sessionExpired]);

  async function handleImageError() {
    const probeSrc = imgSrc;
    if (!probeSrc) {
      setLoadState("error");
      return;
    }

    probeControllerRef.current?.abort();
    const controller = new AbortController();
    probeControllerRef.current = controller;

    try {
      const response = await fetch(probeSrc, { signal: controller.signal });
      if (controller.signal.aborted || activeImgSrcRef.current !== probeSrc) {
        return;
      }

      const payload = await response.json().catch(() => null);
      if (controller.signal.aborted || activeImgSrcRef.current !== probeSrc) {
        return;
      }

      const parsedError = apiErrorEnvelopeSchema.safeParse(payload);
      const code = parsedError.success ? parsedError.data.error.code : undefined;

      if (
        response.status === 401 ||
        code === "CACTI_SESSION_EXPIRED" ||
        code === "UNAUTHORIZED"
      ) {
        setLoadState("session_expired");
        onSessionExpired?.();
        return;
      }
    } catch (error) {
      if (
        controller.signal.aborted ||
        activeImgSrcRef.current !== probeSrc ||
        (error instanceof DOMException && error.name === "AbortError")
      ) {
        return;
      }
      // Network error while probing image status; fall back to recoverable Gagal Muat UI.
    }

    if (controller.signal.aborted || activeImgSrcRef.current !== probeSrc) {
      return;
    }
    setLoadState("error");
  }

  const isSessionExpired = sessionExpired || loadState === "session_expired";

  const activeRangeOption =
    GRAPH_RANGE_OPTIONS.find((item) => item.value === range) ??
    GRAPH_RANGE_OPTIONS[0];

  return (
    <section
      aria-label="Grafik Traffic MRTG"
      className="rounded-[8px] border border-[#D7E0EC] bg-white p-4 sm:p-5"
    >
      <div className="flex flex-col gap-4 border-b border-[#D7E0EC] pb-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="font-heading text-[18px] font-bold text-[#12264A]">
            {circuit
              ? resolveCircuitDisplayName(circuit)
              : "Grafik Traffic MRTG"}
          </h2>
          {circuit ? (
            <div className="mt-1 flex flex-wrap items-center gap-3 text-[12px] text-[#4E5D73]">
              <span className="font-mono font-semibold text-[#12264A]">
                ID #{circuit.cactiGraphId}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 rounded-full bg-[#1B6B4F]"
                />
                <span>Inbound</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 rounded-full bg-[#2155A4]"
                />
                <span>Outbound</span>
              </span>
              {(() => {
                const visual = getThresholdVisualStyle(
                  circuit.threshold?.currentState ?? "UNKNOWN"
                );
                return (
                  <span
                    className={`rounded-[4px] px-2 py-0.5 font-semibold ${visual.badgeClass}`}
                  >
                    {visual.label}
                  </span>
                );
              })()}
            </div>
          ) : null}
        </div>

        <div
          role="group"
          aria-label="Rentang Waktu Grafik"
          className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap"
        >
          {GRAPH_RANGE_OPTIONS.map((option) => {
            const isSelected = range === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={isSelected}
                disabled={!circuit || circuitsLoading || isSessionExpired}
                onClick={() => onRangeChange(option.value)}
                className={`inline-flex min-h-11 items-center justify-center rounded-[6px] border px-3.5 py-2 text-[14px] transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                  isSelected
                    ? "border-[#19376D] bg-[#19376D] font-semibold text-white"
                    : "border-[#D7E0EC] bg-white font-medium text-[#4E5D73] hover:bg-[#EDF2F8] hover:text-[#12264A]"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-4">
        {circuitsLoading ? (
          <div
            role="status"
            aria-live="polite"
            className="flex min-h-[260px] flex-col items-center justify-center gap-2 rounded-[6px] border border-[#D7E0EC] bg-[#F4F7FB] p-6 text-center"
          >
            <RefreshCw
              className="h-6 w-6 animate-spin text-[#2155A4]"
              aria-hidden="true"
            />
            <p className="text-[14px] font-semibold text-[#12264A]">
              Memuat daftar circuit dan grafik MRTG...
            </p>
          </div>
        ) : isSessionExpired ? (
          <div
            role="alert"
            className="flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-[6px] border border-[#B4232C] bg-[#FDEEEF] p-6 text-center"
          >
            <AlertCircle
              className="h-7 w-7 text-[#B4232C]"
              aria-hidden="true"
            />
            <div className="max-w-md space-y-1">
              <p className="font-heading text-[18px] font-bold text-[#12264A]">
                Sesi Cacti Berakhir
              </p>
              <p className="text-[14px] text-[#4E5D73]">
                Sesi Cacti Anda telah kedaluwarsa. Silakan masuk kembali untuk
                melanjutkan pemantauan grafik.
              </p>
            </div>
            <Link
              href="/login"
              className="inline-flex min-h-11 items-center justify-center rounded-[6px] bg-[#19376D] px-5 py-2 text-[14px] font-semibold text-white hover:bg-[#12264A]"
            >
              Masuk Kembali
            </Link>
          </div>
        ) : circuitsError ? (
          <div
            role="alert"
            className="flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-[6px] border border-[#B4232C] bg-[#FDEEEF] p-6 text-center"
          >
            <AlertCircle
              className="h-7 w-7 text-[#B4232C]"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="font-heading text-[18px] font-bold text-[#12264A]">
                Gagal Muat
              </p>
              <p className="text-[14px] text-[#4E5D73]">{circuitsError}</p>
            </div>
            <button
              type="button"
              onClick={onRetryLoadCircuits ?? onRetry}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[6px] bg-[#19376D] px-4 py-2 text-[14px] font-semibold text-white hover:bg-[#12264A]"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Muat Ulang</span>
            </button>
          </div>
        ) : !circuit || !imgSrc ? (
          <div className="flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-[6px] border border-[#D7E0EC] bg-[#F4F7FB] p-6 text-center">
            <Unplug className="h-7 w-7 text-[#4E5D73]" aria-hidden="true" />
            <div className="max-w-lg space-y-1">
              <p className="font-heading text-[18px] font-bold text-[#12264A]">
                Kosong
              </p>
              <p className="text-[14px] text-[#4E5D73]">
                Belum ada link Cacti terpasang di akun Anda. Hubungi NOC Passnet
                di +62 813-2442-2005.
              </p>
            </div>
            <a
              href="tel:+6281324422005"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[6px] border border-[#2155A4] bg-white px-4 py-2 font-mono text-[14px] font-semibold text-[#2155A4] hover:bg-[#EBF2FC]"
            >
              <Phone className="h-4 w-4" aria-hidden="true" />
              <span>+62 813-2442-2005</span>
            </a>
          </div>
        ) : loadState === "error" ? (
          <div
            role="alert"
            className="flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-[6px] border border-[#B4232C] bg-[#FDEEEF] p-6 text-center"
          >
            <AlertCircle
              className="h-7 w-7 text-[#B4232C]"
              aria-hidden="true"
            />
            <div className="max-w-md space-y-1">
              <p className="font-heading text-[18px] font-bold text-[#12264A]">
                Gagal Muat
              </p>
              <p className="text-[14px] text-[#4E5D73]">
                Grafik traffic dari server Cacti tidak dapat dimuat saat ini.
              </p>
            </div>
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[6px] bg-[#19376D] px-4 py-2 text-[14px] font-semibold text-white hover:bg-[#12264A]"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Muat Ulang</span>
            </button>
          </div>
        ) : (
          <div className="relative overflow-hidden rounded-[6px] border border-[#D7E0EC] bg-[#F4F7FB] p-2 sm:p-4">
            {loadState === "loading" ? (
              <div
                role="status"
                aria-live="polite"
                className="mb-2 flex items-center justify-center gap-2 rounded-[4px] bg-[#EBF2FC] px-3 py-2 text-[12px] font-semibold text-[#2155A4]"
              >
                <RefreshCw
                  className="h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
                <span>
                  Memuat grafik {activeRangeOption.label} dari Cacti...
                </span>
              </div>
            ) : null}

            {/* eslint-disable-next-line @next/next/no-img-element -- Streams dynamic authenticated Cacti PNGs directly from /api/graphs/[circuitId] without next/image optimization */}
            <img
              src={imgSrc}
              alt={`Grafik MRTG ${resolveCircuitDisplayName(circuit)} (${activeRangeOption.label})`}
              onLoad={() => setLoadState("loaded")}
              onError={handleImageError}
              className="mx-auto block h-auto max-w-full rounded-[4px] bg-white"
            />
          </div>
        )}
      </div>
    </section>
  );
}

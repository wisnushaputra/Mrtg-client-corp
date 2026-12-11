"use client";

import { useEffect, useState, type FormEvent } from "react";
import { PlusCircle, Save, Sliders } from "lucide-react";
import { z } from "zod";
import {
  type AdminCircuitDto,
  adminCircuitResponseSchema,
  type AdminCustomerDto,
  adminThresholdResponseSchema,
  apiErrorEnvelopeSchema,
  getThresholdVisualStyle,
  resolveAdminCircuitName,
  resolveAdminCustomerName,
} from "./types";

export interface CircuitInspectorRailProps {
  customer: AdminCustomerDto | null;
  onRefreshData: () => Promise<void> | void;
  onSessionExpired: () => void;
}

const manualCircuitFormSchema = z.object({
  cactiGraphId: z.coerce
    .number()
    .int("ID Graph Cacti harus bilangan bulat.")
    .positive("ID Graph Cacti harus lebih besar dari 0."),
  cactiRawTitle: z.string().trim().max(200).optional(),
  displayAlias: z.string().trim().max(160).optional(),
  targetSlaPercent: z.coerce
    .number()
    .finite()
    .min(90, "Target SLA minimal 90%.")
    .max(100, "Target SLA maksimal 100%."),
});

const circuitMetaSchema = z.object({
  displayAlias: z.string().trim().max(160),
  description: z.string().trim().max(500),
  targetSlaPercent: z.coerce
    .number()
    .finite()
    .min(90, "Target SLA minimal 90%.")
    .max(100, "Target SLA maksimal 100%."),
});

const thresholdFormSchema = z
  .object({
    enabled: z.boolean(),
    minTrafficBps: z.coerce
      .number()
      .int("Traffic minimum harus bilangan bulat bps.")
      .min(0, "Traffic minimum tidak boleh negatif."),
    minDownSeconds: z.coerce
      .number()
      .int("Durasi down minimum harus bilangan bulat detik.")
      .min(60, "Durasi down minimum minimal 60 detik.")
      .max(86_400, "Durasi down minimum maksimal 86400 detik."),
    maxTrafficBps: z
      .string()
      .trim()
      .transform((val) => (val === "" ? null : Number(val)))
      .refine(
        (val) => val === null || (Number.isInteger(val) && val >= 0),
        "Traffic maksimum harus bilangan bulat >= 0 atau kosong."
      ),
  })
  .refine(
    (data) =>
      data.maxTrafficBps === null || data.maxTrafficBps > data.minTrafficBps,
    {
      message: "Traffic maksimum harus lebih besar dari traffic minimum.",
      path: ["maxTrafficBps"],
    }
  );

function CircuitEditorCard({
  circuit,
  onRefreshData,
  onSessionExpired,
}: {
  circuit: AdminCircuitDto;
  onRefreshData: () => Promise<void> | void;
  onSessionExpired: () => void;
}) {
  const [alias, setAlias] = useState(circuit.displayAlias ?? "");
  const [description, setDescription] = useState(circuit.description ?? "");
  const [targetSla, setTargetSla] = useState(
    String(circuit.targetSlaPercent ?? 99.5)
  );
  const [savingMeta, setSavingMeta] = useState(false);
  const [metaNotice, setMetaNotice] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  const [enabled, setEnabled] = useState(circuit.threshold?.enabled ?? true);
  const [minTrafficBps, setMinTrafficBps] = useState(
    String(circuit.threshold?.minTrafficBps ?? 0)
  );
  const [minDownSeconds, setMinDownSeconds] = useState(
    String(circuit.threshold?.minDownSeconds ?? 300)
  );
  const [maxTrafficBps, setMaxTrafficBps] = useState(
    circuit.threshold?.maxTrafficBps !== null &&
      circuit.threshold?.maxTrafficBps !== undefined
      ? String(circuit.threshold.maxTrafficBps)
      : ""
  );
  const [savingThreshold, setSavingThreshold] = useState(false);
  const [thresholdNotice, setThresholdNotice] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  useEffect(() => {
    setAlias(circuit.displayAlias ?? "");
    setDescription(circuit.description ?? "");
    setTargetSla(String(circuit.targetSlaPercent ?? 99.5));
    setEnabled(circuit.threshold?.enabled ?? true);
    setMinTrafficBps(String(circuit.threshold?.minTrafficBps ?? 0));
    setMinDownSeconds(String(circuit.threshold?.minDownSeconds ?? 300));
    setMaxTrafficBps(
      circuit.threshold?.maxTrafficBps !== null &&
        circuit.threshold?.maxTrafficBps !== undefined
        ? String(circuit.threshold.maxTrafficBps)
        : ""
    );
  }, [circuit]);

  const thresholdStyle = getThresholdVisualStyle(
    circuit.threshold?.currentState ?? "UNKNOWN"
  );

  async function handleSaveMeta(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMetaNotice(null);

    const parsed = circuitMetaSchema.safeParse({
      displayAlias: alias,
      description,
      targetSlaPercent: targetSla,
    });
    if (!parsed.success) {
      setMetaNotice({
        kind: "err",
        text: parsed.error.issues[0]?.message ?? "Data circuit tidak valid.",
      });
      return;
    }

    setSavingMeta(true);
    try {
      const response = await fetch(`/api/admin/circuits/${circuit.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayAlias: parsed.data.displayAlias || null,
          description: parsed.data.description || null,
          targetSlaPercent: parsed.data.targetSlaPercent,
        }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        if (response.status === 401) {
          onSessionExpired();
          return;
        }
        const parsedError = apiErrorEnvelopeSchema.safeParse(payload);
        setMetaNotice({
          kind: "err",
          text:
            (parsedError.success && parsedError.data.error.message) ||
            "Gagal menyimpan pengaturan circuit.",
        });
        return;
      }

      const okParsed = adminCircuitResponseSchema.safeParse(payload);
      if (!okParsed.success) {
        setMetaNotice({
          kind: "err",
          text: "Format respons pembaruan circuit tidak valid.",
        });
        return;
      }

      setMetaNotice({ kind: "ok", text: "Pengaturan circuit tersimpan." });
      await onRefreshData();
    } catch {
      setMetaNotice({
        kind: "err",
        text: "Gagal terhubung ke server saat menyimpan circuit.",
      });
    } finally {
      setSavingMeta(false);
    }
  }

  async function handleSaveThreshold(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setThresholdNotice(null);

    const parsed = thresholdFormSchema.safeParse({
      enabled,
      minTrafficBps,
      minDownSeconds,
      maxTrafficBps,
    });
    if (!parsed.success) {
      setThresholdNotice({
        kind: "err",
        text: parsed.error.issues[0]?.message ?? "Konfigurasi threshold tidak valid.",
      });
      return;
    }

    setSavingThreshold(true);
    try {
      const response = await fetch(
        `/api/admin/circuits/${circuit.id}/threshold`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(parsed.data),
        }
      );
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        if (response.status === 401) {
          onSessionExpired();
          return;
        }
        const parsedError = apiErrorEnvelopeSchema.safeParse(payload);
        setThresholdNotice({
          kind: "err",
          text:
            (parsedError.success && parsedError.data.error.message) ||
            "Gagal menyimpan konfigurasi threshold.",
        });
        return;
      }

      const okParsed = adminThresholdResponseSchema.safeParse(payload);
      if (!okParsed.success) {
        setThresholdNotice({
          kind: "err",
          text: "Format respons threshold tidak valid.",
        });
        return;
      }

      setThresholdNotice({ kind: "ok", text: "Threshold alert tersimpan." });
      await onRefreshData();
    } catch {
      setThresholdNotice({
        kind: "err",
        text: "Gagal terhubung ke server saat menyimpan threshold.",
      });
    } finally {
      setSavingThreshold(false);
    }
  }

  return (
    <article
      data-testid={`inspector-circuit-${circuit.id}`}
      className="space-y-4 rounded-[6px] border border-[#D7E0EC] bg-white p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="break-words text-[14px] font-bold text-[#12264A]">
            {resolveAdminCircuitName(circuit)}
          </h4>
          <p className="mt-0.5 font-mono text-[12px] text-[#4E5D73]">
            Graph #{circuit.cactiGraphId} | {circuit.source}
          </p>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-[4px] px-2 py-0.5 text-[12px] font-semibold ${thresholdStyle.badgeClass}`}
        >
          <span className={`h-2 w-2 rounded-full ${thresholdStyle.dotClass}`} />
          <span>{thresholdStyle.label}</span>
        </span>
      </div>

      <form onSubmit={handleSaveMeta} className="space-y-2.5 border-t border-[#E4EBF4] pt-3">
        <p className="text-[12px] font-semibold uppercase tracking-wide text-[#4E5D73]">
          Identitas &amp; Target SLA
        </p>

        <div>
          <label
            htmlFor={`alias-${circuit.id}`}
            className="block text-[12px] font-semibold text-[#12264A]"
          >
            Alias Tampilan
          </label>
          <input
            id={`alias-${circuit.id}`}
            type="text"
            value={alias}
            onChange={(e) => setAlias(e.target.value)}
            placeholder={circuit.cactiRawTitle}
            className="mt-1 min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 text-[14px] text-[#12264A] focus:border-[#2155A4] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor={`desc-${circuit.id}`}
            className="block text-[12px] font-semibold text-[#12264A]"
          >
            Deskripsi Circuit
          </label>
          <input
            id={`desc-${circuit.id}`}
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Catatan lokasi atau kapasitas link"
            className="mt-1 min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 text-[14px] text-[#12264A] focus:border-[#2155A4] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor={`sla-${circuit.id}`}
            className="block text-[12px] font-semibold text-[#12264A]"
          >
            Target SLA (%)
          </label>
          <input
            id={`sla-${circuit.id}`}
            type="number"
            step="0.01"
            min="90"
            max="100"
            value={targetSla}
            onChange={(e) => setTargetSla(e.target.value)}
            className="mt-1 min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 font-mono text-[14px] text-[#12264A] focus:border-[#2155A4] focus:outline-none"
          />
        </div>

        {metaNotice ? (
          <p
            role={metaNotice.kind === "err" ? "alert" : "status"}
            className={`text-[12px] font-medium ${
              metaNotice.kind === "err" ? "text-[#B4232C]" : "text-[#1B6B4F]"
            }`}
          >
            {metaNotice.text}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={savingMeta}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-[6px] bg-[#19376D] px-3 py-2 text-[14px] font-semibold text-white transition-colors hover:bg-[#12264A] disabled:opacity-60"
        >
          <Save className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{savingMeta ? "Menyimpan..." : "Simpan Circuit"}</span>
        </button>
      </form>

      <form
        onSubmit={handleSaveThreshold}
        className="space-y-2.5 border-t border-[#E4EBF4] pt-3"
      >
        <p className="text-[12px] font-semibold uppercase tracking-wide text-[#4E5D73]">
          Threshold Link Down Alert
        </p>

        <label className="flex min-h-11 items-center gap-2 text-[13px] font-medium text-[#12264A]">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="h-4 w-4 rounded border-[#7A8CA5] text-[#19376D]"
          />
          <span>Aktifkan Monitoring Threshold</span>
        </label>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div>
            <label
              htmlFor={`min-bps-${circuit.id}`}
              className="block text-[12px] font-semibold text-[#12264A]"
            >
              Traffic Minimum (bps)
            </label>
            <input
              id={`min-bps-${circuit.id}`}
              type="number"
              min="0"
              value={minTrafficBps}
              onChange={(e) => setMinTrafficBps(e.target.value)}
              className="mt-1 min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 font-mono text-[14px] text-[#12264A] focus:border-[#2155A4] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor={`min-sec-${circuit.id}`}
              className="block text-[12px] font-semibold text-[#12264A]"
            >
              Durasi Down Minimum (detik)
            </label>
            <input
              id={`min-sec-${circuit.id}`}
              type="number"
              min="60"
              max="86400"
              value={minDownSeconds}
              onChange={(e) => setMinDownSeconds(e.target.value)}
              className="mt-1 min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 font-mono text-[14px] text-[#12264A] focus:border-[#2155A4] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor={`max-bps-${circuit.id}`}
            className="block text-[12px] font-semibold text-[#12264A]"
          >
            Traffic Maksimum (bps, opsional)
          </label>
          <input
            id={`max-bps-${circuit.id}`}
            type="number"
            min="0"
            value={maxTrafficBps}
            onChange={(e) => setMaxTrafficBps(e.target.value)}
            placeholder="Kosongkan bila tidak dibatasi"
            className="mt-1 min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 font-mono text-[14px] text-[#12264A] focus:border-[#2155A4] focus:outline-none"
          />
        </div>

        {thresholdNotice ? (
          <p
            role={thresholdNotice.kind === "err" ? "alert" : "status"}
            className={`text-[12px] font-medium ${
              thresholdNotice.kind === "err"
                ? "text-[#B4232C]"
                : "text-[#1B6B4F]"
            }`}
          >
            {thresholdNotice.text}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={savingThreshold}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-[6px] border border-[#2155A4] bg-[#EBF2FC] px-3 py-2 text-[14px] font-semibold text-[#12264A] transition-colors hover:bg-[#2155A4] hover:text-white disabled:opacity-60"
        >
          <Sliders className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {savingThreshold ? "Menyimpan..." : "Simpan Threshold"}
          </span>
        </button>
      </form>
    </article>
  );
}

export function CircuitInspectorRail({
  customer,
  onRefreshData,
  onSessionExpired,
}: CircuitInspectorRailProps) {
  const [graphId, setGraphId] = useState("");
  const [rawTitle, setRawTitle] = useState("");
  const [manualAlias, setManualAlias] = useState("");
  const [manualSla, setManualSla] = useState("99.50");
  const [addingCircuit, setAddingCircuit] = useState(false);
  const [addNotice, setAddNotice] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  useEffect(() => {
    setGraphId("");
    setRawTitle("");
    setManualAlias("");
    setManualSla("99.50");
    setAddNotice(null);
  }, [customer?.id]);

  async function handleAddManualCircuit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!customer) {
      return;
    }
    setAddNotice(null);

    const parsed = manualCircuitFormSchema.safeParse({
      cactiGraphId: graphId,
      cactiRawTitle: rawTitle || undefined,
      displayAlias: manualAlias || undefined,
      targetSlaPercent: manualSla,
    });
    if (!parsed.success) {
      setAddNotice({
        kind: "err",
        text: parsed.error.issues[0]?.message ?? "Data graph Cacti tidak valid.",
      });
      return;
    }

    setAddingCircuit(true);
    try {
      const response = await fetch(
        `/api/admin/customers/${customer.id}/circuits`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            cactiGraphId: parsed.data.cactiGraphId,
            ...(parsed.data.cactiRawTitle
              ? { cactiRawTitle: parsed.data.cactiRawTitle }
              : {}),
            ...(parsed.data.displayAlias
              ? { displayAlias: parsed.data.displayAlias }
              : {}),
            targetSlaPercent: parsed.data.targetSlaPercent,
          }),
        }
      );
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        if (response.status === 401) {
          onSessionExpired();
          return;
        }
        const parsedError = apiErrorEnvelopeSchema.safeParse(payload);
        setAddNotice({
          kind: "err",
          text:
            (parsedError.success && parsedError.data.error.message) ||
            "Gagal menambahkan override graph Cacti.",
        });
        return;
      }

      setGraphId("");
      setRawTitle("");
      setManualAlias("");
      setManualSla("99.50");
      setAddNotice({
        kind: "ok",
        text: "Circuit override Cacti berhasil disimpan.",
      });
      await onRefreshData();
    } catch {
      setAddNotice({
        kind: "err",
        text: "Tidak dapat terhubung ke server saat menyimpan circuit manual.",
      });
    } finally {
      setAddingCircuit(false);
    }
  }

  return (
    <aside
      aria-label="Inspektor Circuit dan Threshold Customer"
      className="space-y-4 rounded-[8px] border border-[#D7E0EC] bg-[#EDF2F8] p-4 sm:p-5"
    >
      {!customer ? (
        <div className="rounded-[6px] border border-[#D7E0EC] bg-white p-5 text-center">
          <h3 className="font-heading text-[18px] font-bold text-[#12264A]">
            Inspektor Circuit &amp; Threshold
          </h3>
          <p className="mt-1 text-[13px] text-[#4E5D73]">
            Pilih customer di tabel untuk mengelola alias circuit, override ID
            Graph Cacti, target SLA, dan konfigurasi threshold alert.
          </p>
        </div>
      ) : (
        <>
          <div className="border-b border-[#D7E0EC] pb-3">
            <p className="text-[12px] font-semibold uppercase tracking-wide text-[#2155A4]">
              Inspektor Customer
            </p>
            <h3 className="mt-0.5 font-heading text-[18px] font-bold text-[#12264A]">
              {resolveAdminCustomerName(customer)}
            </h3>
            <p className="font-mono text-[12px] text-[#4E5D73]">
              @{customer.cactiUsername} | {customer.circuits.length} circuit
            </p>
          </div>

          <form
            onSubmit={handleAddManualCircuit}
            className="space-y-2.5 rounded-[6px] border border-[#D7E0EC] bg-white p-4"
          >
            <p className="text-[12px] font-semibold uppercase tracking-wide text-[#4E5D73]">
              Tambah / Override local_graph_id Cacti
            </p>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="manual-graph-id"
                  className="block text-[12px] font-semibold text-[#12264A]"
                >
                  ID Graph Cacti
                </label>
                <input
                  id="manual-graph-id"
                  type="number"
                  min="1"
                  value={graphId}
                  onChange={(e) => setGraphId(e.target.value)}
                  placeholder="Contoh: 415"
                  className="mt-1 min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 font-mono text-[14px] text-[#12264A]"
                />
              </div>

              <div>
                <label
                  htmlFor="manual-target-sla"
                  className="block text-[12px] font-semibold text-[#12264A]"
                >
                  Target SLA (%)
                </label>
                <input
                  id="manual-target-sla"
                  type="number"
                  step="0.01"
                  min="90"
                  max="100"
                  value={manualSla}
                  onChange={(e) => setManualSla(e.target.value)}
                  className="mt-1 min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 font-mono text-[14px] text-[#12264A]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="manual-raw-title"
                className="block text-[12px] font-semibold text-[#12264A]"
              >
                Judul Cacti (opsional)
              </label>
              <input
                id="manual-raw-title"
                type="text"
                value={rawTitle}
                onChange={(e) => setRawTitle(e.target.value)}
                placeholder="Core-BDG-Dedicated"
                className="mt-1 min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 text-[14px] text-[#12264A]"
              />
            </div>

            <div>
              <label
                htmlFor="manual-display-alias"
                className="block text-[12px] font-semibold text-[#12264A]"
              >
                Alias Tampilan (opsional)
              </label>
              <input
                id="manual-display-alias"
                type="text"
                value={manualAlias}
                onChange={(e) => setManualAlias(e.target.value)}
                placeholder="Main Fiber Antapani"
                className="mt-1 min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 text-[14px] text-[#12264A]"
              />
            </div>

            {addNotice ? (
              <p
                role={addNotice.kind === "err" ? "alert" : "status"}
                className={`text-[12px] font-medium ${
                  addNotice.kind === "err" ? "text-[#B4232C]" : "text-[#1B6B4F]"
                }`}
              >
                {addNotice.text}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={addingCircuit}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-[6px] border border-[#19376D] bg-white px-3 py-2 text-[14px] font-semibold text-[#19376D] transition-colors hover:bg-[#EBF2FC] disabled:opacity-60"
            >
              <PlusCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {addingCircuit ? "Menambahkan..." : "Tambah / Override Circuit"}
              </span>
            </button>
          </form>

          {customer.circuits.length === 0 ? (
            <div className="rounded-[6px] border border-[#D7E0EC] bg-white p-4 text-[13px] text-[#4E5D73]">
              Customer ini belum memiliki circuit aktif. Gunakan form di atas
              untuk menambahkan ID Graph Cacti secara manual.
            </div>
          ) : (
            <div className="space-y-3">
              {customer.circuits.map((circuit) => (
                <CircuitEditorCard
                  key={circuit.id}
                  circuit={circuit}
                  onRefreshData={onRefreshData}
                  onSessionExpired={onSessionExpired}
                />
              ))}
            </div>
          )}
        </>
      )}
    </aside>
  );
}

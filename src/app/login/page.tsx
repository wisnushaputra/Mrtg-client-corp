"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, Eye, EyeOff } from "lucide-react";
import { z } from "zod";
import { PassnetEmblem } from "@/components/layout/PassnetEmblem";
import { PassnetFooter } from "@/components/layout/PassnetFooter";

const customerLoginFormSchema = z.object({
  username: z.string().trim().min(1, "Username Cacti wajib diisi."),
  password: z.string().min(1, "Kata sandi wajib diisi."),
});

interface LoginApiResponse {
  ok: boolean;
  error?: {
    code?: string;
    message?: string;
  };
}

export default function CustomerLoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const parsed = customerLoginFormSchema.safeParse({ username, password });
    if (!parsed.success) {
      setErrorMessage(
        parsed.error.issues[0]?.message ??
          "Username Cacti dan kata sandi wajib diisi."
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });

      const payload = (await response
        .json()
        .catch(() => null)) as LoginApiResponse | null;

      if (!response.ok || !payload?.ok) {
        setErrorMessage(
          payload?.error?.message ??
            "Gagal masuk ke portal. Periksa kembali kredensial Cacti Anda."
        );
        return;
      }

      router.push("/monitoring");
      router.refresh();
    } catch {
      setErrorMessage(
        "Tidak dapat terhubung ke server portal. Silakan coba beberapa saat lagi."
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#F4F7FB] text-[#12264A]">
      <header className="border-b border-[#D7E0EC] bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <PassnetEmblem size={32} />
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-heading text-[18px] font-bold text-[#12264A]">
                Passnet
              </span>
              <span className="text-[12px] font-semibold tracking-wide text-[#4E5D73]">
                PT PASS INTERNET INDONESIA
              </span>
            </div>
          </div>

          <a
            href="#kontak-passnet"
            className="inline-flex min-h-11 items-center rounded-[6px] px-3 text-[14px] font-semibold text-[#2155A4] transition-colors hover:bg-[#EBF2FC] hover:text-[#12264A] md:min-h-9"
          >
            Butuh Bantuan?
          </a>
        </div>
      </header>

      <main className="relative flex flex-1 items-center overflow-hidden bg-[#F4F7FB] py-10 sm:py-16">
        <svg
          aria-hidden="true"
          viewBox="0 0 1200 320"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-56 w-full select-none"
        >
          <rect x="0" y="190" width="96" height="130" fill="#E6EEF8" />
          <rect x="110" y="130" width="84" height="190" fill="#DCE6F4" />
          <rect x="210" y="168" width="110" height="152" fill="#E6EEF8" />
          <rect x="336" y="96" width="92" height="224" fill="#DCE6F4" />
          <rect x="444" y="152" width="128" height="168" fill="#E6EEF8" />
          <rect x="590" y="120" width="86" height="200" fill="#DCE6F4" />
          <rect x="694" y="176" width="118" height="144" fill="#E6EEF8" />
          <rect x="830" y="108" width="96" height="212" fill="#DCE6F4" />
          <rect x="944" y="148" width="112" height="172" fill="#E6EEF8" />
          <rect x="1074" y="88" width="126" height="232" fill="#DCE6F4" />
        </svg>

        <div className="relative z-10 mx-auto grid w-full max-w-7xl grid-cols-1 items-center gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:px-8">
          <section className="space-y-4 lg:col-span-7">
            <span className="inline-block rounded-[4px] bg-[#EBF2FC] px-3 py-1 text-[12px] font-semibold uppercase tracking-wide text-[#2155A4]">
              Portal Client Corporate
            </span>

            <h1 className="font-heading text-[24px] font-bold leading-tight text-[#12264A] sm:text-[36px]">
              Pemantauan Traffic MRTG Customer Corporate
            </h1>

            <p className="max-w-xl text-[14px] leading-relaxed text-[#4E5D73]">
              Akses grafik pemakaian bandwidth real-time, rekap laporan SLA
              bulanan resmi, dan layanan tiket dukungan NOC PT PASS INTERNET
              INDONESIA dalam satu portal terintegrasi.
            </p>

            <div className="grid max-w-xl grid-cols-1 gap-3 pt-2 sm:grid-cols-3">
              <div className="rounded-[8px] border border-[#D7E0EC] bg-white p-3">
                <p className="text-[12px] font-semibold text-[#2155A4]">
                  Grafik Cacti
                </p>
                <p className="mt-1 text-[12px] text-[#4E5D73]">
                  24 jam, 7 hari, hingga 30 hari.
                </p>
              </div>
              <div className="rounded-[8px] border border-[#D7E0EC] bg-white p-3">
                <p className="text-[12px] font-semibold text-[#1B6B4F]">
                  Laporan SLA
                </p>
                <p className="mt-1 text-[12px] text-[#4E5D73]">
                  Ekspor CSV dan cetak PDF A4.
                </p>
              </div>
              <div className="rounded-[8px] border border-[#D7E0EC] bg-white p-3">
                <p className="text-[12px] font-semibold text-[#12264A]">
                  Tiket NOC
                </p>
                <p className="mt-1 text-[12px] text-[#4E5D73]">
                  Pelaporan kendala link langsung.
                </p>
              </div>
            </div>

            <div className="pt-1">
              <Link
                href="/admin/login"
                className="inline-flex min-h-11 items-center text-[14px] font-medium text-[#2155A4] hover:text-[#12264A] md:min-h-0"
              >
                Masuk sebagai Admin NOC Passnet
              </Link>
            </div>
          </section>

          <section className="lg:col-span-5">
            <div className="rounded-[8px] border border-[#D7E0EC] bg-white p-6 shadow-[0_1px_3px_rgba(18,38,74,0.08)] sm:p-8">
              <h2 className="font-heading text-[24px] font-bold text-[#12264A]">
                Masuk Portal Customer
              </h2>
              <p className="mt-1 text-[14px] text-[#4E5D73]">
                Gunakan akun Cacti corporate Anda untuk melihat data circuit
                secara Read-Only.
              </p>

              {errorMessage ? (
                <div
                  role="alert"
                  className="mt-4 flex items-start gap-2 rounded-[6px] border border-[#B4232C] bg-[#FDEEEF] p-3 text-[14px] text-[#B4232C]"
                >
                  <AlertCircle
                    className="mt-0.5 h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{errorMessage}</span>
                </div>
              ) : null}

              <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
                <div>
                  <label
                    htmlFor="cacti-username"
                    className="block text-[14px] font-semibold text-[#12264A]"
                  >
                    Username Cacti
                  </label>
                  <input
                    id="cacti-username"
                    name="username"
                    type="text"
                    autoComplete="username"
                    required
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    placeholder="Contoh: pt_nusantara"
                    className="mt-1.5 min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 text-[14px] text-[#12264A] placeholder:text-[#4E5D73] focus:border-[#2155A4] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="cacti-password"
                    className="block text-[14px] font-semibold text-[#12264A]"
                  >
                    Kata Sandi
                  </label>
                  <div className="relative mt-1.5 flex items-center">
                    <input
                      id="cacti-password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="Masukkan kata sandi Cacti"
                      className="min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white py-2 pr-28 pl-3 text-[14px] text-[#12264A] placeholder:text-[#4E5D73] focus:border-[#2155A4] focus:outline-none"
                    />
                    <button
                      type="button"
                      aria-pressed={showPassword}
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-1.5 inline-flex min-h-11 items-center gap-1 rounded-[4px] px-2.5 text-[12px] font-semibold text-[#2155A4] hover:bg-[#EBF2FC] md:min-h-8"
                    >
                      {showPassword ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Sembunyikan</span>
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Tampilkan</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="mt-2 min-h-11 w-full rounded-[6px] bg-[#19376D] px-4 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-[#12264A] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSubmitting ? "Memproses..." : "Masuk ke Portal"}
                </button>
              </form>
            </div>
          </section>
        </div>
      </main>

      <PassnetFooter />
    </div>
  );
}

"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, Eye, EyeOff } from "lucide-react";
import { z } from "zod";
import { PassnetEmblem } from "@/components/layout/PassnetEmblem";
import { PassnetFooter } from "@/components/layout/PassnetFooter";

const adminLoginFormSchema = z.object({
  email: z.string().trim().email("Format email Admin NOC tidak valid."),
  password: z.string().min(1, "Kata sandi wajib diisi."),
});

interface AdminLoginApiResponse {
  ok: boolean;
  error?: {
    code?: string;
    message?: string;
  };
}

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const parsed = adminLoginFormSchema.safeParse({ email, password });
    if (!parsed.success) {
      setErrorMessage(
        parsed.error.issues[0]?.message ??
          "Email dan kata sandi Admin NOC wajib diisi."
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/auth/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });

      const payload = (await response
        .json()
        .catch(() => null)) as AdminLoginApiResponse | null;

      if (!response.ok || !payload?.ok) {
        setErrorMessage(
          payload?.error?.message ??
            "Gagal masuk sebagai Admin NOC. Periksa email dan kata sandi Anda."
        );
        return;
      }

      router.push("/admin");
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
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-heading text-[18px] font-bold text-[#12264A]">
                Passnet
              </span>
              <span className="text-[12px] font-semibold tracking-wide text-[#4E5D73]">
                PT PASS INTERNET INDONESIA
              </span>
              <span className="rounded-[4px] bg-[#EBF2FC] px-2 py-0.5 text-[12px] font-semibold text-[#2155A4]">
                Admin NOC
              </span>
            </div>
          </div>

          <Link
            href="/login"
            className="inline-flex min-h-11 items-center rounded-[6px] px-3 text-[14px] font-semibold text-[#2155A4] transition-colors hover:bg-[#EBF2FC] hover:text-[#12264A] md:min-h-9"
          >
            Login Customer
          </Link>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-12 sm:px-6">
        <div className="w-full max-w-md rounded-[8px] border border-[#D7E0EC] bg-white p-6 shadow-[0_1px_3px_rgba(18,38,74,0.08)] sm:p-8">
          <span className="inline-block rounded-[4px] bg-[#EBF2FC] px-2.5 py-1 text-[12px] font-semibold text-[#2155A4]">
            Akses Internal NOC
          </span>

          <h1 className="mt-3 font-heading text-[24px] font-bold text-[#12264A]">
            Masuk Admin NOC Passnet
          </h1>
          <p className="mt-1 text-[14px] text-[#4E5D73]">
            Kelola customer tersinkron, override threshold link down, laporan
            SLA, dan antrean tiket.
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
                htmlFor="admin-email"
                className="block text-[14px] font-semibold text-[#12264A]"
              >
                Email Admin NOC
              </label>
              <input
                id="admin-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="noc@passnet.id"
                className="mt-1.5 min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 text-[14px] text-[#12264A] placeholder:text-[#4E5D73] focus:border-[#2155A4] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="admin-password"
                className="block text-[14px] font-semibold text-[#12264A]"
              >
                Kata Sandi
              </label>
              <div className="relative mt-1.5 flex items-center">
                <input
                  id="admin-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Masukkan kata sandi Admin NOC"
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
              {isSubmitting ? "Memproses..." : "Masuk Admin NOC"}
            </button>
          </form>
        </div>
      </main>

      <PassnetFooter />
    </div>
  );
}

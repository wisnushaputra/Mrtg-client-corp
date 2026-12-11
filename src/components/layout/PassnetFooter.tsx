export function PassnetFooter() {
  return (
    <footer
      id="kontak-passnet"
      className="border-t border-[#D7E0EC] bg-white text-[#12264A]"
    >
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          <div>
            <p className="font-heading text-[14px] font-bold tracking-wide text-[#12264A]">
              PT PASS INTERNET INDONESIA
            </p>
            <p className="mt-1 text-[12px] text-[#4E5D73]">
              Passnet Corporate MRTG Portal
            </p>
          </div>

          <div className="space-y-2 text-[14px]">
            <div>
              <p className="text-[12px] font-semibold uppercase tracking-wide text-[#4E5D73]">
                Customer Service &amp; Support
              </p>
              <a
                href="tel:+6281324422005"
                className="inline-flex min-h-11 items-center font-mono text-[14px] font-semibold text-[#2155A4] hover:text-[#12264A] md:min-h-0"
              >
                +62 813-2442-2005
              </a>
            </div>
            <div>
              <p className="text-[12px] font-semibold uppercase tracking-wide text-[#4E5D73]">
                WhatsApp Customer Service
              </p>
              <a
                href="https://wa.me/628992244777"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center font-mono text-[14px] font-semibold text-[#2155A4] hover:text-[#12264A] md:min-h-0"
              >
                +62 89 9224 4777
              </a>
            </div>
          </div>

          <div className="text-[14px]">
            <p className="text-[12px] font-semibold uppercase tracking-wide text-[#4E5D73]">
              Office Passnet Bandung
            </p>
            <p className="mt-1 leading-relaxed text-[#4E5D73]">
              Jl Kalijati Indah Barat No 48, Antapani Kulon, Bandung, Jawa Barat
              40291
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
}

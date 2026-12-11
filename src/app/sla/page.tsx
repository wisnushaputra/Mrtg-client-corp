import { redirect } from "next/navigation";
import { PassnetFooter } from "@/components/layout/PassnetFooter";
import { PortalHeader } from "@/components/layout/PortalHeader";
import { SlaWorkbench } from "@/components/sla/SlaWorkbench";
import { requireCustomerSession } from "@/services/auth/session";

export const dynamic = "force-dynamic";

export default async function SlaPage() {
  const auth = await requireCustomerSession();
  if (!auth.ok) {
    redirect("/login");
  }

  const companyName = auth.session.customer?.companyName ?? undefined;
  const cactiUsername = auth.session.customer?.cactiUsername ?? undefined;

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-[#F4F7FB] pb-20 text-[#12264A] md:pb-0">
      <PortalHeader
        mode="customer"
        companyName={companyName}
        cactiUsername={cactiUsername}
        activeTab="sla"
      />
      <SlaWorkbench
        companyName={companyName}
        cactiUsername={cactiUsername}
      />
      <PassnetFooter />
    </div>
  );
}

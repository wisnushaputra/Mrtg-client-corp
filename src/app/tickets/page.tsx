import { redirect } from "next/navigation";
import { PassnetFooter } from "@/components/layout/PassnetFooter";
import { PortalHeader } from "@/components/layout/PortalHeader";
import { TicketsWorkbench } from "@/components/tickets/TicketsWorkbench";
import { requireCustomerSession } from "@/services/auth/session";

export const dynamic = "force-dynamic";

export default async function TicketsPage(props: {
  searchParams: Promise<{ circuitId?: string }>;
}) {
  const auth = await requireCustomerSession();
  if (!auth.ok) {
    redirect("/login");
  }

  const resolvedSearch = await props.searchParams;

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-[#F4F7FB] pb-20 text-[#12264A] md:pb-0">
      <PortalHeader
        mode="customer"
        companyName={auth.session.customer?.companyName ?? undefined}
        cactiUsername={auth.session.customer?.cactiUsername ?? undefined}
        activeTab="tickets"
      />
      <TicketsWorkbench initialCircuitId={resolvedSearch.circuitId} />
      <PassnetFooter />
    </div>
  );
}

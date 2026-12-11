import { redirect } from "next/navigation";
import { AdminWorkbench } from "@/components/admin/AdminWorkbench";
import { parseAdminTab } from "@/components/admin/types";
import { PassnetFooter } from "@/components/layout/PassnetFooter";
import { PortalHeader } from "@/components/layout/PortalHeader";
import { requireAdminSession } from "@/services/auth/session";

export const dynamic = "force-dynamic";

export default async function AdminPage(props: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    redirect("/admin/login");
  }

  const resolvedSearchParams = await props.searchParams;
  const initialTab = parseAdminTab(resolvedSearchParams.tab);

  const adminName = auth.session.adminUser?.name ?? undefined;
  const adminEmail = auth.session.adminUser?.email ?? undefined;

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-[#F4F7FB] pb-20 text-[#12264A] md:pb-0">
      <PortalHeader
        mode="admin"
        adminName={adminName}
        adminEmail={adminEmail}
      />
      <AdminWorkbench initialTab={initialTab} />
      <PassnetFooter />
    </div>
  );
}

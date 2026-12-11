import { redirect } from "next/navigation";
import {
  requireAdminSession,
  requireCustomerSession,
} from "@/services/auth/session";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const customerAuth = await requireCustomerSession();
  if (customerAuth.ok) {
    redirect("/monitoring");
  }

  const adminAuth = await requireAdminSession();
  if (adminAuth.ok) {
    redirect("/admin");
  }

  redirect("/login");
}

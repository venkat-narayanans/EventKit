import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminClient } from "@/components/admin/AdminClient";

export const metadata: Metadata = {
  title: "Admin",
  robots: { index: false, follow: false },
};

/** These pages hold no data. Everything comes from /api/admin, which checks each request. */
export default function AdminLayout() {
  return (
    <Suspense>
      <AdminClient />
    </Suspense>
  );
}

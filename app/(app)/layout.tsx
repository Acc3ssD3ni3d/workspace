import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import Shell from "@/components/Shell";
import { connectDB } from "@/lib/db";
import { User } from "@/lib/models";
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const s = await getSession(); if (!s) redirect("/login");
  // Use the current name from the database (an admin or the user may have changed it).
  let name = s.name;
  try {
    await connectDB();
    const u: any = await User.findById(s.sub).select("name").lean();
    if (u?.name) name = u.name;
  } catch {}
  return <Shell user={{ name, role: s.role }}>{children}</Shell>;
}

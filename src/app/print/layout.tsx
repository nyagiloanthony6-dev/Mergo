import { requireProfile } from "@/lib/auth";

export default async function PrintLayout({ children }: { children: React.ReactNode }) {
  await requireProfile();
  return (
    <div className="min-h-screen bg-white">
      <div className="mx-auto max-w-[1100px] p-8 text-[13px] print:p-0">{children}</div>
    </div>
  );
}

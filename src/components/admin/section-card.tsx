import type { ReactNode } from "react";

export function SectionCard({
  title,
  subtitle,
  icon,
  children,
  action,
}: {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-[#E8E1D5] bg-white p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-serif text-base font-bold text-[#2C2A26]">
            {icon}
            {title}
          </h2>
          {subtitle ? <p className="mt-1 text-xs leading-relaxed text-[#8A8378]">{subtitle}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

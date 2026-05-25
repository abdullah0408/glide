import { cn } from "@/lib/utils";

export function Th({
  children,
  align,
}: {
  children: React.ReactNode;
  align?: "right";
}) {
  return (
    <th
      className={cn(
        "px-4 py-2 text-[10px] font-medium uppercase tracking-[0.15em] text-muted-foreground",
        align === "right" && "text-right",
      )}
    >
      {children}
    </th>
  );
}

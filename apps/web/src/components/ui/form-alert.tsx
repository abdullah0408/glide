import { Warning } from "@phosphor-icons/react";

export function FormAlert({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
    >
      <Warning size={14} weight="fill" className="mt-px shrink-0" />
      <span className="leading-relaxed">{message}</span>
    </div>
  );
}

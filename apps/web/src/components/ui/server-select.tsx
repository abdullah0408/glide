import type { ServerNode } from "@glide/shared";

export function ServerSelect({
  label,
  nodes,
  onChange,
  value,
}: {
  label: string;
  nodes: ServerNode[];
  onChange: (value: string) => void;
  value: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <label className="text-sm font-medium leading-none text-foreground">
        {label}
      </label>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-xs focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30"
      >
        <option value="">Workspace default</option>
        {nodes.map((node) => (
          <option key={node.id} value={node.id}>
            {node.name} {node.status === "online" ? "" : `(${node.status})`}
          </option>
        ))}
      </select>
    </div>
  );
}

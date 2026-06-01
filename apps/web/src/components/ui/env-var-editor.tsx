import {
  Copy,
  Eye,
  EyeSlash,
  Plus,
  Trash,
} from "@phosphor-icons/react";
import { useMemo, useState } from "react";

type EnvPreset = {
  label: string;
  value: string;
};

type EnvRow = {
  key: string;
  value: string;
};

export function EnvVarEditor({
  id,
  onChange,
  presets = [],
  readOnly = false,
  value,
}: {
  id: string;
  onChange?: (value: string) => void;
  presets?: EnvPreset[];
  readOnly?: boolean;
  value: string;
}) {
  const [secretOverrides, setSecretOverrides] = useState<Record<number, boolean>>(
    {},
  );
  const [visibleRows, setVisibleRows] = useState<Record<number, boolean>>({});
  const rows = useMemo(() => parseEnvRows(value), [value]);
  const editableRows = rows.length > 0 ? rows : [{ key: "", value: "" }];

  function emit(nextRows: EnvRow[]) {
    onChange?.(serializeEnvRows(nextRows));
  }

  function updateRow(index: number, patch: Partial<EnvRow>) {
    emit(
      editableRows.map((row, rowIndex) =>
        rowIndex === index ? { ...row, ...patch } : row,
      ),
    );
  }

  function removeRow(index: number) {
    emit(editableRows.filter((_, rowIndex) => rowIndex !== index));
  }

  function addRow() {
    emit([...editableRows, { key: "", value: "" }]);
  }

  function copyPreset(nextValue: string) {
    onChange?.(nextValue);
    setSecretOverrides({});
    setVisibleRows({});
  }

  return (
    <section id={id} className="rounded-md border border-border bg-background">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-3 py-3">
        <div>
          <h3 className="text-xs font-semibold text-foreground">
            Environment variables
          </h3>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Changed env vars require a redeploy.
          </p>
        </div>
        {!readOnly ? (
          <div className="flex flex-wrap items-center gap-2">
            {presets.length > 0 ? (
              <label className="inline-flex h-8 items-center gap-2 rounded-md border border-border bg-background px-2 text-[11px] text-muted-foreground">
                <Copy size={12} />
                <select
                  value=""
                  onChange={(event) => copyPreset(event.target.value)}
                  className="bg-transparent text-[11px] text-foreground outline-none"
                  aria-label="Copy existing environment variables"
                >
                  <option value="" disabled>
                    Copy env set
                  </option>
                  {presets.map((preset) => (
                    <option key={preset.label} value={preset.value}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <button
              type="button"
              onClick={addRow}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-secondary"
            >
              <Plus size={12} />
              Add row
            </button>
          </div>
        ) : null}
      </header>

      <div className="overflow-x-auto">
        <div className="min-w-[620px]">
          <div className="grid grid-cols-[1fr_1fr_92px_80px] border-b border-border px-3 py-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            <span>Key</span>
            <span>Value</span>
            <span>Secret</span>
            <span className="text-right">Actions</span>
          </div>
          {editableRows.map((row, index) => {
            const isSecret =
              secretOverrides[index] ?? looksLikeSecretKey(row.key);
            const isVisible = visibleRows[index] ?? false;

            return (
              <div
                key={`${index}-${row.key}`}
                className="grid grid-cols-[1fr_1fr_92px_80px] items-center gap-2 border-b border-border px-3 py-2 last:border-b-0"
              >
                <input
                  type="text"
                  value={row.key}
                  onChange={(event) =>
                    updateRow(index, { key: event.target.value })
                  }
                  readOnly={readOnly}
                  placeholder="KEY"
                  className="h-8 rounded-md border border-input bg-background px-2 font-mono text-xs text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30 read-only:cursor-default read-only:border-transparent read-only:bg-transparent read-only:px-0"
                />
                <input
                  type={isSecret && !isVisible ? "password" : "text"}
                  value={row.value}
                  onChange={(event) =>
                    updateRow(index, { value: event.target.value })
                  }
                  readOnly={readOnly}
                  placeholder="value"
                  className="h-8 rounded-md border border-input bg-background px-2 font-mono text-xs text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30 read-only:cursor-default read-only:border-transparent read-only:bg-transparent read-only:px-0"
                />
                <label className="inline-flex items-center gap-2 text-[11px] text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={isSecret}
                    disabled={readOnly}
                    onChange={(event) =>
                      setSecretOverrides((current) => ({
                        ...current,
                        [index]: event.target.checked,
                      }))
                    }
                  />
                  Secret
                </label>
                <div className="flex justify-end gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setVisibleRows((current) => ({
                        ...current,
                        [index]: !isVisible,
                      }))
                    }
                    className="flex size-7 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                    aria-label={isVisible ? "Mask value" : "Reveal value"}
                  >
                    {isVisible ? <EyeSlash size={13} /> : <Eye size={13} />}
                  </button>
                  {!readOnly ? (
                    <button
                      type="button"
                      onClick={() => removeRow(index)}
                      className="flex size-7 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                      aria-label="Remove environment variable"
                    >
                      <Trash size={13} />
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function parseEnvRows(value: string): EnvRow[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const separatorIndex = line.indexOf("=");

      if (separatorIndex === -1) {
        return { key: line, value: "" };
      }

      return {
        key: line.slice(0, separatorIndex),
        value: line.slice(separatorIndex + 1),
      };
    });
}

function serializeEnvRows(rows: EnvRow[]): string {
  return rows
    .filter((row) => row.key.trim())
    .map((row) => `${row.key.trim()}=${row.value}`)
    .join("\n");
}

function looksLikeSecretKey(key: string): boolean {
  return /SECRET|TOKEN|PASSWORD|PASS|PRIVATE|KEY|CREDENTIAL/i.test(key);
}

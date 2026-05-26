import { forwardRef, type InputHTMLAttributes } from "react";

import { cn } from "@/lib/utils";

type FormFieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: string;
};

export const FormField = forwardRef<HTMLInputElement, FormFieldProps>(
  function FormField({ label, hint, className, id, ...props }, ref) {
    const fieldId =
      id ?? `field-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;

    return (
      <div className="flex flex-col gap-2">
        <label
          htmlFor={fieldId}
          className="text-sm font-medium leading-none text-foreground"
        >
          {label}
        </label>
        <input
          id={fieldId}
          ref={ref}
          className={cn(
            "h-9 rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-60",
            className,
          )}
          {...props}
        />
        {hint ? (
          <p className="text-xs text-muted-foreground">{hint}</p>
        ) : null}
      </div>
    );
  },
);

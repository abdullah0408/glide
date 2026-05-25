type PageHeadingProps = {
  eyebrow: string;
  title: string;
  description?: string;
  endpoint?: string;
  action?: React.ReactNode;
};

export function PageHeading({
  eyebrow,
  title,
  description,
  endpoint,
  action,
}: PageHeadingProps) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
      <div>
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
          {eyebrow}
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">{title}</h1>
        {description ? (
          <p className="mt-2 max-w-xl text-sm text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      <div className="flex items-center gap-3">
        {endpoint ? (
          <span className="hidden items-center gap-2 font-mono text-xs text-muted-foreground md:inline-flex">
            <span className="relative flex h-2 w-2">
              <span className="absolute inset-0 animate-ping rounded-full bg-chart-2 opacity-75" />
              <span className="relative h-2 w-2 rounded-full bg-chart-2" />
            </span>
            {endpoint}
          </span>
        ) : null}
        {action}
      </div>
    </div>
  );
}

import { Link } from "react-router";

import { PageHeading } from "@/components/ui/page-heading";

export function NotFoundPage() {
  return (
    <>
      <PageHeading
        eyebrow="404"
        title="Lost in transit"
        description="The route you tried to reach isn't part of this console."
      />

      <section className="rounded-md border border-border bg-background p-8 text-center">
        <p className="font-mono text-xs text-muted-foreground">
          Try the{" "}
          <Link
            to="/dashboard"
            className="text-foreground underline-offset-4 hover:underline"
          >
            overview
          </Link>{" "}
          instead.
        </p>
      </section>
    </>
  );
}

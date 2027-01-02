import type { ImportDiagnostic } from "@/modules/sources/domain/import-diagnostic";

/** Human guidance leads; machine codes and the original message remain available for investigation. */
export function ImportDiagnosticMessage({ diagnostic }: { diagnostic: ImportDiagnostic }) {
  const { frontmatterTitle, h1 } = diagnostic.details ?? {};
  const conflict = diagnostic.code === "TITLE_CONFLICT" && typeof frontmatterTitle === "string" && typeof h1 === "string";
  return <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
    <p>{conflict ? <>The list uses “<bdi>{frontmatterTitle}</bdi>”. The document keeps the heading “<bdi>{h1}</bdi>”.</> : diagnostic.message}</p>
    <details className="text-caption text-kh-text-muted">
      <summary className="cursor-pointer rounded-md kh-focus-ring">Technical details</summary>
      <code className="break-all">{diagnostic.code}</code>
      {conflict ? <p>{diagnostic.message}</p> : null}
      {diagnostic.details ? <pre className="overflow-auto whitespace-pre-wrap break-words">{JSON.stringify(diagnostic.details, null, 2)}</pre> : null}
    </details>
  </div>;
}

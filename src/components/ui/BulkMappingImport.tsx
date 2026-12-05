"use client";

import { useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileUp,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import {
  BulkMappingCsvError,
  parseCsv,
  planBulkMapping,
  type BulkMappingItem,
  type BulkMappingPlan,
} from "@/lib/bulkMappingCsv";

interface BulkMappingImportProps {
  /** Singular, capitalised: "Team", "Sport". */
  labelName: string;
  /** CSV header of the label column: "team", "sport". */
  labelColumn: string;
  /** CSV header of the ID column: "pageId", "profileId". */
  idColumn: string;
  items: BulkMappingItem[];
  knownLabels?: string[];
  linkSameName?: boolean;
  onDownloadTemplate: () => void;
  onApply: (updates: { id: number; label: string | null }[]) => Promise<unknown>;
  /** "md" matches the page-level toolbar buttons; "sm" the table-header ones. */
  size?: "sm" | "md";
}

type Step =
  | { kind: "pick"; error?: string }
  | { kind: "preview"; fileName: string; plan: BulkMappingPlan }
  | { kind: "done"; updated: number; skipped: number };

const MAX_FILE_BYTES = 2 * 1024 * 1024;

export function BulkMappingImport({ size = "sm", ...props }: BulkMappingImportProps) {
  const [open, setOpen] = useState(false);
  const sizing =
    size === "md"
      ? "gap-2 px-3 py-2 text-sm text-gray-700"
      : "gap-1.5 px-2.5 py-1.5 text-xs text-gray-600";

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        disabled={props.items.length === 0}
        title={`Assign ${props.labelName.toLowerCase()}s to many pages from a CSV`}
        className={`inline-flex items-center rounded-lg border border-gray-300 bg-white font-medium hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700 transition-colors whitespace-nowrap ${sizing}`}
      >
        <Upload size={size === "md" ? 16 : 14} />
        Bulk import
      </button>
      {open && <BulkMappingDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function BulkMappingDialog({
  labelName,
  labelColumn,
  idColumn,
  items,
  knownLabels,
  linkSameName,
  onDownloadTemplate,
  onApply,
  onClose,
}: BulkMappingImportProps & { onClose: () => void }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>({ kind: "pick" });
  const [dragging, setDragging] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const label = labelName.toLowerCase();

  const readFile = async (file: File) => {
    setApplyError(null);
    if (/\.xlsx?$/i.test(file.name)) {
      setStep({ kind: "pick", error: "That's an Excel workbook. Save it as CSV (File → Save As → CSV) and upload that." });
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setStep({ kind: "pick", error: "That file is over 2 MB, too big for a mapping sheet." });
      return;
    }
    try {
      const plan = planBulkMapping(parseCsv(await file.text()), items, {
        labelColumn,
        idColumn,
        knownLabels,
        linkSameName,
      });
      setStep({ kind: "preview", fileName: file.name, plan });
    } catch (err) {
      setStep({
        kind: "pick",
        error: err instanceof BulkMappingCsvError ? err.message : "Couldn't read that file as CSV.",
      });
    }
  };

  const apply = async () => {
    if (step.kind !== "preview") return;
    setApplying(true);
    setApplyError(null);
    try {
      await onApply(step.plan.changes.map((c) => ({ id: c.id, label: c.to })));
      setStep({ kind: "done", updated: step.plan.changes.length, skipped: step.plan.problems.length });
    } catch (err) {
      const e = err as { response?: { data?: { message?: string } }; message?: string };
      setApplyError(e.response?.data?.message || e.message || "Saving failed. Nothing was changed.");
    } finally {
      setApplying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !applying) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[85vh] bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-700 flex flex-col overflow-hidden">
        <div className="flex items-start justify-between px-6 py-4 border-b border-gray-100 dark:border-gray-800">
          <div>
            <h2 className="text-base font-bold text-gray-900 dark:text-white">Bulk {label} mapping</h2>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Assign a {label} to many pages at once from a CSV.
            </p>
          </div>
          <button
            onClick={onClose}
            disabled={applying}
            className="p-2 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 dark:hover:text-gray-200 dark:hover:bg-gray-800 transition-colors disabled:opacity-40"
          >
            <X size={18} />
          </button>
        </div>

        <input
          ref={fileInput}
          type="file"
          accept=".csv,.tsv,.txt,text/csv"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) readFile(file);
          }}
        />

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {step.kind === "pick" && (
            <>
              <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/60 dark:bg-gray-800/40 p-4 text-xs text-gray-600 dark:text-gray-300 space-y-2">
                <p>
                  The first row needs the headers <Code>pageName</Code> (or <Code>{idColumn}</Code>) and{" "}
                  <Code>{labelColumn}</Code>. Other columns are ignored.
                </p>
                <ul className="list-disc pl-4 space-y-1 text-gray-500 dark:text-gray-400">
                  <li>Pages are matched by {idColumn} first, then by name. Capitalisation doesn&apos;t matter.</li>
                  <li>
                    A blank {labelColumn} leaves that page as it is. Write <Code>Unassigned</Code> to clear it.
                  </li>
                  <li>Pages not in the file aren&apos;t touched.</li>
                  <li>Nothing is saved until you review the changes and click Apply.</li>
                </ul>
                <div className="pt-1 flex flex-wrap items-center gap-2">
                  <span className="text-gray-500 dark:text-gray-400">
                    Easiest: download the current mappings, fill in the {labelColumn} column, upload it back.
                  </span>
                  <button
                    onClick={onDownloadTemplate}
                    className="inline-flex items-center gap-1 rounded-md border border-gray-300 bg-white px-2 py-1 text-[11px] font-medium text-gray-600 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700"
                  >
                    <Download size={12} />
                    Current mappings
                  </button>
                </div>
              </div>

              <button
                onClick={() => fileInput.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) readFile(file);
                }}
                className={`w-full rounded-xl border-2 border-dashed px-4 py-8 flex flex-col items-center gap-2 transition-colors ${
                  dragging
                    ? "border-indigo-400 bg-indigo-50 dark:bg-indigo-500/10"
                    : "border-gray-300 hover:border-indigo-300 hover:bg-gray-50 dark:border-gray-600 dark:hover:border-indigo-700 dark:hover:bg-gray-800/40"
                }`}
              >
                <FileUp size={22} className="text-indigo-500" />
                <span className="text-sm font-medium text-gray-700 dark:text-gray-200">Choose a CSV file</span>
                <span className="text-[11px] text-gray-400">or drop it here</span>
              </button>

              {step.error && <ErrorNote>{step.error}</ErrorNote>}
            </>
          )}

          {step.kind === "preview" && (
            <Preview
              plan={step.plan}
              fileName={step.fileName}
              label={label}
              onChooseAnother={() => fileInput.current?.click()}
            />
          )}

          {step.kind === "done" && (
            <div className="flex flex-col items-center text-center gap-2 py-6">
              <CheckCircle2 size={32} className="text-emerald-500" />
              <p className="text-sm font-semibold text-gray-900 dark:text-white">
                Updated {step.updated} page{step.updated === 1 ? "" : "s"}.
              </p>
              {step.skipped > 0 && (
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {step.skipped} row{step.skipped === 1 ? " was" : "s were"} skipped and left unchanged.
                </p>
              )}
            </div>
          )}

          {applyError && <ErrorNote>{applyError}</ErrorNote>}
        </div>

        <div className="flex items-center justify-end gap-2 px-6 py-3 border-t border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-900">
          {step.kind === "done" ? (
            <button
              onClick={onClose}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              Done
            </button>
          ) : (
            <>
              <button
                onClick={onClose}
                disabled={applying}
                className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-40 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700"
              >
                Cancel
              </button>
              {step.kind === "preview" && (
                <button
                  onClick={apply}
                  disabled={applying || step.plan.changes.length === 0}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {applying && <Loader2 size={14} className="animate-spin" />}
                  {applying
                    ? "Applying..."
                    : `Apply ${step.plan.changes.length} change${step.plan.changes.length === 1 ? "" : "s"}`}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Preview({
  plan,
  fileName,
  label,
  onChooseAnother,
}: {
  plan: BulkMappingPlan;
  fileName: string;
  label: string;
  onChooseAnother: () => void;
}) {
  return (
    <>
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className="truncate text-gray-500 dark:text-gray-400">
          <span className="font-medium text-gray-700 dark:text-gray-200">{fileName}</span> · {plan.dataRows} row
          {plan.dataRows === 1 ? "" : "s"}
        </span>
        <button
          onClick={onChooseAnother}
          className="shrink-0 font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
        >
          Choose another file
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        <Stat value={plan.changes.length} text="to update" tone="indigo" />
        <Stat value={plan.unchanged} text="already right" tone="gray" />
        <Stat value={plan.problems.length} text="skipped" tone={plan.problems.length ? "amber" : "gray"} />
        {plan.blank > 0 && <Stat value={plan.blank} text={`blank ${label}`} tone="gray" />}
      </div>

      {plan.newLabels.length > 0 && (
        <p className="text-xs text-gray-600 dark:text-gray-300">
          New {label}
          {plan.newLabels.length === 1 ? "" : "s"} that will be created:{" "}
          <span className="font-medium text-indigo-600 dark:text-indigo-400">{plan.newLabels.join(", ")}</span>
        </p>
      )}

      {plan.changes.length > 0 ? (
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
          <div className="max-h-72 overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-gray-50 dark:bg-gray-800">
                <tr className="text-left text-[10px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                  <th className="px-3 py-2">Page</th>
                  <th className="px-3 py-2">Current</th>
                  <th className="px-1 py-2" />
                  <th className="px-3 py-2">New</th>
                </tr>
              </thead>
              <tbody>
                {plan.changes.map((c) => (
                  <tr key={c.id} className="border-t border-gray-100 dark:border-gray-800">
                    <td className="px-3 py-1.5">
                      <div className="font-medium text-gray-900 dark:text-white">{c.pageName}</div>
                      <div className="font-mono text-[10px] text-gray-400 dark:text-gray-500">{c.externalId}</div>
                    </td>
                    <td className="px-3 py-1.5 text-gray-500 dark:text-gray-400">
                      <LabelText value={c.from} />
                    </td>
                    <td className="px-1 py-1.5 text-gray-300 dark:text-gray-600">
                      <ArrowRight size={12} />
                    </td>
                    <td className="px-3 py-1.5 font-medium text-indigo-700 dark:text-indigo-400">
                      <LabelText value={c.to} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <p className="rounded-xl border border-gray-200 dark:border-gray-700 px-4 py-6 text-center text-xs text-gray-500 dark:text-gray-400">
          Nothing to update. Every page the file matched already has that {label}.
        </p>
      )}

      {plan.problems.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/40 dark:border-amber-800/50 dark:bg-amber-900/10">
          <p className="px-4 pt-3 pb-1 text-xs font-semibold text-amber-800 dark:text-amber-300">
            Skipped rows, left unchanged ({plan.problems.length})
          </p>
          <ul className="max-h-40 overflow-y-auto px-4 pb-3 space-y-1">
            {plan.problems.map((p) => (
              <li key={p.row} className="text-[11px] text-amber-800/90 dark:text-amber-300/80">
                <span className="font-mono text-amber-600 dark:text-amber-500">Row {p.row}</span>{" "}
                <span className="font-medium">{p.page}</span> · {p.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

function Stat({ value, text, tone }: { value: number; text: string; tone: "indigo" | "gray" | "amber" }) {
  const tones = {
    indigo: "border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-500/10 dark:text-indigo-400",
    gray: "border-gray-200 bg-gray-50 text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300",
    amber: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-500/10 dark:text-amber-400",
  };
  return (
    <span className={`inline-flex items-baseline gap-1 rounded-lg border px-2.5 py-1 text-xs ${tones[tone]}`}>
      <span className="font-bold tabular-nums">{value}</span>
      {text}
    </span>
  );
}

function LabelText({ value }: { value: string | null }) {
  return value ? <>{value}</> : <span className="italic opacity-70">Unassigned</span>;
}

function Code({ children }: { children: ReactNode }) {
  return (
    <code className="rounded bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 px-1 py-px font-mono text-[11px] text-gray-800 dark:text-gray-200">
      {children}
    </code>
  );
}

function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-700 dark:border-red-800/50 dark:bg-red-900/20 dark:text-red-400">
      <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
      <span>{children}</span>
    </div>
  );
}

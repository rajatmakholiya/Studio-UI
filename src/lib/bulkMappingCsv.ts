/**
 * Bulk page → label mapping (team on Revenue, sport on Reports) from a CSV.
 *
 * Everything is resolved here, in the browser, against the mappings already
 * loaded, so the preview the user approves is exactly the list of IDs the
 * server is sent. The server only applies it.
 */

export interface BulkMappingItem {
  id: number;
  /** Meta Page ID on Revenue, social profile ID on Reports. */
  externalId: string;
  pageName: string;
  /** Current label; null when unassigned. */
  label: string | null;
}

export interface BulkMappingChange {
  id: number;
  externalId: string;
  pageName: string;
  from: string | null;
  to: string | null;
  row: number;
}

export interface BulkMappingProblem {
  row: number;
  page: string;
  reason: string;
}

export interface BulkMappingPlan {
  changes: BulkMappingChange[];
  unchanged: number;
  blank: number;
  problems: BulkMappingProblem[];
  newLabels: string[];
  dataRows: number;
}

export interface BulkMappingOptions {
  /** Header of the label column, e.g. "team". */
  labelColumn: string;
  /** Header of the ID column shown in instructions, e.g. "pageId". */
  idColumn: string;
  /** Labels that exist but may not be on any page yet. */
  knownLabels?: string[];
  /**
   * Same-named rows always share a label (Revenue cascades a team edit to
   * every row with the page's name), so the preview has to show them too.
   */
  linkSameName?: boolean;
}

/** Raised for a file that can't be read as a mapping CSV at all. */
export class BulkMappingCsvError extends Error {}

const ID_HEADERS = ["pageid", "profileid"];
const NAME_HEADERS = ["pagename", "page", "name", "profilename", "account"];
const CLEAR_LABEL = /^unassigned$/i;

function pickDelimiter(firstLine: string): string {
  const counts = { ",": 0, ";": 0, "\t": 0 } as Record<string, number>;
  let inQuotes = false;
  for (const c of firstLine) {
    if (c === '"') inQuotes = !inQuotes;
    else if (!inQuotes && c in counts) counts[c]++;
  }
  // Excel in comma-decimal locales saves CSV with semicolons.
  const [best, count] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return count > 0 ? best : ",";
}

/** RFC 4180 records. A quoted cell may span lines, so a record is a spreadsheet row, not a text line. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const delimiter = pickDelimiter(src.split(/\r?\n/, 1)[0] ?? "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c !== '"') field += c;
      else if (src[i + 1] === '"') {
        field += '"';
        i++;
      } else inQuotes = false;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === delimiter) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += c;
    }
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const headerKey = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");
const nameKey = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
const looseKey = (s: string) => s.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g, "");
const tidy = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** Undo the tricks people use to stop Excel reformatting an ID: '123 and ="123". */
function cleanId(raw: string | undefined): string {
  const v = tidy(raw);
  const formula = /^="(.*)"$/.exec(v);
  return (formula ? formula[1] : v.replace(/^'/, "")).trim();
}

const looksLikeExcelNumber = (v: string) => /^\d+(\.\d+)?e\+\d+$/i.test(v);

function groupBy<T>(items: T[], key: (t: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    if (!k) continue;
    out.set(k, [...(out.get(k) ?? []), item]);
  }
  return out;
}

export function planBulkMapping(
  rows: string[][],
  items: BulkMappingItem[],
  { labelColumn, idColumn, knownLabels = [], linkSameName = false }: BulkMappingOptions,
): BulkMappingPlan {
  const headerIdx = rows.findIndex((r) => r.some((c) => c.trim()));
  if (headerIdx < 0) throw new BulkMappingCsvError("The file is empty.");

  const header = rows[headerIdx].map(headerKey);
  const labelCol = header.indexOf(headerKey(labelColumn));
  const idCol = header.findIndex((h) => ID_HEADERS.includes(h));
  const nameCol = header.findIndex((h) => NAME_HEADERS.includes(h));
  if (labelCol < 0 || (idCol < 0 && nameCol < 0)) {
    throw new BulkMappingCsvError(
      `Couldn't find the columns. The first row needs the headers pageName (or ${idColumn}) and ${labelColumn}.`,
    );
  }

  const byId = new Map(items.map((i) => [i.externalId.trim(), i]));
  const byName = groupBy(items, (i) => nameKey(i.pageName));
  const byLoose = groupBy(items, (i) => looseKey(i.pageName));
  const byExactName = groupBy(items, (i) => i.pageName);

  const existingLabels = new Map<string, string>();
  for (const l of [...knownLabels, ...items.map((i) => i.label)]) {
    if (l && !existingLabels.has(l.toLowerCase())) existingLabels.set(l.toLowerCase(), l);
  }
  // A new label's first spelling in the file wins, so "nfl" on row 9 joins "NFL" from row 3.
  const labels = new Map(existingLabels);
  const canonical = (raw: string) => {
    const k = raw.toLowerCase();
    if (!labels.has(k)) labels.set(k, raw);
    return labels.get(k)!;
  };

  const assigned = new Map<number, { label: string | null; row: number }>();
  const plan: BulkMappingPlan = {
    changes: [],
    unchanged: 0,
    blank: 0,
    problems: [],
    newLabels: [],
    dataRows: 0,
  };

  for (let r = headerIdx + 1; r < rows.length; r++) {
    const cells = rows[r];
    if (!cells.some((c) => c.trim())) continue;
    plan.dataRows++;

    const rowNo = r + 1;
    const rawId = idCol >= 0 ? cleanId(cells[idCol]) : "";
    const rawName = nameCol >= 0 ? tidy(cells[nameCol]) : "";
    const page = rawName || rawId || "(no page)";
    const rawLabel = tidy(cells[labelCol]);
    if (!rawLabel) {
      plan.blank++;
      continue;
    }

    // ID first: names get renamed and duplicated, IDs don't. An ID that
    // doesn't match falls through to the name, which covers IDs Excel mangled.
    let matched: BulkMappingItem[] = [];
    let reason = "";
    const idHit = rawId ? byId.get(rawId) : undefined;
    if (idHit) {
      matched = [idHit];
    } else if (rawName) {
      matched = byName.get(nameKey(rawName)) ?? [];
      if (!matched.length) {
        const loose = byLoose.get(looseKey(rawName)) ?? [];
        const names = [...new Set(loose.map((i) => i.pageName))];
        if (names.length === 1) matched = loose;
        else if (names.length > 1)
          reason = `Close to several pages (${names.slice(0, 3).join(", ")}). Use the exact name or the ${idColumn}`;
      }
    }

    if (!matched.length) {
      if (!reason) {
        if (!rawId && !rawName) reason = `No pageName or ${idColumn} on this row`;
        else if (looksLikeExcelNumber(rawId))
          reason = rawName
            ? `Excel turned the ${idColumn} into ${rawId}, and no page has this name`
            : `Excel turned the ${idColumn} into ${rawId}. Add the page name, or format the ID column as Text`;
        else reason = `No page with this ${rawName ? "name" : idColumn}`;
      }
      plan.problems.push({ row: rowNo, page, reason });
      continue;
    }

    const label = CLEAR_LABEL.test(rawLabel) ? null : canonical(rawLabel);
    const targets = [
      ...new Map(
        matched
          .flatMap((i) => (linkSameName ? byExactName.get(i.pageName) ?? [i] : [i]))
          .map((i) => [i.id, i]),
      ).values(),
    ];

    const clash = targets
      .map((t) => assigned.get(t.id))
      .find((a) => a && a.label !== label);
    if (clash) {
      plan.problems.push({
        row: rowNo,
        page,
        reason: `Row ${clash.row} already sets this page to ${clash.label ?? "Unassigned"}`,
      });
      continue;
    }

    for (const t of targets) {
      if (assigned.has(t.id)) continue;
      assigned.set(t.id, { label, row: rowNo });
      if (t.label === label) plan.unchanged++;
      else
        plan.changes.push({
          id: t.id,
          externalId: t.externalId,
          pageName: t.pageName,
          from: t.label,
          to: label,
          row: rowNo,
        });
    }
  }

  plan.newLabels = [
    ...new Set(
      plan.changes
        .map((c) => c.to)
        .filter((l): l is string => !!l && !existingLabels.has(l.toLowerCase())),
    ),
  ];
  return plan;
}

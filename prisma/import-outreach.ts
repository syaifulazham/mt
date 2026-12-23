/**
 * Load the "OUTREACH" sheet of LIST OUTREACH 2026.xlsx into the outreaches table.
 *
 *   npx tsx prisma/import-outreach.ts [--file <xlsx>] [--dry-run] [--no-geocode] [--emit-sql <out.sql>]
 *
 * Re-runnable. Each sheet row gets an importKey from its programme name, location
 * and occurrence number (the NO column repeats and TARIKH changes from "TBC" to a
 * date, so neither identifies a row). A re-run updates the sheet columns of rows
 * already imported and never touches address, postcode, coordinates or notes,
 * which are edited in the app.
 *
 * Geocoding: physical rows without coordinates are looked up once per distinct
 * location with the same AI helper as the form (logged to ai_usage_logs as
 * "outreach-location", actor SYSTEM). Online rows ("Atas Talian") are skipped.
 *
 * --dry-run     reads the sheet and the database, writes nothing, calls no AI.
 * --emit-sql    writes idempotent SQL for another database instead of importing:
 *               rows as they stand in THIS database (so coordinates found here are
 *               carried over without new AI calls), upserted on importKey; existing
 *               coordinates/address there are kept. Writes nothing to this database.
 */
import { createHash } from "crypto";
import { writeFileSync } from "fs";
import os from "os";
import path from "path";
import * as XLSX from "xlsx";
import { PrismaClient, type OutreachMode, type OutreachStatus } from "@prisma/client";

try { process.loadEnvFile(path.join(__dirname, "..", ".env")); } catch { /* env already set */ }

const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const opt = (f: string) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };
const FILE = opt("--file") ?? path.join(os.homedir(), "Downloads", "LIST OUTREACH 2026.xlsx");
const DRY = flag("--dry-run");
const EMIT = opt("--emit-sql");
const GEOCODE = !flag("--no-geocode") && !DRY && !EMIT;

const db = new PrismaClient();

// ── sheet → rows ────────────────────────────────────────────────────────────

const clean = (v: unknown) => (v == null ? null : String(v).replace(/\s+/g, " ").trim() || null);
const int = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null);

const MODE: Record<string, OutreachMode> = { FIZIKAL: "PHYSICAL", PHYSICAL: "PHYSICAL", ONLINE: "ONLINE", HIBRID: "HYBRID", HYBRID: "HYBRID" };
const STATUS: Record<string, OutreachStatus> = {
  COMPLETED: "COMPLETED", CONFIRM: "CONFIRMED", CONFIRMED: "CONFIRMED", "IN DISCUSSION": "IN_DISCUSSION", CANCELLED: "CANCELLED", BATAL: "CANCELLED",
};
const STATE_ALIAS: Record<string, string> = { "N. Sembilan": "Negeri Sembilan", "N.Sembilan": "Negeri Sembilan", "Penang": "Pulau Pinang", "KL": "Kuala Lumpur" };

/** Excel serial (days since 1899-12-30, Malaysia wall time) → instant. */
const fromSerial = (s: number) => new Date(Math.round((s - 25569) * 86_400_000) - 8 * 3_600_000);
const myDate = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d) - 8 * 3_600_000);

/** TARIKH: a serial, "24/6/2026", "24-27/6/2026", "2/7/ 2026", or "TBC". */
function parseDate(v: unknown): { text: string | null; start: Date | null; end: Date | null } {
  if (typeof v === "number") return { text: null, start: fromSerial(v), end: null };
  const text = clean(v);
  if (!text) return { text: null, start: null, end: null };
  const m = text.replace(/\s/g, "").match(/^(\d{1,2})(?:-(\d{1,2}))?\/(\d{1,2})\/(\d{4})$/);
  if (!m) return { text, start: null, end: null };
  const [d1, mo, y] = [Number(m[1]), Number(m[3]), Number(m[4])];
  return { text, start: myDate(y, mo, d1), end: m[2] ? myDate(y, mo, Number(m[2])) : null };
}

type SheetRow = {
  importKey: string; excelRow: number;
  data: {
    sheetNo: number | null; dateText: string | null; startDate: Date | null; endDate: Date | null; programName: string;
    location: string | null; outreachType: string | null; mode: OutreachMode | null; targetGroups: string[]; vip: string | null;
    organizedBy: string | null; status: OutreachStatus | null; activities: string | null; participantCount: number | null;
    teacherCount: number | null; state: string | null;
  };
  warnings: string[];
};

function readSheet(file: string): SheetRow[] {
  const wb = XLSX.readFile(file);
  const name = wb.SheetNames.find((n) => n.trim().toUpperCase() === "OUTREACH");
  if (!name) throw new Error(`No OUTREACH sheet in ${file} (sheets: ${wb.SheetNames.join(", ")})`);
  const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, defval: null });
  const header = (grid[0] ?? []).map((h) => clean(h)?.toUpperCase() ?? "");
  const col = (label: string) => {
    const i = header.indexOf(label);
    if (i < 0) throw new Error(`Column "${label}" not found; header is ${JSON.stringify(header)}`);
    return i;
  };
  const C = {
    no: col("NO"), date: col("TARIKH"), name: col("NAMA PROGRAM"), loc: col("LOKASI"), type: col("JENIS OUTREACH"),
    mode: col("MODE"), groups: col("KUMPULAN SASAR"), state: col("NEGERI"), vip: col("VIP TERLIBAT"), org: col("ANJURAN"),
    status: col("STATUS"), act: col("AKTIVITI"), count: col("BIL PESERTA"), teachers: col("GURU"),
  };
  const seen = new Map<string, number>();
  const out: SheetRow[] = [];
  grid.slice(1).forEach((r, i) => {
    const programName = clean(r[C.name]);
    if (!programName) return;
    const warnings: string[] = [];
    const location = clean(r[C.loc]);
    const base = `${programName.toUpperCase()}|${(location ?? "").toUpperCase()}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const importKey = "sheet2026:" + createHash("sha1").update(`${base}|${n}`).digest("hex").slice(0, 20);
    const d = parseDate(r[C.date]);
    if (d.text && !d.start && d.text !== "TBC") warnings.push(`date "${d.text}" not understood`);
    const year = d.start ? new Date(d.start.getTime() + 8 * 3_600_000).getUTCFullYear() : null;
    if (year && year !== 2026) warnings.push(`date ${d.text ?? d.start!.toISOString().slice(0, 10)} is in ${year}, not 2026 (imported as written)`);
    const modeRaw = clean(r[C.mode])?.toUpperCase();
    const statusRaw = clean(r[C.status])?.toUpperCase();
    if (modeRaw && !MODE[modeRaw]) warnings.push(`mode "${modeRaw}" unknown`);
    if (statusRaw && !STATUS[statusRaw]) warnings.push(`status "${statusRaw}" unknown`);
    const stateRaw = clean(r[C.state]);
    out.push({
      importKey, excelRow: i + 2, warnings,
      data: {
        sheetNo: int(r[C.no]), dateText: d.text, startDate: d.start, endDate: d.end, programName, location,
        outreachType: clean(r[C.type])?.toUpperCase() ?? null,
        mode: modeRaw ? MODE[modeRaw] ?? null : null,
        targetGroups: [...new Set((clean(r[C.groups]) ?? "").split(",").map((g) => g.trim().toUpperCase()).filter(Boolean))],
        vip: clean(r[C.vip]), organizedBy: clean(r[C.org]),
        status: statusRaw ? STATUS[statusRaw] ?? null : null,
        activities: clean(r[C.act]), participantCount: int(r[C.count]), teacherCount: int(r[C.teachers]),
        state: stateRaw ? STATE_ALIAS[stateRaw] ?? stateRaw : null,
      },
    });
  });
  return out;
}

const isOnline = (d: SheetRow["data"]) => d.mode === "ONLINE" || d.state === "Atas Talian";

// ── SQL export ──────────────────────────────────────────────────────────────

const lit = (v: unknown): string => {
  if (v == null) return "NULL";
  if (v instanceof Date) return `'${v.toISOString()}'::timestamptz`;
  if (typeof v === "number") return String(v);
  if (Array.isArray(v)) return v.length ? `ARRAY[${v.map(lit).join(", ")}]::text[]` : "ARRAY[]::text[]";
  return `'${String(v).replace(/'/g, "''")}'`;
};

async function emitSql(rows: SheetRow[], out: string) {
  const keys = rows.map((r) => r.importKey);
  const stored = await db.outreach.findMany({ where: { importKey: { in: keys } } });
  const byKey = new Map(stored.map((s) => [s.importKey!, s]));
  const missing = keys.filter((k) => !byKey.has(k));
  if (missing.length) throw new Error(`${missing.length} sheet rows are not in this database yet; run the import here first.`);
  const sheetCols = ["sheetNo", "dateText", "startDate", "endDate", "programName", "location", "outreachType", "mode", "targetGroups",
    "vip", "organizedBy", "status", "activities", "participantCount", "teacherCount", "state"] as const;
  const keepCols = ["address", "city", "postcode", "latitude", "longitude"] as const;
  const cols = ["id", "importKey", ...sheetCols, ...keepCols, "createdAt", "updatedAt"];
  const q = (c: string) => `"${c}"`;
  const enumCast: Record<string, string> = { mode: '::"OutreachMode"', status: '::"OutreachStatus"' };
  const values = rows.map(({ importKey }) => {
    const s = byKey.get(importKey)!;
    const v = cols.map((c) => {
      if (c === "createdAt" || c === "updatedAt") return "now()";
      const x = (s as Record<string, unknown>)[c];
      return x == null ? "NULL" : lit(x) + (enumCast[c] ?? "");
    });
    return `  (${v.join(", ")})`;
  });
  const sql = `-- Outreach import (${rows.length} rows from the OUTREACH sheet), generated ${new Date().toISOString()}
-- by prisma/import-outreach.ts --emit-sql. Idempotent: upserts on "importKey".
-- Sheet columns are overwritten; address, city, postcode and coordinates are only
-- filled where the target row has none. Rows created in the app are untouched.
BEGIN;
INSERT INTO "outreaches" (${cols.map(q).join(", ")}) VALUES
${values.join(",\n")}
ON CONFLICT ("importKey") DO UPDATE SET
${[...sheetCols.map((c) => `  ${q(c)} = EXCLUDED.${q(c)}`),
    ...keepCols.map((c) => `  ${q(c)} = COALESCE("outreaches".${q(c)}, EXCLUDED.${q(c)})`),
    `  "updatedAt" = now()`].join(",\n")};
COMMIT;
`;
  writeFileSync(out, sql);
  console.log(`Wrote ${rows.length} rows to ${out} (${stored.filter((s) => s.latitude != null).length} with coordinates).`);
}

// ── main ────────────────────────────────────────────────────────────────────

const same = (a: unknown, b: unknown) =>
  a instanceof Date || b instanceof Date ? (a as Date | null)?.getTime() === (b as Date | null)?.getTime()
    : Array.isArray(a) || Array.isArray(b) ? JSON.stringify(a) === JSON.stringify(b) : a === b;

async function main() {
  const rows = readSheet(FILE);
  console.log(`Sheet: ${FILE}\n${rows.length} programme rows${DRY ? " (dry run: nothing is written, no AI calls)" : ""}`);
  for (const r of rows) for (const w of r.warnings) console.log(`  ! row ${r.excelRow}: ${w}`);

  if (EMIT) return emitSql(rows, EMIT);

  const existing = new Map(
    (await db.outreach.findMany({ where: { importKey: { in: rows.map((r) => r.importKey) } } })).map((o) => [o.importKey!, o]),
  );
  let created = 0, updated = 0, unchanged = 0;
  for (const r of rows) {
    const cur = existing.get(r.importKey);
    if (!cur) {
      created++;
      if (!DRY) existing.set(r.importKey, await db.outreach.create({ data: { importKey: r.importKey, ...r.data } }));
      continue;
    }
    const changed = (Object.keys(r.data) as (keyof SheetRow["data"])[]).filter((k) => !same(cur[k], r.data[k]));
    if (!changed.length) { unchanged++; continue; }
    updated++;
    console.log(`  ~ row ${r.excelRow} "${r.data.programName}": ${changed.join(", ")}`);
    if (!DRY) existing.set(r.importKey, await db.outreach.update({ where: { id: cur.id }, data: r.data }));
  }
  console.log(`Rows: ${created} new, ${updated} updated, ${unchanged} unchanged.`);

  // Physical rows still without coordinates, grouped by location so each place is looked up once.
  const need = rows.filter((r) => !isOnline(r.data) && r.data.location && existing.get(r.importKey)?.latitude == null);
  const groups = new Map<string, SheetRow[]>();
  for (const r of need) {
    const k = `${r.data.location!.toUpperCase()}|${r.data.state ?? ""}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const online = rows.filter((r) => isOnline(r.data)).length;
  console.log(`Geocoding: ${need.length} physical rows without coordinates at ${groups.size} distinct locations; ${online} online rows skipped.`);
  if (!GEOCODE) { if (!DRY) console.log("  (--no-geocode: skipped)"); return; }

  const { geocodeOutreach } = await import("../src/lib/outreach/geocode");
  let ok = 0, failed = 0, low = 0;
  const queue = [...groups.values()];
  async function worker() {
    for (let g = queue.shift(); g; g = queue.shift()) {
      const { location, state, programName } = g[0].data;
      try {
        const res = await geocodeOutreach({ name: programName, location, state }, { type: "SYSTEM", name: "import-outreach" });
        if (res.latitude == null) { failed++; console.log(`  x ${location} (${state ?? "?"}): not found`); continue; }
        if (res.confidence === "low") low++;
        console.log(`  ✓ ${location} (${state ?? "?"}) → ${res.latitude.toFixed(5)}, ${res.longitude!.toFixed(5)} [${res.confidence}] × ${g.length}`);
        for (const r of g) {
          const cur = existing.get(r.importKey)!;
          await db.outreach.update({
            where: { id: cur.id },
            data: {
              latitude: res.latitude, longitude: res.longitude,
              address: cur.address ?? res.address, city: cur.city ?? res.city, postcode: cur.postcode ?? res.postcode,
              state: cur.state ?? res.state,
            },
          });
        }
        ok++;
      } catch (e) {
        failed++;
        console.log(`  x ${location}: ${e instanceof Error ? e.message : e}`);
      }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  console.log(`Geocoded ${ok} of ${groups.size} locations (${low} low-confidence), ${failed} failed. Re-run to retry the failures.`);
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => db.$disconnect());


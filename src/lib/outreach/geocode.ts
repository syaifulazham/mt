// AI lookup of an outreach venue's coordinates and address (Gemini, logged to
// ai_usage_logs as "outreach-location"). Used by the form's AI button and by
// prisma/import-outreach.ts.
import { geminiModel, type AiActor } from "@/lib/ai";

export type OutreachGeocode = {
  latitude: number | null;
  longitude: number | null;
  address: string | null;
  city: string | null;
  state: string | null;
  postcode: string | null;
  confidence: "high" | "medium" | "low";
};

export type GeocodeHint = { name?: string | null; location?: string | null; address?: string | null; city?: string | null; state?: string | null };

export function geocodeHintText(h: GeocodeHint): string {
  return [h.location, h.address, h.city, h.state].map((s) => s?.trim()).filter(Boolean).join(", ");
}

const num = (v: unknown, lo: number, hi: number) =>
  typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null;
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

export async function geocodeOutreach(hint: GeocodeHint, actor: AiActor): Promise<OutreachGeocode> {
  const where = geocodeHintText(hint);
  if (!where) throw new Error("MISSING_HINT");
  const model = geminiModel({ feature: "outreach-location", actor }, {
    generationConfig: { responseMimeType: "application/json", temperature: 0 },
  });
  const prompt = `You are a geocoding assistant specialised in Malaysian locations (schools, universities, government offices, halls).

Location: "${where}"${hint.name ? `\nProgramme held there (context only): "${hint.name}"` : ""}

Return a single JSON object with these exact keys:
- "latitude": number (WGS84 decimal degrees) or null
- "longitude": number (WGS84 decimal degrees) or null
- "address": string or null — street address of the place, without city, postcode and state
- "city": string or null — town or district
- "state": string or null — one of: Johor, Kedah, Kelantan, Melaka, Negeri Sembilan, Pahang, Perak, Perlis, Pulau Pinang, Sabah, Sarawak, Selangor, Terengganu, Kuala Lumpur, Labuan, Putrajaya
- "postcode": string or null — 5-digit Malaysian postcode
- "confidence": "high" if you know this exact place, "medium" if only the town is certain, "low" otherwise

Abbreviations: SK = Sekolah Kebangsaan, SMK = Sekolah Menengah Kebangsaan, SJKC/SJKT = Sekolah Jenis Kebangsaan (Cina/Tamil), PPD = Pejabat Pendidikan Daerah, JPN = Jabatan Pendidikan Negeri, IPG = Institut Pendidikan Guru.
If the place cannot be located at all, return null for latitude and longitude.
Return ONLY the JSON object.`;
  const result = await model.generateContent(prompt);
  const raw = result.response.text().trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  const j = JSON.parse(raw) as Record<string, unknown>;
  let latitude = num(j.latitude, -90, 90);
  let longitude = num(j.longitude, -180, 180);
  // Malaysia lies within roughly 0.8–7.5°N, 99.5–119.5°E; anything else is a miss.
  if (latitude == null || longitude == null || latitude < 0.5 || latitude > 7.6 || longitude < 99 || longitude > 120) {
    latitude = null; longitude = null;
  }
  const conf = j.confidence === "high" || j.confidence === "medium" ? j.confidence : "low";
  const postcode = str(j.postcode);
  return {
    latitude, longitude,
    address: str(j.address), city: str(j.city), state: str(j.state),
    postcode: postcode && /^\d{5}$/.test(postcode) ? postcode : null,
    confidence: conf,
  };
}

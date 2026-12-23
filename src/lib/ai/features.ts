/**
 * Every AI-assisted feature, keyed as it is stored in ai_usage_logs.feature.
 * Add a key here before calling the model from a new feature.
 */
export const AI_FEATURES = {
  "participant-chat":          { label: "Participant chat (AI Rimau)", area: "Participant" },
  "participant-competition-chat": { label: "Competition chat", area: "Participant" },
  "public-chat":               { label: "Landing page chat (AiRimau)", area: "Public" },
  "manager-bulk-participants": { label: "Manager bulk participant import", area: "Manager" },
  "manager-incomplete-ic":     { label: "Incomplete IC fixer", area: "Manager" },
  "smart-chat":                { label: "Smart Chat", area: "Organizer" },
  "judging-template-generate": { label: "Judging template generator", area: "Organizer" },
  "judging-template-helper":   { label: "Judging template AI helper (event)", area: "Event" },
  "webcraft-judging":          { label: "Webcraft AI judging", area: "Event" },
  "csi-results-suggest":       { label: "CSI results suggestion", area: "Event" },
  "fc1-results-suggest":       { label: "FC-1 results suggestion", area: "Event" },
  "drone-results-suggest":     { label: "Drone results suggestion", area: "Event" },
  "duel-scorecard":            { label: "Duel scorecard AI", area: "Event" },
  "attendance-distance-table": { label: "Attendance distance table", area: "Event" },
  "international-bulk":        { label: "International bulk import", area: "Event" },
  "certificate-download-advice": { label: "Certificate download advice", area: "Event" },
  "competition-import":        { label: "Competition AI import", area: "Organizer" },
  "contingent-bulk-participants": { label: "Contingent bulk participant import", area: "Organizer" },
  "event-location":            { label: "Event location lookup", area: "Organizer" },
  "school-location":           { label: "School location lookup", area: "Organizer" },
  "outreach-location":         { label: "Outreach location lookup", area: "Organizer" },
  "mapping-enhance":           { label: "Mapping enhance", area: "Organizer" },
  "mapping-load-initial":      { label: "Mapping initial load", area: "Organizer" },
  "landing-sections":          { label: "Landing page sections", area: "Organizer" },
  "news-discover":             { label: "News discovery (Google Search)", area: "Organizer" },
  "hei-fetch":                 { label: "Higher-institution fetch", area: "Organizer" },
  "survey-compose":            { label: "Survey question composer", area: "Organizer" },
  "kb-import":                 { label: "Knowledge-base import", area: "Organizer" },
} as const;

export type AiFeature = keyof typeof AI_FEATURES;

export function aiFeatureLabel(key: string): string {
  return (AI_FEATURES as Record<string, { label: string }>)[key]?.label ?? key;
}

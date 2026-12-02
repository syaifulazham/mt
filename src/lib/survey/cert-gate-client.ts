/**
 * For fetch() callers of certificate PDF routes: when a survey must be answered
 * first (409 SURVEY_REQUIRED), go to it and return true.
 */
export async function followSurveyGate(res: Response): Promise<boolean> {
  if (res.status !== 409) return false;
  const j = await res.clone().json().catch(() => null) as { error?: string; url?: unknown } | null;
  if (j?.error !== "SURVEY_REQUIRED" || typeof j.url !== "string" || !j.url.startsWith("/") || j.url.startsWith("//")) return false;
  window.location.assign(j.url);
  return true;
}

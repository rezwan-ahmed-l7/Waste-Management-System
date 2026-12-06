/**
 * Strips internal dataset markers such as "(Demo)", "(Demo Coord)", "(Sample)",
 * "[Demo]", "[Sample]", "LIVE RECORD", or leading "Demo " / "Sample " / "Demonstration "
 * prefixes and legacy role names from user-facing text & CSV exports
 * without mutating any persisted Firestore documents.
 */
export function cleanDisplayText(value?: string | null): string {
  if (!value) return '';
  return value
    .replace(/\bLIVE\s+RECORD\b(?:\s*[:\-–—·]\s*)?/gi, '')
    .replace(/\s*\(\s*(?:demo(?:\s+coord(?:inates?)?)?|sample|demonstration)\s*\)/gi, '')
    .replace(/\s*\[\s*(?:demo(?:\s+coord(?:inates?)?)?|sample|demonstration)\s*\]/gi, '')
    .replace(/^(?:demo|sample|demonstration)\s*[:\-–—]\s*/i, '')
    .replace(/^(?:demo|sample|demonstration)\s+(?=[A-Za-z0-9\u0980-\u09FF])/i, '')
    .replace(/\bSuper\s+Admin\b/gi, 'Admin')
    .replace(/\bWaste\s+Manager\b/gi, 'Cleaner')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.;:·\-–—])/g, '$1')
    .replace(/^[:\-–—·\s]+/, '')
    .trim();
}

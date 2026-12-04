/** The portal's admin is signed in on this device (the admin panel keeps its token here). */
export function panelAdminToken(): string {
  try { return localStorage.getItem('_sp924_token') || ''; } catch { return ''; }
}

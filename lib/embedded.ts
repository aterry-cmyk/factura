// Pages opened inside the native iPhone app's web view (projects, the estimator, settings…). The app
// draws its own navigation, so the page shows only its content: no top bar, no tab rail, no menu,
// no chat button. The app says who it is in its User-Agent; a browser and the old Capacitor app don't.

/** The word the native app puts in its User-Agent, followed by its version ("LoroNative/1 (iOS)"). */
export const EMBEDDED_UA = "LoroNative/";

/** The class on <html> that app/globals.css keys the embedded look on. */
export const EMBEDDED_CLASS = "embedded";

export const isEmbeddedUA = (userAgent: string | null | undefined): boolean => (userAgent ?? "").includes(EMBEDDED_UA);

/**
 * Runs in <head> before anything is painted, so the bars never flash. It is a script and not a
 * server-side check on purpose: reading the request's headers in the root layout would stop every
 * page from being prepared ahead of time.
 */
export const EMBEDDED_SCRIPT = `try{if(navigator.userAgent.indexOf(${JSON.stringify(EMBEDDED_UA)})>-1)document.documentElement.classList.add(${JSON.stringify(EMBEDDED_CLASS)})}catch(e){}`;

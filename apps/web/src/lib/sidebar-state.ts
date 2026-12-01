// The shadcn sidebar remembers "open" or "collapsed" in a cookie it writes itself
// (`sidebar_state=true|false`, see src/components/ui/sidebar.tsx). We only read it back when
// the app starts, so the sidebar opens the way the user left it. Pure, tested.

export const SIDEBAR_COOKIE_NAME = "sidebar_state";

/** Open unless the cookie says "false". */
export function sidebarOpenFromCookie(cookie: string): boolean {
  for (const part of cookie.split(";")) {
    const [name, value] = part.trim().split("=");
    if (name === SIDEBAR_COOKIE_NAME) return value !== "false";
  }
  return true;
}

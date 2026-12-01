// True on screens narrower than 768 px (Tailwind's `md`). Added by the shadcn CLI for the
// sidebar; rewritten with useSyncExternalStore so the first render already has the right
// value (no flash) and no state is set inside an effect.
import { useSyncExternalStore } from "react"

const MOBILE_BREAKPOINT = 768
const QUERY = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`

function subscribe(onChange: () => void) {
  const mql = window.matchMedia(QUERY)
  mql.addEventListener("change", onChange)
  return () => mql.removeEventListener("change", onChange)
}

const isMobileNow = () => window.matchMedia(QUERY).matches

export function useIsMobile() {
  return useSyncExternalStore(subscribe, isMobileNow, () => false)
}

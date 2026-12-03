import { useSyncExternalStore } from "react"

// Chrome/Edge/Android fire beforeinstallprompt once, early: keep it so an "Install" button can use it later.
// iPhone has no such event; there the app is added through Share → Add to Home Screen.

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }

let deferred: InstallPromptEvent | null = null
const listeners = new Set<() => void>()
const notify = () => listeners.forEach(l => l())

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault() // we show our own button
    deferred = e as InstallPromptEvent
    notify()
  })
  window.addEventListener("appinstalled", () => {
    deferred = null
    notify()
  })
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => { listeners.delete(l) }
}

// true when the browser can install the app right now
export function useCanInstall() {
  return useSyncExternalStore(subscribe, () => deferred !== null, () => false)
}

export async function promptInstall() {
  if (!deferred) return false
  const e = deferred
  deferred = null
  notify()
  await e.prompt()
  return (await e.userChoice).outcome === "accepted"
}

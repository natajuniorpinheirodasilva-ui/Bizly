import { apiFetch } from "@/lib/api"

// Web push on this device: the service worker (public/sw.js) shows the notification,
// the API keeps the subscription per user (push_subscriptions).

export type PushState = "unsupported" | "needs-install" | "denied" | "off" | "on"

export function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
}

export function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
}

function supported() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window
}

export function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return Promise.resolve(undefined)
  return navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => undefined)
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return isIOS() && !isStandalone() ? "needs-install" : "unsupported"
  if (Notification.permission === "denied") return "denied"
  const reg = await registerServiceWorker()
  const sub = await reg?.pushManager.getSubscription()
  if (!sub || Notification.permission !== "granted") return "off"
  syncOnce(sub)
  return "on"
}

// The browser may hold a subscription the API lost (or saved for whoever signed in before):
// send it again once per page load; the API upserts by endpoint.
let synced = false
function syncOnce(sub: PushSubscription) {
  if (synced) return
  synced = true
  apiFetch("/api/v1/push/subscriptions", { method: "POST", body: JSON.stringify(sub.toJSON()) }).catch(() => { synced = false })
}

function keyBytes(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/")
  const raw = atob(padded)
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

// enablePush asks the browser's permission, subscribes and saves it in the API.
// Throws "denied", "off" (push not set up on the server) or a network/API error.
export async function enablePush() {
  const permission = await Notification.requestPermission()
  if (permission !== "granted") throw new Error("denied")
  const keyRes = await apiFetch("/api/v1/push/key")
  if (!keyRes.ok) throw new Error("off")
  const { publicKey } = await keyRes.json() as { publicKey: string }
  const reg = await registerServiceWorker()
  if (!reg) throw new Error("unsupported")
  await navigator.serviceWorker.ready
  let sub = await reg.pushManager.getSubscription()
  // a subscription made with an older server key would never get anything
  if (sub && sub.options.applicationServerKey) {
    const current = new Uint8Array(sub.options.applicationServerKey)
    const wanted = keyBytes(publicKey)
    if (current.length !== wanted.length || current.some((b, i) => b !== wanted[i])) {
      await sub.unsubscribe()
      sub = null
    }
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) })
  const res = await apiFetch("/api/v1/push/subscriptions", { method: "POST", body: JSON.stringify(sub.toJSON()) })
  if (!res.ok) throw new Error("save")
  synced = true
}

export async function disablePush() {
  const reg = await registerServiceWorker()
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) return
  await apiFetch("/api/v1/push/subscriptions", { method: "DELETE", body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => undefined)
  await sub.unsubscribe()
}

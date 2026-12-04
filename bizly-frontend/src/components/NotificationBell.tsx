'use client'

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useLocale, useTranslations } from "next-intl"
import { Bell, BellRing, CalendarPlus } from "lucide-react"
import { apiFetch } from "@/lib/api"
import { registerServiceWorker } from "@/lib/push"
import { usePush } from "@/components/ThisDevice"

type BookingData = { client: string; service: string; staff: string; date: string; time: string; oldDate?: string; oldTime?: string }
// booking: a client booked through the link; cancel / reschedule: they used their own appointment link
type Notice = { id: string; kind: "booking" | "cancel" | "reschedule"; data: BookingData; read: boolean; createdAt: string }

const POLL_MS = 60_000

// "qui., 03/12" / "Thu, Dec 3", from the company-local date the API stored
function shortDay(date: string, locale: string) {
    const [y, m, d] = date.split("-").map(Number)
    return new Intl.DateTimeFormat(locale, { weekday: "short", day: "2-digit", month: locale === "en" ? "short" : "2-digit", timeZone: "UTC" })
        .format(new Date(Date.UTC(y, m - 1, d)))
}

function ago(iso: string, locale: string, now: string) {
    const minutes = Math.round((Date.parse(iso) - Date.now()) / 60_000)
    if (minutes === 0) return now
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" })
    if (Math.abs(minutes) < 60) return rtf.format(minutes, "minute")
    const hours = Math.round(minutes / 60)
    if (Math.abs(hours) < 24) return rtf.format(hours, "hour")
    return rtf.format(Math.round(hours / 24), "day")
}

// The bell in the panel's header: online bookings for this person (their own, or all for owners/admins).
// Refreshes every minute, when the window gets focus, and right away when a push arrives.
export default function NotificationBell() {
    const t = useTranslations("notifications")
    const locale = useLocale()
    const router = useRouter()
    const push = usePush()
    const [items, setItems] = useState<Notice[]>([])
    const [unread, setUnread] = useState(0)
    const [open, setOpen] = useState(false)
    const [reload, setReload] = useState(0)
    // what was unread when the panel opened stays highlighted until it closes
    const [fresh, setFresh] = useState<Set<string>>(new Set())
    const ref = useRef<HTMLDivElement>(null)

    useEffect(() => {
        let ignore = false
        apiFetch("/api/v1/notifications")
            .then(res => res.ok ? res.json() : null)
            .then((data: { items: Notice[]; unread: number } | null) => {
                if (ignore || !data) return
                setItems(data.items)
                setUnread(data.unread)
            })
            .catch(() => undefined)
        return () => { ignore = true }
    }, [reload])

    useEffect(() => {
        registerServiceWorker()
        const refresh = () => setReload(r => r + 1)
        const timer = setInterval(() => { if (document.visibilityState === "visible") refresh() }, POLL_MS)
        const onMessage = (e: MessageEvent) => { if (e.data?.type === "bizly-notification") refresh() }
        window.addEventListener("focus", refresh)
        navigator.serviceWorker?.addEventListener("message", onMessage)
        return () => {
            clearInterval(timer)
            window.removeEventListener("focus", refresh)
            navigator.serviceWorker?.removeEventListener("message", onMessage)
        }
    }, [])

    useEffect(() => {
        if (!open) return
        function outside(e: MouseEvent) {
            if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
        }
        function esc(e: KeyboardEvent) { if (e.key === "Escape") setOpen(false) }
        document.addEventListener("mousedown", outside)
        document.addEventListener("keydown", esc)
        return () => {
            document.removeEventListener("mousedown", outside)
            document.removeEventListener("keydown", esc)
        }
    }, [open])

    function toggle() {
        if (open) return setOpen(false)
        setOpen(true)
        setFresh(new Set(items.filter(n => !n.read).map(n => n.id)))
        if (unread > 0) {
            setUnread(0)
            setItems(list => list.map(n => ({ ...n, read: true })))
            apiFetch("/api/v1/notifications/read", { method: "POST" }).catch(() => undefined)
        }
    }

    function go(n: Notice) {
        setOpen(false)
        router.push(`/dashboard/schedule?date=${n.data.date}`)
    }

    return (
        <div className="relative" ref={ref}>
            <button type="button" onClick={toggle} aria-expanded={open}
                aria-label={unread > 0 ? t("buttonUnread", { count: unread }) : t("button")}
                className="relative flex h-9 w-9 items-center justify-center rounded-lg text-foreground-muted transition-colors hover:bg-background hover:text-foreground cursor-pointer">
                <Bell className="h-5 w-5" />
                {unread > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-highlight px-1 text-[11px] font-bold leading-none text-highlight-foreground ring-2 ring-surface">
                        {unread > 9 ? "9+" : unread}
                    </span>
                )}
            </button>

            {open && (
                <div role="dialog" aria-label={t("title")}
                    className="fixed inset-x-2 top-[4.25rem] z-40 overflow-hidden rounded-xl border border-border bg-surface shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96">
                    <div className="border-b border-border px-4 py-3">
                        <h2 className="text-sm font-semibold text-foreground">{t("title")}</h2>
                    </div>

                    {items.length === 0 ? (
                        <div className="px-4 py-8 text-center">
                            <CalendarPlus className="mx-auto h-6 w-6 text-foreground-subtle" />
                            <p className="mt-2 text-sm text-foreground-muted">{t("empty")}</p>
                        </div>
                    ) : (
                        <ul className="max-h-[60vh] divide-y divide-border overflow-y-auto">
                            {items.map(n => (
                                <li key={n.id}>
                                    <button type="button" onClick={() => go(n)}
                                        className={`flex w-full gap-3 px-4 py-3 text-left transition-colors hover:bg-background cursor-pointer ${fresh.has(n.id) ? "bg-primary/5" : ""}`}>
                                        <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${fresh.has(n.id) ? "bg-primary" : "bg-transparent"}`} aria-hidden />
                                        <span className="min-w-0 flex-1">
                                            <span className="block text-sm text-foreground">
                                                {t.rich(n.kind, { client: n.data.client, service: n.data.service, b: c => <strong className="font-semibold">{c}</strong> })}
                                            </span>
                                            <span className={`mt-0.5 block text-sm ${n.kind === "cancel" ? "text-foreground-subtle line-through" : "text-foreground-muted"}`}>
                                                {n.kind === "reschedule" && n.data.oldDate && n.data.oldTime
                                                    ? t("moved", { oldDay: shortDay(n.data.oldDate, locale), oldTime: n.data.oldTime, day: shortDay(n.data.date, locale), time: n.data.time, staff: n.data.staff })
                                                    : t("when", { day: shortDay(n.data.date, locale), time: n.data.time, staff: n.data.staff })}
                                            </span>
                                            <span className="mt-1 block text-xs text-foreground-subtle">{ago(n.createdAt, locale, t("now"))}</span>
                                        </span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}

                    {push.state === "off" && (
                        <div className="flex items-center gap-3 border-t border-border bg-background/60 px-4 py-3">
                            <BellRing className="h-4 w-4 shrink-0 text-primary" />
                            <p className="min-w-0 flex-1 text-xs text-foreground-muted">{t("pushHint")}</p>
                            <button type="button" disabled={push.busy} onClick={push.enable}
                                className="shrink-0 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-50 cursor-pointer">
                                {t("pushEnable")}
                            </button>
                        </div>
                    )}
                    {push.state === "needs-install" && (
                        <div className="flex items-center gap-3 border-t border-border bg-background/60 px-4 py-3">
                            <BellRing className="h-4 w-4 shrink-0 text-primary" />
                            <p className="min-w-0 flex-1 text-xs text-foreground-muted">{t("pushInstallHint")}</p>
                            <Link href="/dashboard/settings?tab=account" onClick={() => setOpen(false)}
                                className="shrink-0 text-xs font-semibold text-primary hover:underline">
                                {t("howTo")}
                            </Link>
                        </div>
                    )}
                </div>
            )}
        </div>
    )
}

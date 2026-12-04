'use client'

import { useEffect, useState } from "react"
import { useLocale, useTranslations } from "next-intl"
import { BellRing, Check, ChevronDown, MessageCircle } from "lucide-react"
import { apiFetch } from "@/lib/api"
import { whatsappNumber } from "@/lib/whatsapp"
import type { Appointment } from "../schedule/_components/types"

type Item = Appointment & { manageToken: string; reminderSentAt: string | null }

// Tomorrow's clients, one tap each to send a WhatsApp reminder with their link to cancel or move it.
// No WhatsApp API: the message opens ready in WhatsApp and the person only taps send.
export default function Reminders({ companyName, currency, showStaff }: { companyName: string; currency: string; showStaff: boolean }) {
    const t = useTranslations("dashboard.reminders")
    const locale = useLocale()
    const [data, setData] = useState<{ date: string; items: Item[] } | null>(null)
    const [sent, setSent] = useState<Set<string>>(new Set())
    const [open, setOpen] = useState(false)

    useEffect(() => {
        let ignore = false
        apiFetch("/api/v1/reminders")
            .then(res => res.ok ? res.json() : null)
            .then(d => { if (!ignore && d) setData(d) })
            .catch(() => undefined)
        return () => { ignore = true }
    }, [])

    if (!data || data.items.length === 0) return null
    const isSent = (it: Item) => !!it.reminderSentAt || sent.has(it.id)
    const done = data.items.filter(isSent).length
    const day = new Date(data.date + "T12:00:00Z").toLocaleDateString(locale, { weekday: "long", day: "2-digit", month: "2-digit", timeZone: "UTC" })

    function send(it: Item) {
        if (!it.clientPhone) return
        const link = `${window.location.origin}/a/${it.manageToken}`
        const text = t("message", {
            name: it.clientName.split(" ")[0], day, time: it.time, company: companyName, service: it.serviceName,
            staff: it.staffName ?? "", hasStaff: it.staffName ? "yes" : "no", link,
        })
        // opened right in the tap, so the browser doesn't block it
        window.open(`https://wa.me/${whatsappNumber(it.clientPhone, currency)}?text=${encodeURIComponent(text)}`, "_blank", "noopener")
        setSent(s => new Set(s).add(it.id))
        apiFetch(`/api/v1/appointments/${it.id}/reminder`, { method: "POST" }).catch(() => undefined)
    }

    return (
        <section className="rounded-2xl border border-border bg-surface shadow-sm">
            <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
                className="flex w-full items-center gap-3 px-5 py-4 text-left cursor-pointer">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <BellRing className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-foreground">{t("title")}</span>
                    <span className="block text-sm text-foreground-muted">
                        {done === data.items.length ? t("allSent", { count: done }) : t("progress", { done, total: data.items.length })}
                    </span>
                </span>
                <ChevronDown className={`h-5 w-5 shrink-0 text-foreground-muted transition-transform ${open ? "rotate-180" : ""}`} />
            </button>
            {open && (
                <>
                    <p className="border-t border-border px-5 pt-3 text-xs text-foreground-muted">{t("hint")}</p>
                    <ul className="divide-y divide-border px-5 pb-2">
                        {data.items.map(it => (
                            <li key={it.id} className="flex items-center gap-3 py-3">
                                <span className="w-12 shrink-0 font-semibold tabular-nums text-foreground">{it.time}</span>
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-medium text-foreground">{it.clientName}</span>
                                    <span className="block truncate text-xs text-foreground-muted">
                                        {it.serviceName}{showStaff && it.staffName ? ` · ${it.staffName}` : ""}
                                    </span>
                                </span>
                                {!it.clientPhone ? (
                                    <span className="shrink-0 text-xs text-foreground-subtle">{t("noPhone")}</span>
                                ) : isSent(it) ? (
                                    <button type="button" onClick={() => send(it)} title={t("resend")}
                                        className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-primary hover:bg-primary/10 cursor-pointer">
                                        <Check className="h-4 w-4" />{t("sent")}
                                    </button>
                                ) : (
                                    <button type="button" onClick={() => send(it)}
                                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover cursor-pointer">
                                        <MessageCircle className="h-4 w-4" />{t("send")}
                                    </button>
                                )}
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </section>
    )
}

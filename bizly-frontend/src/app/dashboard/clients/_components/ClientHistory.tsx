'use client'

import { useEffect, useState } from "react"
import { useLocale, useTranslations } from "next-intl"
import { apiFetch } from "@/lib/api"
import StatusBadge from "../../schedule/_components/StatusBadge"
import type { Appointment } from "../../schedule/_components/types"

const SHOWN = 8

// The client's visits in the edit popup: how many, how much they spent, when they last came, latest first.
export default function ClientHistory({ clientId }: { clientId: string }) {
    const t = useTranslations("clients.history")
    const locale = useLocale()
    const [items, setItems] = useState<Appointment[] | null>(null)
    const [currency, setCurrency] = useState("BRL")

    useEffect(() => {
        let ignore = false
        const json = (path: string) => apiFetch(path).then(res => (res.ok ? res.json() : null)).catch(() => null)
        Promise.all([json(`/api/v1/appointments?customer_id=${encodeURIComponent(clientId)}`), json("/api/v1/settings/company")])
            .then(([list, company]) => {
                if (ignore) return
                setItems(Array.isArray(list) ? list : [])
                if (company?.currency) setCurrency(company.currency)
            })
        return () => { ignore = true }
    }, [clientId])

    if (items === null) return <div className="h-20 animate-pulse rounded-xl bg-surface-muted" />
    if (items.length === 0) return <p className="rounded-xl bg-background px-4 py-3 text-sm text-foreground-muted">{t("empty")}</p>

    const completed = items.filter(a => a.status === "COMPLETED")
    const money = new Intl.NumberFormat(locale, { style: "currency", currency })
    const day = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString(locale, { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: "UTC" })
    const noShows = items.filter(a => a.status === "NO_SHOW").length

    return (
        <div className="rounded-xl bg-background px-4 py-3">
            <dl className="grid grid-cols-3 gap-2 text-center">
                <div><dt className="text-xs text-foreground-muted">{t("visits")}</dt><dd className="font-semibold text-foreground">{completed.length}</dd></div>
                <div><dt className="text-xs text-foreground-muted">{t("spent")}</dt><dd className="font-semibold text-foreground">{money.format(completed.reduce((s, a) => s + a.price, 0))}</dd></div>
                <div><dt className="text-xs text-foreground-muted">{t("last")}</dt><dd className="font-semibold text-foreground">{completed[0] ? day(completed[0].date) : "—"}</dd></div>
            </dl>
            {noShows > 0 && <p className="mt-2 text-center text-xs text-amber-700 dark:text-amber-400">{t("noShows", { count: noShows })}</p>}
            <ul className="mt-3 divide-y divide-border border-t border-border">
                {items.slice(0, SHOWN).map(a => (
                    <li key={a.id} className="flex items-center gap-3 py-2 text-sm">
                        <span className="w-20 shrink-0 tabular-nums text-foreground-muted">{day(a.date)}</span>
                        <span className="min-w-0 flex-1 truncate text-foreground">{a.serviceName}{a.staffName ? ` · ${a.staffName.split(" ")[0]}` : ""}</span>
                        <StatusBadge status={a.status} />
                    </li>
                ))}
            </ul>
            {items.length > SHOWN && <p className="pt-2 text-center text-xs text-foreground-muted">{t("more", { count: items.length - SHOWN })}</p>}
        </div>
    )
}

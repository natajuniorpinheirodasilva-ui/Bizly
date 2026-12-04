'use client'

import Link from "next/link"
import { useEffect, useMemo, useState } from "react"
import { useParams } from "next/navigation"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"
import { CalendarX, Check, MapPin, MessageCircle, Phone, RefreshCw } from "lucide-react"
import LocaleSwitcher from "@/components/LocaleSwitcher"
import { apiFetch } from "@/lib/api"
import { useApiError } from "@/lib/apiError"
import { whatsappNumber } from "@/lib/whatsapp"

type Managed = {
    company: string; slug: string; phone: string | null; address: string | null
    serviceId: string; service: string; staffId: string | null; staff: string | null; client: string
    date: string; time: string; endTime: string; price: number; currency: string
    status: "SCHEDULED" | "CONFIRMED" | "COMPLETED" | "CANCELLED" | "NO_SHOW"
    changeable: boolean; canReschedule: boolean
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase()
const primaryButton = "inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3.5 text-base font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-50 cursor-pointer"
const secondaryButton = "inline-flex w-full items-center justify-center gap-2 rounded-xl border border-border-strong bg-surface px-5 py-3.5 text-base font-semibold text-foreground transition-colors hover:bg-surface-muted disabled:opacity-50 cursor-pointer"

// The client's own link to one appointment (sent on the confirmation and in the WhatsApp reminder):
// see it, move it to another time, or cancel it. Works until the appointment starts.
export default function ManageAppointment() {
    const { token } = useParams<{ token: string }>()
    const t = useTranslations("manage")
    const tCommon = useTranslations("common")
    const locale = useLocale()
    const apiError = useApiError()
    const [data, setData] = useState<Managed | null>(null)
    const [missing, setMissing] = useState(false)
    const [confirming, setConfirming] = useState(false)
    const [busy, setBusy] = useState(false)

    useEffect(() => {
        let ignore = false
        apiFetch(`/api/v1/public/appointments/${encodeURIComponent(token)}`)
            .then(async res => {
                if (ignore) return
                if (!res.ok) return setMissing(true)
                const d: Managed = await res.json()
                if (!ignore) setData(d)
            })
            .catch(() => { if (!ignore) setMissing(true) })
        return () => { ignore = true }
    }, [token])

    const money = useMemo(() => {
        const f = new Intl.NumberFormat(locale, { style: "currency", currency: data?.currency || "BRL" })
        return (v: number) => f.format(v)
    }, [locale, data?.currency])
    const longDay = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })

    async function cancel() {
        setBusy(true)
        try {
            const res = await apiFetch(`/api/v1/public/appointments/${encodeURIComponent(token)}/cancel`, { method: "POST" })
            if (!res.ok) return void toast.error(apiError(await res.json().catch(() => null), t("cancelFailed")))
            setData(d => d && { ...d, status: "CANCELLED", changeable: false, canReschedule: false })
            setConfirming(false)
        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setBusy(false)
        }
    }

    const shell = (children: React.ReactNode) => (
        <div className="flex min-h-screen flex-col bg-background text-foreground">
            <header className="border-b border-border bg-surface">
                <div className="mx-auto flex max-w-md items-center gap-3 px-4 py-4">
                    {data ? (
                        <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink font-display text-base font-bold text-background">
                            {initials(data.company)}
                        </span>
                    ) : <span className="h-11 w-11 shrink-0 rounded-full bg-surface-muted" />}
                    <p className="min-w-0 flex-1 truncate font-display text-lg font-bold text-ink">{data?.company ?? ""}</p>
                    <LocaleSwitcher />
                </div>
            </header>
            <main className="mx-auto w-full max-w-md flex-1 px-4 pb-12 pt-6">{children}</main>
            <footer className="pb-8 text-center text-xs text-foreground-subtle">
                {t.rich("poweredBy", { brand: chunks => <Link href="/" className="font-medium text-primary">{chunks}</Link> })}
            </footer>
        </div>
    )

    if (missing) {
        return shell(
            <div className="py-10 text-center">
                <h1 className="font-display text-2xl font-bold text-ink">{t("notFoundTitle")}</h1>
                <p className="mt-2 text-foreground-muted">{t("notFoundBody")}</p>
            </div>,
        )
    }
    if (!data) return shell(<div className="h-64 animate-pulse rounded-2xl bg-surface-muted" />)

    const cancelled = data.status === "CANCELLED"
    const whatsapp = data.phone && `https://wa.me/${whatsappNumber(data.phone, data.currency)}?text=${encodeURIComponent(
        t("whatsappMessage", { service: data.service, day: longDay(data.date), time: data.time }))}`
    const rescheduleHref = `/book/${data.slug}?${new URLSearchParams({ reschedule: token, service: data.serviceId, ...(data.staffId ? { staff: data.staffId } : {}) })}`

    let headline = t("title", { name: data.client.split(" ")[0] })
    if (cancelled) headline = t("cancelledTitle")
    else if (!data.changeable) headline = t("pastTitle")

    return shell(
        <div>
            <h1 className="font-display text-3xl font-bold tracking-tight text-ink">{headline}</h1>
            {!data.changeable && !cancelled && <p className="mt-2 text-foreground-muted">{t("pastBody")}</p>}

            <div className={`mt-6 overflow-hidden rounded-2xl border border-border bg-surface ${cancelled ? "opacity-60" : ""}`}>
                <div className="border-b border-dashed border-border-strong px-5 py-5">
                    <p className="text-sm font-medium text-foreground-muted first-letter:uppercase">{longDay(data.date)}</p>
                    <p className="mt-1 flex items-baseline gap-2">
                        <span className={`rounded-lg px-2 py-0.5 font-display text-4xl font-bold tabular-nums ${cancelled ? "text-foreground-muted line-through" : "bg-highlight text-highlight-foreground"}`}>{data.time}</span>
                        <span className="text-sm text-foreground-muted">{t("until", { time: data.endTime })}</span>
                    </p>
                </div>
                <dl className="space-y-2 px-5 py-4 text-sm">
                    <div className="flex justify-between gap-4"><dt className="text-foreground-muted">{t("service")}</dt><dd className="text-right font-medium">{data.service}</dd></div>
                    {data.staff && <div className="flex justify-between gap-4"><dt className="text-foreground-muted">{t("staff")}</dt><dd className="text-right font-medium">{data.staff}</dd></div>}
                    <div className="flex justify-between gap-4"><dt className="text-foreground-muted">{t("price")}</dt><dd className="text-right font-medium">{money(data.price)}</dd></div>
                    {data.address && (
                        <div className="flex justify-between gap-4">
                            <dt className="text-foreground-muted">{t("where")}</dt>
                            <dd className="text-right font-medium">
                                <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(data.address)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline">
                                    <MapPin className="h-3.5 w-3.5" />{data.address}
                                </a>
                            </dd>
                        </div>
                    )}
                </dl>
            </div>

            {cancelled && (
                <p role="status" className="mt-4 flex items-center gap-2 rounded-xl border border-border bg-surface px-4 py-3 text-sm">
                    <Check className="h-4 w-4 text-primary" />{t("cancelledBody", { company: data.company })}
                </p>
            )}

            <div className="mt-6 space-y-2">
                {data.changeable && data.canReschedule && (
                    <Link href={rescheduleHref} className={primaryButton}><RefreshCw className="h-5 w-5" />{t("reschedule")}</Link>
                )}
                {data.changeable && !confirming && (
                    <button type="button" onClick={() => setConfirming(true)} className={secondaryButton}>
                        <CalendarX className="h-5 w-5" />{t("cancel")}
                    </button>
                )}
                {confirming && (
                    <div className="rounded-2xl border border-danger-border bg-danger-light/40 p-4">
                        <p className="text-sm font-medium">{t("cancelConfirm", { day: longDay(data.date), time: data.time })}</p>
                        <div className="mt-3 flex gap-2">
                            <button type="button" disabled={busy} onClick={cancel}
                                className="flex-1 rounded-xl bg-danger px-4 py-3 text-sm font-semibold text-white hover:bg-danger-hover disabled:opacity-50 cursor-pointer">
                                {busy ? t("cancelling") : t("cancelYes")}
                            </button>
                            <button type="button" disabled={busy} onClick={() => setConfirming(false)}
                                className="flex-1 rounded-xl border border-border bg-surface px-4 py-3 text-sm font-semibold hover:bg-surface-muted cursor-pointer">
                                {t("cancelNo")}
                            </button>
                        </div>
                    </div>
                )}
                {(cancelled || !data.changeable) && (
                    <Link href={`/book/${data.slug}`} className={primaryButton}>{t("bookAgain")}</Link>
                )}
                {whatsapp && (
                    <a href={whatsapp} target="_blank" rel="noreferrer" className={secondaryButton}><MessageCircle className="h-5 w-5" />{t("whatsapp")}</a>
                )}
                {data.phone && !whatsapp && (
                    <a href={`tel:${data.phone.replace(/[^\d+]/g, "")}`} className={secondaryButton}><Phone className="h-5 w-5" />{data.phone}</a>
                )}
            </div>
        </div>,
    )
}

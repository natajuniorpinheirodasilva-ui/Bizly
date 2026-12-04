'use client'

import { Edit, Globe, Phone, Mail, StickyNote, Trash, X } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import type { Appointment, AppointmentStatus } from "./types"
import { STATUS } from "./types"
import { formatDay } from "./dates"
import StatusBadge from "./StatusBadge"
import { SheetHandle, useSheetDrag } from "@/components/ui/useSheetDrag"

// The next step for each status gets the big button; the other changes stay small.
const PRIMARY: Partial<Record<AppointmentStatus, AppointmentStatus>> = { SCHEDULED: "CONFIRMED", CONFIRMED: "COMPLETED" }
const SECONDARY: Record<AppointmentStatus, AppointmentStatus[]> = {
    SCHEDULED: ["COMPLETED", "NO_SHOW", "CANCELLED"],
    CONFIRMED: ["NO_SHOW", "CANCELLED"],
    COMPLETED: ["SCHEDULED"],
    NO_SHOW: ["SCHEDULED"],
    CANCELLED: ["SCHEDULED"],
}

export default function AppointmentDetails({ apt, money, onClose, onEdit, onStatus, onDelete }: {
    apt: Appointment
    money: (v: number) => string
    onClose: () => void
    onEdit: () => void
    onStatus: (status: AppointmentStatus) => void
    onDelete: () => void
}) {
    const t = useTranslations("schedule")
    const tCommon = useTranslations("common")
    const locale = useLocale()
    const primary = PRIMARY[apt.status]
    const { sheetRef, dragProps } = useSheetDrag(onClose)

    return (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
            <div
                ref={sheetRef}
                role="dialog"
                aria-modal="true"
                aria-label={t("details.dialogLabel", { name: apt.clientName })}
                onClick={e => e.stopPropagation()}
                className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-border bg-surface shadow-2xl sm:rounded-2xl"
            >
                <div className="h-1.5" style={{ background: STATUS[apt.status].color }} />
                <SheetHandle {...dragProps} />

                {/* when (also a drag area on phones) */}
                <div {...dragProps} className="flex items-start justify-between gap-3 px-6 pt-2 sm:pt-5">
                    <div>
                        <p className="whitespace-nowrap font-display text-2xl font-bold text-foreground sm:text-3xl">{apt.time}<span className="text-foreground-muted"> – {apt.endTime}</span></p>
                        <p className="mt-0.5 text-sm text-foreground-muted first-letter:uppercase">
                            {formatDay(apt.date, { weekday: "long", day: "numeric", month: "long" }, locale)}
                        </p>
                    </div>
                    <div className="flex items-center gap-3">
                        <StatusBadge status={apt.status} />
                        <button onClick={onClose} aria-label={tCommon("close")} className="hidden rounded-lg p-1 text-foreground-muted transition-colors hover:bg-background hover:text-foreground cursor-pointer sm:block">
                            <X className="h-5 w-5" />
                        </button>
                    </div>
                </div>

                {/* who */}
                <div className="mx-6 mt-5 rounded-xl bg-background px-4 py-3">
                    <p className="flex items-center gap-2 text-lg font-semibold text-foreground">
                        {apt.clientName}
                        {!apt.customerId && <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs font-medium text-foreground-muted">{t("walkIn")}</span>}
                        {apt.source === "ONLINE" && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                                <Globe className="h-3 w-3" />{t("details.online")}
                            </span>
                        )}
                    </p>
                    {apt.clientNotes && (
                        <p className="mt-2 flex gap-2 rounded-lg bg-highlight/40 px-3 py-2 text-sm text-foreground">
                            <StickyNote className="mt-0.5 h-4 w-4 shrink-0" />
                            <span className="whitespace-pre-line wrap-break-word">{apt.clientNotes}</span>
                        </p>
                    )}
                    {(apt.clientPhone || apt.clientEmail) && (
                        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                            {apt.clientPhone && (
                                <a href={`tel:${apt.clientPhone.replace(/[^\d+]/g, "")}`} className="flex items-center gap-1.5 text-primary hover:underline">
                                    <Phone className="h-3.5 w-3.5" /> {apt.clientPhone}
                                </a>
                            )}
                            {apt.clientEmail && (
                                <a href={`mailto:${apt.clientEmail}`} className="flex min-w-0 items-center gap-1.5 text-primary hover:underline">
                                    <Mail className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{apt.clientEmail}</span>
                                </a>
                            )}
                        </div>
                    )}
                </div>

                {/* what */}
                <div className="mx-6 mt-3 flex items-start justify-between gap-4 px-1">
                    <div className="min-w-0">
                        <p className="font-medium text-foreground">{apt.serviceName}</p>
                        <p className="text-sm text-foreground-muted">
                            {t("minutes", { minutes: apt.duration })}
                            {apt.staffName && <> · {t("details.withStaff", { name: apt.staffName })}</>}
                        </p>
                    </div>
                    <p className="shrink-0 font-semibold tabular-nums text-foreground">{money(apt.price)}</p>
                </div>

                {apt.notes && (
                    <p className="mx-6 mt-3 flex gap-2 rounded-lg border border-border px-3 py-2 text-sm text-foreground-muted">
                        <StickyNote className="mt-0.5 h-4 w-4 shrink-0" />
                        <span className="whitespace-pre-line wrap-break-word">{apt.notes}</span>
                    </p>
                )}

                {/* next step big, the rest small */}
                <div className="mt-6 px-6">
                    {primary && (
                        <button onClick={() => onStatus(primary)}
                            className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-base font-semibold text-white transition hover:brightness-110 active:scale-[0.99] cursor-pointer"
                            style={{ background: STATUS[primary].color }}>
                            {t(`statusAction.${primary}`)}
                        </button>
                    )}
                    <div className={`flex flex-wrap gap-2 ${primary ? "mt-3" : ""}`}>
                        {SECONDARY[apt.status].map(s => (
                            <button key={s} onClick={() => onStatus(s)}
                                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border px-3 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-background cursor-pointer">
                                <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: STATUS[s].color }} />
                                {t(`statusAction.${s}`)}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="mt-6 flex items-center justify-between border-t border-border px-6 py-3">
                    <button onClick={onDelete}
                        className="flex items-center gap-1.5 rounded-lg px-2 py-2 text-sm font-medium text-red-500 transition-colors hover:bg-red-500/10 cursor-pointer">
                        <Trash className="h-4 w-4" /> {tCommon("delete")}
                    </button>
                    <button onClick={onEdit}
                        className="flex items-center gap-1.5 rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-background cursor-pointer">
                        <Edit className="h-4 w-4" /> {tCommon("edit")}
                    </button>
                </div>
            </div>
        </div>
    )
}

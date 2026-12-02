'use client'

import { useRef } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { useTranslations } from "next-intl"

/** Pages to show around the current one: 1 … 4 5 6 … 20 ("gap" marks the dots). */
function pageList(page: number, total: number): (number | "gap")[] {
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
    const set = new Set([1, total, page - 1, page, page + 1].filter(p => p >= 1 && p <= total))
    if (page <= 3) [2, 3, 4].forEach(p => set.add(p))
    if (page >= total - 2) [total - 3, total - 2, total - 1].forEach(p => set.add(p))
    const sorted = [...set].sort((a, b) => a - b)
    const out: (number | "gap")[] = []
    sorted.forEach((p, i) => {
        if (i > 0 && p - sorted[i - 1] > 1) out.push("gap")
        out.push(p)
    })
    return out
}

/**
 * Page navigation. Desktop: numbered pages with gaps. Phone: big previous/next buttons and a native
 * select in the middle to jump to any page.
 */
export default function Pagination({ page, totalPages, onChange, summary }: {
    page: number
    totalPages: number
    onChange: (page: number) => void
    summary?: React.ReactNode
}) {
    const t = useTranslations("pagination")
    const nav = useRef<HTMLElement>(null)
    if (totalPages <= 1 && !summary) return null

    // new page: back to the top of the list this navigation belongs to
    const go = (p: number) => {
        const next = Math.min(totalPages, Math.max(1, p))
        if (next === page) return
        onChange(next)
        const list = nav.current?.parentElement
        if (list && list.getBoundingClientRect().top < 0) list.scrollIntoView({ block: "start", behavior: "smooth" })
    }
    const arrow = "flex items-center justify-center gap-1 rounded-lg border border-border font-medium text-foreground transition-colors hover:bg-background disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"

    return (
        <nav ref={nav} aria-label={t("label")} className="flex flex-col gap-3 border-t border-border px-4 py-4 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-6">
            {summary && <span className="text-center text-foreground-muted sm:text-left">{summary}</span>}

            {totalPages > 1 && (
                <>
                    {/* phone */}
                    <div className="flex items-center gap-2 sm:hidden">
                        <button onClick={() => go(page - 1)} disabled={page <= 1} className={`${arrow} h-11 flex-1`}>
                            <ChevronLeft className="h-4 w-4" /> {t("previous")}
                        </button>
                        <select value={page} onChange={e => go(Number(e.target.value))} aria-label={t("jump")}
                            className="h-11 rounded-lg border border-border bg-surface px-3 text-center font-medium text-foreground">
                            {Array.from({ length: totalPages }, (_, i) => (
                                <option key={i + 1} value={i + 1}>{t("pageOf", { page: i + 1, total: totalPages })}</option>
                            ))}
                        </select>
                        <button onClick={() => go(page + 1)} disabled={page >= totalPages} className={`${arrow} h-11 flex-1`}>
                            {t("next")} <ChevronRight className="h-4 w-4" />
                        </button>
                    </div>

                    {/* desktop */}
                    <div className="hidden items-center gap-1 sm:flex">
                        <button onClick={() => go(page - 1)} disabled={page <= 1} aria-label={t("previous")} className={`${arrow} h-9 w-9`}>
                            <ChevronLeft className="h-4 w-4" />
                        </button>
                        {pageList(page, totalPages).map((p, i) => p === "gap" ? (
                            <span key={`g${i}`} className="px-1 text-foreground-subtle">…</span>
                        ) : (
                            <button key={p} onClick={() => go(p)} aria-current={p === page ? "page" : undefined}
                                className={`h-9 min-w-9 rounded-lg px-2 font-medium tabular-nums transition-colors cursor-pointer ${p === page ? "bg-primary text-white" : "text-foreground hover:bg-background"}`}>
                                {p}
                            </button>
                        ))}
                        <button onClick={() => go(page + 1)} disabled={page >= totalPages} aria-label={t("next")} className={`${arrow} h-9 w-9`}>
                            <ChevronRight className="h-4 w-4" />
                        </button>
                    </div>
                </>
            )}
        </nav>
    )
}

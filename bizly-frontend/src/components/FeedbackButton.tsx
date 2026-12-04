'use client'

import { useState } from "react"
import { usePathname } from "next/navigation"
import { useTranslations } from "next-intl"
import { MessageSquarePlus, X } from "lucide-react"
import { toast } from "sonner"
import { apiFetch } from "@/lib/api"
import { useApiError } from "@/lib/apiError"
import { supportWhatsApp } from "@/lib/support"

const MAX = 2000

// Beta: a suggestion or a problem goes straight to the Bizly team (read on the admin page),
// with the screen the person was on.
export default function FeedbackButton() {
    const t = useTranslations("feedback")
    const tCommon = useTranslations("common")
    const apiError = useApiError()
    const pathname = usePathname()
    const [open, setOpen] = useState(false)
    const [message, setMessage] = useState("")
    const [sending, setSending] = useState(false)
    const support = supportWhatsApp(t("supportMessage"))

    async function send(e: React.FormEvent) {
        e.preventDefault()
        if (!message.trim()) return
        setSending(true)
        try {
            const res = await apiFetch("/api/v1/feedback", { method: "POST", body: JSON.stringify({ message, page: pathname }) })
            if (!res.ok) return void toast.error(apiError(await res.json().catch(() => null), tCommon("unexpectedError")))
            toast.success(t("sent"))
            setMessage("")
            setOpen(false)
        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setSending(false)
        }
    }

    return (
        <>
            <button type="button" onClick={() => setOpen(true)} title={t("button")}
                className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-medium text-foreground-muted transition-colors hover:bg-background hover:text-foreground cursor-pointer">
                <MessageSquarePlus className="h-4 w-4" />
                <span className="hidden md:inline">{t("button")}</span>
            </button>
            {open && (
                <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={() => setOpen(false)}>
                    <form role="dialog" aria-modal="true" aria-labelledby="feedback-title" onSubmit={send} onClick={e => e.stopPropagation()}
                        className="w-full max-w-lg space-y-4 rounded-t-2xl border border-border bg-surface p-6 shadow-2xl sm:rounded-2xl">
                        <div className="flex items-start justify-between gap-3">
                            <div>
                                <h2 id="feedback-title" className="text-lg font-semibold text-foreground">{t("title")}</h2>
                                <p className="mt-1 text-sm text-foreground-muted">{t("hint")}</p>
                            </div>
                            <button type="button" onClick={() => setOpen(false)} aria-label={tCommon("close")}
                                className="rounded-lg p-1 text-foreground-muted hover:bg-background hover:text-foreground cursor-pointer">
                                <X className="h-5 w-5" />
                            </button>
                        </div>
                        <textarea autoFocus rows={5} maxLength={MAX} value={message} onChange={e => setMessage(e.target.value)}
                            placeholder={t("placeholder")} aria-label={t("title")}
                            className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-foreground-subtle focus:border-primary focus:outline-none" />
                        {support && (
                            <p className="text-sm text-foreground-muted">
                                {t.rich("urgent", { link: chunks => <a href={support} target="_blank" rel="noopener noreferrer" className="font-medium text-primary hover:underline">{chunks}</a> })}
                            </p>
                        )}
                        <div className="flex items-center justify-between gap-3">
                            <span className="text-xs text-foreground-subtle">{message.length}/{MAX}</span>
                            <button type="submit" disabled={sending || !message.trim()}
                                className="rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-50 cursor-pointer">
                                {sending ? t("sending") : t("send")}
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </>
    )
}

'use client'

import Link from "next/link"
import { useEffect, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { toast } from "sonner"
import AuthShell, { AuthField, PasswordInput, authButtonClass } from "@/components/AuthShell"
import { apiFetch } from "@/lib/api"
import { useApiError } from "@/lib/apiError"

// Opened from the one-time link support sends by WhatsApp: choose a new password, then sign in.
export default function ResetPage() {
    const { token } = useParams<{ token: string }>()
    const router = useRouter()
    const t = useTranslations("auth.newPassword")
    const tCommon = useTranslations("common")
    const apiError = useApiError()
    const [name, setName] = useState<string | null>(null)
    const [invalid, setInvalid] = useState(false)
    const [form, setForm] = useState({ password: "", confirm: "" })
    const [saving, setSaving] = useState(false)

    useEffect(() => {
        let ignore = false
        apiFetch(`/api/v1/password-reset/${encodeURIComponent(token)}`)
            .then(async res => {
                if (ignore) return
                if (res.ok) setName((await res.json()).name)
                else setInvalid(true)
            })
            .catch(() => { if (!ignore) setInvalid(true) })
        return () => { ignore = true }
    }, [token])

    async function submit(e: React.FormEvent) {
        e.preventDefault()
        if (form.password.length < 8) return void toast.error(t("tooShort"))
        if (form.password !== form.confirm) return void toast.error(t("mismatch"))
        setSaving(true)
        try {
            const res = await apiFetch(`/api/v1/password-reset/${encodeURIComponent(token)}`, {
                method: "POST",
                body: JSON.stringify({ password: form.password }),
            })
            if (!res.ok) {
                const data = await res.json().catch(() => null)
                if (res.status === 404) setInvalid(true)
                else toast.error(apiError(data, tCommon("unexpectedError")))
                return
            }
            toast.success(t("done"))
            router.push("/login")
        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setSaving(false)
        }
    }

    if (invalid) {
        return (
            <AuthShell title={t("invalidTitle")} subtitle={t("invalidBody")}>
                <Link href="/passwordreset" className="font-semibold text-primary hover:underline">{t("askAgain")}</Link>
            </AuthShell>
        )
    }
    if (name === null) return <AuthShell><p className="text-center text-sm text-foreground-muted">{t("loading")}</p></AuthShell>

    return (
        <AuthShell title={t("title", { name: name.split(" ")[0] })} subtitle={t("subtitle")}>
            <form onSubmit={submit} className="flex flex-col gap-5">
                <AuthField label={t("password")} htmlFor="new-password" hint={t("hint")}>
                    <PasswordInput id="new-password" autoComplete="new-password" required minLength={8} maxLength={72} autoFocus
                        value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} />
                </AuthField>
                <AuthField label={t("confirm")} htmlFor="confirm-password">
                    <PasswordInput id="confirm-password" autoComplete="new-password" required maxLength={72}
                        value={form.confirm} onChange={e => setForm({ ...form, confirm: e.target.value })} />
                </AuthField>
                <button type="submit" disabled={saving} className={`mt-2 ${authButtonClass}`}>{saving ? t("saving") : t("submit")}</button>
            </form>
        </AuthShell>
    )
}

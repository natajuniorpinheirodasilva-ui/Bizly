'use client'

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { useTranslations } from "next-intl"
import { apiFetch } from "@/lib/api"
import { useApiError } from "@/lib/apiError"
import RoleBadge from "@/components/RoleBadge"
import LocaleSwitcher from "@/components/LocaleSwitcher"
import ThisDevice from "@/components/ThisDevice"
import type { Role } from "@/components/Session"
import { Card, Field, inputClass, primaryButtonClass, secondaryButtonClass } from "./ui"

export default function AccountTab() {
    const t = useTranslations("settings.account")
    const tCommon = useTranslations("common")
    const apiError = useApiError()

    const [profile, setProfile] = useState({ name: "", email: "" })
    const [role, setRole] = useState<Role | null>(null)
    const [isLoading, setIsLoading] = useState(true)
    const [isSavingProfile, setIsSavingProfile] = useState(false)

    const [passwords, setPasswords] = useState({ currentPassword: "", newPassword: "", confirm: "" })
    const [isSavingPassword, setIsSavingPassword] = useState(false)
    const [isEndingOthers, setIsEndingOthers] = useState(false)

    useEffect(() => {
        let ignore = false
        async function load() {
            try {
                const res = await apiFetch("/api/v1/settings/account")
                if (ignore) return
                if (!res.ok) {
                    toast.error(t("loadFailed"))
                    return
                }
                const data = await res.json()
                if (ignore) return
                setProfile({ name: data.name, email: data.email })
                setRole(data.role)
            } catch {
                if (!ignore) toast.error(tCommon("unexpectedError"))
            } finally {
                if (!ignore) setIsLoading(false)
            }
        }
        load()
        return () => { ignore = true }
    }, [t, tCommon])

    async function saveProfile(e: React.FormEvent) {
        e.preventDefault()
        if (!profile.name.trim() || !profile.email.trim()) {
            toast.error(t("profileRequired"))
            return
        }

        setIsSavingProfile(true)
        try {
            const res = await apiFetch("/api/v1/settings/account", {
                method: "PUT",
                body: JSON.stringify(profile),
            })
            const data = await res.json().catch(() => null)
            if (!res.ok) {
                toast.error(apiError(data, t("profileFailed")))
                return
            }
            setProfile({ name: data.name, email: data.email })
            toast.success(t("profileSaved"))
        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setIsSavingProfile(false)
        }
    }

    async function savePassword(e: React.FormEvent) {
        e.preventDefault()
        if (passwords.newPassword.length < 8) {
            toast.error(t("passwordTooShort"))
            return
        }
        if (passwords.newPassword !== passwords.confirm) {
            toast.error(t("passwordMismatch"))
            return
        }

        setIsSavingPassword(true)
        try {
            const res = await apiFetch("/api/v1/settings/account/password", {
                method: "PUT",
                body: JSON.stringify({
                    currentPassword: passwords.currentPassword,
                    newPassword: passwords.newPassword,
                }),
            })
            if (!res.ok) {
                toast.error(apiError(await res.json().catch(() => null), t("passwordFailed")))
                return
            }
            setPasswords({ currentPassword: "", newPassword: "", confirm: "" })
            // the API also ends the other sessions of this user
            toast.success(t("passwordSavedOthers"))
        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setIsSavingPassword(false)
        }
    }

    async function logoutOthers() {
        setIsEndingOthers(true)
        try {
            const res = await apiFetch("/api/v1/auth/logout-others", { method: "POST" })
            const data = await res.json().catch(() => null)
            if (!res.ok) {
                toast.error(apiError(data, tCommon("unexpectedError")))
                return
            }
            toast.success(t("logoutOthersDone", { count: data?.ended ?? 0 }))
        } catch {
            toast.error(tCommon("unexpectedError"))
        } finally {
            setIsEndingOthers(false)
        }
    }

    return (
        <div className="space-y-6">
            <form onSubmit={saveProfile}>
                <Card
                    title={t("profileTitle")}
                    description={t("profileDescription")}
                    footer={
                        <button type="submit" disabled={isSavingProfile || isLoading} className={primaryButtonClass}>
                            {isSavingProfile ? tCommon("saving") : t("saveProfile")}
                        </button>
                    }
                >
                    {role && (
                        <p className="mb-4 flex items-center gap-2 text-sm text-foreground-muted">
                            {t("role")} <RoleBadge role={role} />
                        </p>
                    )}
                    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                        <Field label={t("fields.name")} htmlFor="acc-name">
                            <input id="acc-name" autoComplete="name" className={inputClass} disabled={isLoading} maxLength={120}
                                value={profile.name} onChange={e => setProfile({ ...profile, name: e.target.value })} />
                        </Field>
                        <Field label={t("fields.email")} htmlFor="acc-email" hint={t("emailHint")}>
                            <input id="acc-email" type="email" autoComplete="email" className={inputClass} disabled={isLoading}
                                value={profile.email} onChange={e => setProfile({ ...profile, email: e.target.value })} />
                        </Field>
                    </div>
                </Card>
            </form>

            <Card title={t("deviceTitle")} description={t("deviceDescription")}>
                <ThisDevice />
            </Card>

            <Card title={t("languageTitle")} description={t("languageDescription")}>
                <LocaleSwitcher className="text-foreground" />
            </Card>

            <form onSubmit={savePassword}>
                <Card
                    title={t("passwordTitle")}
                    description={t("passwordDescription")}
                    footer={
                        <button type="submit" disabled={isSavingPassword} className={primaryButtonClass}>
                            {isSavingPassword ? t("updating") : t("savePassword")}
                        </button>
                    }
                >
                    <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
                        <Field label={t("fields.currentPassword")} htmlFor="pw-current">
                            <input id="pw-current" type="password" autoComplete="current-password" required className={inputClass}
                                value={passwords.currentPassword}
                                onChange={e => setPasswords({ ...passwords, currentPassword: e.target.value })} />
                        </Field>
                        <Field label={t("fields.newPassword")} htmlFor="pw-new">
                            <input id="pw-new" type="password" autoComplete="new-password" required minLength={8} maxLength={72} className={inputClass}
                                value={passwords.newPassword}
                                onChange={e => setPasswords({ ...passwords, newPassword: e.target.value })} />
                        </Field>
                        <Field label={t("fields.confirmPassword")} htmlFor="pw-confirm">
                            <input id="pw-confirm" type="password" autoComplete="new-password" required className={inputClass}
                                value={passwords.confirm}
                                onChange={e => setPasswords({ ...passwords, confirm: e.target.value })} />
                        </Field>
                    </div>
                </Card>
            </form>

            <Card title={t("sessionsTitle")} description={t("sessionsDescription")}>
                <button type="button" onClick={logoutOthers} disabled={isEndingOthers} className={secondaryButtonClass}>
                    {isEndingOthers ? t("loggingOut") : t("logoutOthers")}
                </button>
            </Card>
        </div>
    )
}

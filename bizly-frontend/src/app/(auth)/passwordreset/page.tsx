'use client'

import Link from "next/link"
import { useTranslations } from "next-intl"
import AuthShell from "@/components/AuthShell"

// Password recovery needs an email service (TODO). Until then this page says so plainly.
export default function PasswordReset() {
    const t = useTranslations("auth.reset")

    return (
        <AuthShell title={t("title")} subtitle={t("unavailable")}>
            <Link href="/login" className="font-semibold text-primary hover:underline">{t("back")}</Link>
        </AuthShell>
    )
}

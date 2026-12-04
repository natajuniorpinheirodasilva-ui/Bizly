'use client'

import Link from "next/link"
import { MessageCircle } from "lucide-react"
import { useTranslations } from "next-intl"
import AuthShell, { authButtonClass } from "@/components/AuthShell"
import { supportWhatsApp } from "@/lib/support"

// No e-mail service yet: support sends a one-time link (made on the admin page) by WhatsApp.
export default function PasswordReset() {
    const t = useTranslations("auth.reset")
    const support = supportWhatsApp(t("supportMessage"))

    return (
        <AuthShell title={t("title")} subtitle={t("viaSupport")}>
            <div className="flex flex-col gap-4">
                {support && (
                    <a href={support} target="_blank" rel="noopener noreferrer" className={`flex items-center justify-center gap-2 ${authButtonClass}`}>
                        <MessageCircle className="h-5 w-5" /> {t("talkToSupport")}
                    </a>
                )}
                <Link href="/login" className="text-center font-semibold text-primary hover:underline">{t("back")}</Link>
            </div>
        </AuthShell>
    )
}

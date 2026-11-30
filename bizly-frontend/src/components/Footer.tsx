import { useTranslations } from "next-intl"

export default function Footer() {
    const t = useTranslations("footer")

    return (
        <footer className="border-t border-border py-4 text-center text-xs text-foreground-muted">
            {t("rights", { year: new Date().getFullYear() })}
        </footer>
    )
}

'use client'

import { useSyncExternalStore } from "react"
import { Monitor, Moon, Sun } from "lucide-react"
import { useTranslations } from "next-intl"
import Cookies from "js-cookie"
import { THEME_COOKIE, type Theme } from "@/lib/theme"

// One button that cycles system -> light -> dark. The choice lives on <html data-theme> (and a cookie
// so the server renders it next time); no attribute means "follow the device".
const next: Record<Theme, Theme> = { system: "light", light: "dark", dark: "system" }
const icons = { system: Monitor, light: Sun, dark: Moon }
const listeners = new Set<() => void>()

function current(): Theme {
    const v = document.documentElement.dataset.theme
    return v === "light" || v === "dark" ? v : "system"
}

function subscribe(cb: () => void) {
    listeners.add(cb)
    return () => { listeners.delete(cb) }
}

export default function ThemeToggle({ className = "" }: { className?: string }) {
    const t = useTranslations("theme")
    const theme = useSyncExternalStore(subscribe, current, () => "system" as Theme)
    const Icon = icons[theme]

    function cycle() {
        const n = next[theme]
        if (n === "system") {
            delete document.documentElement.dataset.theme
            Cookies.remove(THEME_COOKIE)
        } else {
            document.documentElement.dataset.theme = n
            Cookies.set(THEME_COOKIE, n, { expires: 365, sameSite: "lax" })
        }
        listeners.forEach(l => l())
    }

    const label = t("label", { theme: t(theme) })
    return (
        <button
            type="button"
            onClick={cycle}
            aria-label={label}
            title={label}
            className={`inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-foreground-muted transition-colors hover:bg-surface-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${className}`}
        >
            <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
    )
}

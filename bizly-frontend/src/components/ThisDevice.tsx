'use client'

import { useEffect, useState, useSyncExternalStore } from "react"
import { useTranslations } from "next-intl"
import { BellRing, Check, Download, Share } from "lucide-react"
import { toast } from "sonner"
import { disablePush, enablePush, isIOS, isStandalone, pushState, type PushState } from "@/lib/push"
import { promptInstall, useCanInstall } from "@/lib/install"

const PUSH_CHANGED = "bizly-push-changed"

// push state of this browser; null while checking
export function usePush() {
    const [state, setState] = useState<PushState | null>(null)
    const [busy, setBusy] = useState(false)
    const t = useTranslations("device")

    useEffect(() => {
        let ignore = false
        const check = () => pushState().then(s => { if (!ignore) setState(s) }).catch(() => { if (!ignore) setState("unsupported") })
        check()
        // the bell, the dashboard card and Settings each hold a copy: keep them in step
        window.addEventListener(PUSH_CHANGED, check)
        return () => {
            ignore = true
            window.removeEventListener(PUSH_CHANGED, check)
        }
    }, [])

    async function enable() {
        setBusy(true)
        try {
            await enablePush()
            setState("on")
            window.dispatchEvent(new Event(PUSH_CHANGED))
            toast.success(t("pushOnToast"))
        } catch (e) {
            const reason = e instanceof Error ? e.message : ""
            if (reason === "denied") {
                setState(Notification.permission === "denied" ? "denied" : "off")
                toast.error(t("pushDeniedToast"))
            } else {
                toast.error(reason === "off" ? t("pushUnavailable") : t("pushFailed"))
            }
        } finally {
            setBusy(false)
        }
    }

    async function disable() {
        setBusy(true)
        try {
            await disablePush()
            setState("off")
            window.dispatchEvent(new Event(PUSH_CHANGED))
        } finally {
            setBusy(false)
        }
    }

    return { state, busy, enable, disable }
}

const buttonClass = "inline-flex shrink-0 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors active:scale-95 disabled:opacity-50 cursor-pointer"
const primary = `${buttonClass} bg-primary text-white hover:bg-primary-hover`
const secondary = `${buttonClass} border border-border bg-surface text-foreground hover:bg-background`

function Row({ icon, title, text, action }: { icon: React.ReactNode; title: string; text: React.ReactNode; action?: React.ReactNode }) {
    return (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 gap-3">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">{icon}</span>
                <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">{title}</p>
                    <div className="mt-0.5 text-sm text-foreground-muted">{text}</div>
                </div>
            </div>
            {action}
        </div>
    )
}

type DeviceEnv = { ios: boolean; mobile: boolean; installed: boolean }
const noSubscribe = () => () => {}
let envCache: DeviceEnv | null = null
function deviceEnv() {
    envCache ??= { ios: isIOS(), mobile: isIOS() || /Android|Mobile/i.test(navigator.userAgent), installed: isStandalone() }
    return envCache
}

// browser-only facts; null on the server so the first render matches
export function useDeviceEnv() {
    return useSyncExternalStore(noSubscribe, deviceEnv, () => null)
}

// iPhone: Share → Add to Home Screen (there is no install prompt)
export function IOSInstallSteps() {
    const t = useTranslations("device")
    return (
        <ol className="mt-1 list-decimal space-y-1 pl-4">
            <li>{t.rich("iosStep1", { icon: () => <Share className="inline h-4 w-4 align-text-bottom" aria-label={t("share")} /> })}</li>
            <li>{t("iosStep2")}</li>
            <li>{t("iosStep3")}</li>
        </ol>
    )
}

// Settings → Account: notifications and installing the app, for the device in hand.
export default function ThisDevice() {
    const t = useTranslations("device")
    const push = usePush()
    const canInstall = useCanInstall()
    const env = useDeviceEnv()

    let pushText: React.ReactNode = t("pushChecking")
    let pushAction: React.ReactNode = null
    switch (push.state) {
        case "on":
            pushText = t("pushOn")
            pushAction = <button type="button" disabled={push.busy} onClick={push.disable} className={secondary}>{t("pushDisable")}</button>
            break
        case "off":
            pushText = t("pushOff")
            pushAction = <button type="button" disabled={push.busy} onClick={push.enable} className={primary}><BellRing className="h-4 w-4" />{t("pushEnable")}</button>
            break
        case "denied":
            pushText = t("pushDenied")
            break
        case "needs-install":
            pushText = t("pushNeedsInstall")
            break
        case "unsupported":
            pushText = t("pushUnsupported")
            break
    }

    let installText: React.ReactNode = null
    let installAction: React.ReactNode = null
    if (env?.installed) {
        installText = <span className="inline-flex items-center gap-1.5"><Check className="h-4 w-4 text-primary" />{t("installed")}</span>
    } else if (canInstall) {
        installText = t("installText")
        installAction = <button type="button" onClick={() => promptInstall()} className={primary}><Download className="h-4 w-4" />{t("install")}</button>
    } else if (env?.ios) {
        installText = <IOSInstallSteps />
    } else if (env) {
        installText = t("installMenu")
    }

    return (
        <div className="space-y-6">
            <Row icon={<BellRing className="h-4 w-4" />} title={t("pushTitle")} text={pushText} action={pushAction} />
            {installText && <Row icon={<Download className="h-4 w-4" />} title={t("installTitle")} text={installText} action={installAction} />}
        </div>
    )
}

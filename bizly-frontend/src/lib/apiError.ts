import { useTranslations } from "next-intl"

// Turns an API error body ({"code", "detail"}) into a message in the user's language.
// Unknown codes fall back to the API's English detail, then to the given fallback.
export function useApiError() {
    const t = useTranslations("errors")

    return (data: unknown, fallback: string): string => {
        const body = data as { code?: unknown; detail?: unknown } | null
        if (typeof body?.code === "string" && t.has(body.code)) {
            return t(body.code)
        }
        if (typeof body?.detail === "string") {
            return body.detail
        }
        return fallback
    }
}

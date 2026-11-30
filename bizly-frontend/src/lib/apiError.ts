import { useTranslations } from "next-intl"

type ErrorBody = { code?: unknown; detail?: unknown; params?: unknown } | null

// Turns an API error body ({"code", "detail", "params"?}) into a message in the user's language.
// params fill the placeholders of the translation (e.g. {name}, {start}).
// Unknown codes fall back to the API's English detail, then to the given fallback.
export function useApiError() {
    const t = useTranslations("errors")

    return (data: unknown, fallback: string): string => {
        const body = data as ErrorBody
        if (typeof body?.code === "string" && t.has(body.code)) {
            const params = body.params && typeof body.params === "object" ? body.params as Record<string, string> : undefined
            return t(body.code, params)
        }
        if (typeof body?.detail === "string") {
            return body.detail
        }
        return fallback
    }
}

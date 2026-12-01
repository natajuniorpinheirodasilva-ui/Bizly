export function makeFormatters(currency: string, locale: string) {
    const money = new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 2 })
    const moneyRound = new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 0 })
    const moneyCompact = new Intl.NumberFormat(locale, {
        style: "currency", currency, notation: "compact", maximumFractionDigits: 1,
    })
    const count = new Intl.NumberFormat(locale)

    return {
        money: (v: number) => money.format(v),
        // axis ticks: whole units under 10k, compact above
        moneyAxis: (v: number) => (Math.abs(v) >= 10_000 ? moneyCompact.format(v) : moneyRound.format(v)),
        moneyCompact: (v: number) => moneyCompact.format(v),
        count: (v: number) => count.format(v),
    }
}

export type Formatters = ReturnType<typeof makeFormatters>

// "2026-06" -> "jun. 26" / "Jun 26"
export function monthLabel(key: string, locale: string) {
    const [y, m] = key.split("-").map(Number)
    return new Date(y, m - 1, 1).toLocaleDateString(locale, { month: "short", year: "2-digit" })
}

// 0 = Sunday, same convention as the API
export function dayLabel(day: number, locale: string) {
    // 2024-01-07 was a Sunday
    return new Date(2024, 0, 7 + day).toLocaleDateString(locale, { weekday: "short" })
}

// wa.me needs the country code; a Brazilian number is usually saved without it
export function whatsappNumber(phone: string, currency: string) {
    const digits = phone.replace(/\D/g, "")
    return currency === "BRL" && (digits.length === 10 || digits.length === 11) ? "55" + digits : digits
}

// Bizly's support WhatsApp (digits with country code), set at build time; no number = no button.
const number = (process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP ?? "").replace(/\D/g, "")

export function supportWhatsApp(text: string): string | null {
    return number ? `https://wa.me/${number}?text=${encodeURIComponent(text)}` : null
}

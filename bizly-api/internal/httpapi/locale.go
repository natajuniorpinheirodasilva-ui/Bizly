package httpapi

// Keep in sync with the users.locale CHECK constraint and the frontend's locales.
const defaultLocale = "en"

var supportedLocales = map[string]bool{"en": true, "pt-BR": true}

// normalizeLocale returns a supported locale, falling back to the default.
func normalizeLocale(l string) string {
	if supportedLocales[l] {
		return l
	}
	return defaultLocale
}

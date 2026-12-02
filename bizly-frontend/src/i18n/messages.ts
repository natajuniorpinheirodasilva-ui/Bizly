import type { AbstractIntlMessages } from "next-intl"

// Messages sent to every page leave out the platform admin's: their text would tell anyone the area exists.
// The admin page gets the full set from its own layout (src/app/admin-area/layout.tsx).
export function publicMessages(messages: AbstractIntlMessages): AbstractIntlMessages {
    const rest = { ...messages }
    delete rest.admin
    if (rest.errors && typeof rest.errors === "object") {
        const errors = { ...rest.errors }
        delete errors.admin
        rest.errors = errors
    }
    return rest
}

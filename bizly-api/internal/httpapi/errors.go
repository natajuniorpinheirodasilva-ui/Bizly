package httpapi

import "errors"

// apiError is what clients receive as {"code": ..., "detail": ...}.
// Code is stable and is what the frontend translates; Detail is the English fallback.
// Never change an existing code: add a new one instead.
type apiError struct {
	Code   string
	Detail string
}

func (e apiError) Error() string { return e.Detail }

var (
	errInternal         = apiError{"internal_error", "Internal server error"}
	errNotAuthenticated = apiError{"not_authenticated", "Not authenticated"}
	errInvalidBody      = apiError{"invalid_body", "Invalid request body"}
	errInvalidEmail     = apiError{"invalid_email", "Invalid email"}
	errInvalidCurrency  = apiError{"invalid_currency", "Invalid currency"}
	errInvalidLocale    = apiError{"invalid_locale", "Invalid language"}

	errInvalidCredentials = apiError{"auth.invalid_credentials", "Invalid credentials"}
	errUserEmailTaken     = apiError{"auth.email_taken", "User with this email already exists"}
	errPasswordTooShort   = apiError{"auth.password_too_short", "Please, insert a longer password"}
	errPasswordTooLong    = apiError{"auth.password_too_long", "Please, insert a shorter password"}
	errSignupNameRequired = apiError{"auth.name_required", "Name and company name are required"}
	errSignupNameTooLong  = apiError{"auth.name_too_long", "Name and company name must be at most 120 characters"}
	errUserNotFound       = apiError{"auth.user_not_found", "User not found"}

	errClientNotFound        = apiError{"client.not_found", "Client not found"}
	errClientEmailTaken      = apiError{"client.email_taken", "A client with this email already exists"}
	errClientNameRequired    = apiError{"client.name_required", "Name cannot be empty"}
	errClientNameTooLong     = apiError{"client.name_too_long", "Please, insert a shorter name"}
	errClientContactRequired = apiError{"client.contact_required", "Please, provide at least one contact method"}
	errClientInvalidStatus   = apiError{"client.invalid_status", "Invalid status"}

	errSubscriptionInactive = apiError{"subscription.inactive", "Your subscription is inactive. Choose a plan to keep making changes."}
	errSubscriptionNotFound = apiError{"subscription.not_found", "Subscription not found"}
)

// asAPIError keeps an apiError as is and hides anything else behind errInternal.
func asAPIError(err error) apiError {
	var ae apiError
	if errors.As(err, &ae) {
		return ae
	}
	return errInternal
}

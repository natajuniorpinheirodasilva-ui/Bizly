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
	errForbidden        = apiError{"forbidden", "Only the owner or an admin can do this"}

	errInvalidCredentials = apiError{"auth.invalid_credentials", "Invalid credentials"}
	errUserEmailTaken     = apiError{"auth.email_taken", "User with this email already exists"}
	errPasswordTooShort   = apiError{"auth.password_too_short", "Please, insert a longer password"}
	errPasswordTooLong    = apiError{"auth.password_too_long", "Please, insert a shorter password"}
	errSignupNameRequired = apiError{"auth.name_required", "Name and company name are required"}
	errSignupNameTooLong  = apiError{"auth.name_too_long", "Name and company name must be at most 120 characters"}
	errAccessRevoked      = apiError{"auth.access_revoked", "You no longer have access to this business"}
	errNoCompany          = apiError{"auth.no_company", "Your account is not part of any business anymore"}
	errTooManyAttempts    = apiError{"auth.too_many_attempts", "Too many attempts. Wait a few minutes and try again"}
	errUserNotFound       = apiError{"auth.user_not_found", "User not found"}

	errClientNotFound        = apiError{"client.not_found", "Client not found"}
	errClientEmailTaken      = apiError{"client.email_taken", "A client with this email already exists"}
	errClientNameRequired    = apiError{"client.name_required", "Name cannot be empty"}
	errClientNameTooLong     = apiError{"client.name_too_long", "Please, insert a shorter name"}
	errClientContactRequired = apiError{"client.contact_required", "Please, provide at least one contact method"}
	errClientInvalidStatus   = apiError{"client.invalid_status", "Invalid status"}
	errStaffScheduleInvalid  = apiError{"staff.schedule_invalid", "Check the hours: start before end, break inside the working hours"}
	errStaffTimeOffInvalid   = apiError{"staff.time_off_invalid", "Check the dates: the end can't be before the start (up to one year)"}
	errBookingSlugInvalid    = apiError{"booking.slug_invalid", "Use 3 to 40 lower-case letters, numbers and hyphens"}
	errBookingSlugTaken      = apiError{"booking.slug_taken", "This address is already in use"}
	errAppointmentNotYours   = apiError{"appointment.not_yours", "You can only change your own appointments"}
	errNotFound              = apiError{"not_found", "Not found"}
	errAdminHeader           = apiError{"admin.bad_request", "Missing admin request header"}
	errAdminStepUp           = apiError{"admin.step_up_required", "Enter the 6-digit code to open the admin area"}
	errAdminBadCode          = apiError{"admin.bad_code", "Invalid or already used code"}
	errAdminInvalid          = apiError{"admin.invalid", "Invalid plan, status or date"}
	errAdminReason           = apiError{"admin.reason_required", "Write a reason (3 to 500 characters)"}
	errAdminUserNotFound     = apiError{"admin.user_not_found", "No account with this e-mail"}
	errClientNotesTooLong    = apiError{"client.notes_too_long", "Notes can have at most 1000 characters"}
	// 409 with params.name: another client has this phone; resend with confirmDuplicatePhone to save anyway
	errClientPhoneExists = apiError{"client.phone_exists", "Another client already has this phone"}

	errServiceNotFound           = apiError{"service.not_found", "Service not found"}
	errServiceNameRequired       = apiError{"service.name_required", "Service name is required"}
	errServiceNameTooLong        = apiError{"service.name_too_long", "Service name must have at most 120 characters"}
	errServiceDescriptionTooLong = apiError{"service.description_too_long", "Description must have at most 500 characters"}
	errServiceInvalidDuration    = apiError{"service.invalid_duration", "Duration must be between 5 and 480 minutes"}
	errServiceInvalidPrice       = apiError{"service.invalid_price", "Price must be between 0 and 1,000,000"}

	errAppointmentNotFound          = apiError{"appointment.not_found", "Appointment not found"}
	errAppointmentClientRequired    = apiError{"appointment.client_required", "Choose a client or type a name"}
	errAppointmentClientNameTooLong = apiError{"appointment.client_name_too_long", "Client name must have at most 120 characters"}
	errAppointmentInvalidDateTime   = apiError{"appointment.invalid_datetime", "Invalid date or time. Use YYYY-MM-DD and HH:MM"}
	errAppointmentInvalidDuration   = apiError{"appointment.invalid_duration", "Duration must be between 5 and 480 minutes"}
	errAppointmentInvalidPrice      = apiError{"appointment.invalid_price", "Price must be between 0 and 1,000,000"}
	errAppointmentInvalidStatus     = apiError{"appointment.invalid_status", "Invalid status"}
	errAppointmentNotesTooLong      = apiError{"appointment.notes_too_long", "Notes must have at most 1000 characters"}
	errAppointmentServiceInactive   = apiError{"appointment.service_inactive", "This service is deactivated"}
	errAppointmentConflict          = apiError{"appointment.conflict", "This time overlaps with another appointment of this professional"}
	errAppointmentSlotTaken         = apiError{"appointment.slot_taken", "This time was just booked by someone else. Pick another time"}
	errAppointmentClosedDay         = apiError{"appointment.closed_day", "Your business is closed on this day"}
	errAppointmentOutsideHours      = apiError{"appointment.outside_hours", "Outside business hours"}
	errAppointmentOutsideStaffHours = apiError{"appointment.outside_staff_hours", "The professional doesn't work at this time"}
	errFeedbackEmpty                = apiError{"feedback.empty", "Write your message"}
	errFeedbackTooLong              = apiError{"feedback.too_long", "Message too long (max 2000 characters)"}
	errFeedbackTooMany              = apiError{"feedback.too_many", "Too many messages today; try again tomorrow"}
	errPushOff                      = apiError{"push.off", "Notifications are not available"}
	errPushInvalid                  = apiError{"push.invalid", "This browser's notification subscription is not valid"}
	errManageNotFound               = apiError{"manage.not_found", "Appointment not found; ask the business for a new link"}
	errManageClosed                 = apiError{"manage.closed", "This appointment can no longer be changed online"}
	errPasswordResetInvalid         = apiError{"password_reset.invalid", "This link is invalid, expired or was already used; ask for a new one"}
	errAppointmentInvalidRange      = apiError{"appointment.invalid_range", "Invalid period. Use start and end as YYYY-MM-DD, with end after start"}
	errAppointmentRangeTooLong      = apiError{"appointment.range_too_long", "The period can't be longer than 93 days"}
	errStaffNotFound                = apiError{"staff.not_found", "Professional not found in this business"}

	errHoursInvalidDay   = apiError{"hours.invalid_day", "Day of week must be between 0 (Sunday) and 6 (Saturday)"}
	errHoursDuplicateDay = apiError{"hours.duplicate_day", "Each day can only appear once"}
	errHoursInvalidTime  = apiError{"hours.invalid_time", "Time must be in HH:MM format"}
	errHoursOpenAfter    = apiError{"hours.open_after_close", "Opening time must be before closing time"}

	errTeamInvalidRole        = apiError{"team.invalid_role", "Role must be ADMIN or STAFF"}
	errTeamAlreadyMember      = apiError{"team.already_member", "This person is already part of your team"}
	errTeamEmailInUse         = apiError{"team.email_in_use", "This email already has a Bizly account. Invite another email"}
	errTeamPlanLimit          = apiError{"team.plan_limit", "Your plan allows up to {max} professionals"}
	errTeamCannotChangeOwner  = apiError{"team.cannot_change_owner", "The owner can't be changed or removed"}
	errTeamCannotChangeSelf   = apiError{"team.cannot_change_self", "You can't change or remove yourself"}
	errTeamMemberNotFound     = apiError{"team.member_not_found", "Team member not found"}
	errTeamInviteNotFound     = apiError{"team.invitation_not_found", "Invitation not found"}
	errTeamInviteInvalid      = apiError{"team.invitation_invalid", "This invitation link is invalid, expired or was already used"}
	errTeamInviteNameRequired = apiError{"team.name_required", "Name is required"}
	errTeamInviteNameTooLong  = apiError{"team.name_too_long", "Name must have at most 120 characters"}

	errTransactionNotFound            = apiError{"transaction.not_found", "Entry not found"}
	errTransactionInvalidType         = apiError{"transaction.invalid_type", "Type must be INCOME or EXPENSE"}
	errTransactionInvalidCategory     = apiError{"transaction.invalid_category", "Invalid category for this type"}
	errTransactionDescriptionRequired = apiError{"transaction.description_required", "Description is required"}
	errTransactionDescriptionTooLong  = apiError{"transaction.description_too_long", "Description must have at most 200 characters"}
	errTransactionInvalidAmount       = apiError{"transaction.invalid_amount", "Amount must be greater than 0 and at most 10,000,000"}
	errTransactionInvalidDate         = apiError{"transaction.invalid_date", "Invalid date. Use YYYY-MM-DD"}
	errTransactionInvalidRange        = apiError{"transaction.invalid_range", "Invalid period. Use from and to as YYYY-MM-DD, with to after from"}

	errAnalyticsInvalidPeriod = apiError{"analytics.invalid_period", "Period must be 3, 6 or 12 months"}

	errCommissionInvalidPercent = apiError{"commission.invalid_percent", "Commission must be between 0% and 100%"}
	errCommissionOwnerOnly      = apiError{"commission.owner_only", "Only the owner can change commissions"}
	errCommissionInvalidDate    = apiError{"commission.invalid_date", "Invalid date. Use YYYY-MM-DD"}
	errCommissionInvalidRange   = apiError{"commission.invalid_range", "Invalid period. Use from and to as YYYY-MM-DD, at most one year"}

	errPlanFeatureUnavailable = apiError{"plan.feature_unavailable", "Your plan doesn't include this feature"}

	errExportRangeTooLong = apiError{"export.range_too_long", "Your plan allows up to {max} days per export"}
	errExportInvalidRange = apiError{"export.invalid_range", "Invalid period. Use YYYY-MM-DD, with the end after the start"}
	errExportBusy         = apiError{"export.busy", "Too many exports right now. Try again in a few seconds"}
	errExportDailyLimit   = apiError{"export.daily_limit", "You reached the limit of {max} exports per day of your plan"}

	errCompanyNotFound        = apiError{"company.not_found", "Company not found"}
	errCompanyNameRequired    = apiError{"company.name_required", "Business name is required"}
	errCompanyNameTooLong     = apiError{"company.name_too_long", "Business name must have at most 120 characters"}
	errCompanyFieldTooLong    = apiError{"company.field_too_long", "Phone and tax ID can have up to 30 characters; address and website up to 200"}
	errCompanyInvalidTimezone = apiError{"company.invalid_timezone", "Invalid time zone"}
	errCompanyInvalidDuration = apiError{"company.invalid_duration", "Default length must be between 5 and 480 minutes"}

	errBookingNotFound        = apiError{"booking.not_found", "This booking page doesn't exist or is turned off"}
	errBookingInvalidSettings = apiError{"booking.invalid_settings", "Invalid online booking settings"}
	errBookingInvalidDate     = apiError{"booking.invalid_date", "This day can't be booked"}
	errBookingServiceNotFound = apiError{"booking.service_not_found", "Service not found"}
	errBookingStaffNotFound   = apiError{"booking.staff_not_found", "Professional not found"}
	errBookingSlotUnavailable = apiError{"booking.slot_unavailable", "This time is no longer available. Pick another one"}
	errBookingSlotTaken       = apiError{"booking.slot_taken", "Someone just booked this time. Pick another one"}
	errBookingNameRequired    = apiError{"booking.name_required", "Enter your name"}
	errBookingNameTooLong     = apiError{"booking.name_too_long", "Name must have at most 120 characters"}
	errBookingContactRequired = apiError{"booking.contact_required", "Enter a phone number or an email"}
	errBookingInvalidPhone    = apiError{"booking.invalid_phone", "Invalid phone number"}
	errBookingUnavailable     = apiError{"booking.unavailable", "Online booking isn't available right now. Contact the business"}
	errBookingOverageTrial    = apiError{"booking.overage_trial", "Pay as you go needs a paid plan. Subscribe to keep taking online bookings"}
	errBookingTooManyRequests = apiError{"booking.too_many_requests", "Too many attempts. Wait a few minutes and try again"}
	// turning online booking on without what the public page needs (bookingready.go)
	errBookingNeedsHours   = apiError{"booking.needs_hours", "Set your business hours before turning on online booking"}
	errBookingNeedsService = apiError{"booking.needs_service", "Add at least one active service before turning on online booking"}
	errBookingNeedsStaff   = apiError{"booking.needs_staff", "Pick at least one professional who takes clients"}
	// a change that would leave online booking on but unable to take bookings
	errBookingKeepHours   = apiError{"booking.keep_hours", "Online booking is on: keep at least one open day, or turn online booking off first"}
	errBookingKeepService = apiError{"booking.keep_service", "Online booking is on: keep at least one active service, or turn online booking off first"}
	errBookingKeepStaff   = apiError{"booking.keep_staff", "Online booking is on and this is the last professional who takes clients: pick someone else or turn online booking off first"}

	errAccountNameRequired  = apiError{"account.name_required", "Name is required"}
	errAccountNameTooLong   = apiError{"account.name_too_long", "Name must have at most 120 characters"}
	errAccountWrongPassword = apiError{"account.wrong_password", "Current password is incorrect"}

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

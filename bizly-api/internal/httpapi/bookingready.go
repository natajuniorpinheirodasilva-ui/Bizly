package httpapi

import (
	"context"
	"net/http"

	"github.com/jackc/pgx/v5"
)

// The public booking page needs business hours, an active service and a professional who takes clients.
// Without any of them it only says "contact the business", so online booking can't be turned on without
// them, and while it is on, the last one of each can't be taken away.

type bookingGaps struct {
	hours, service, staff bool // true = missing
}

// loadBookingGaps runs inside WithTenant (business_hours and services have RLS; memberships and
// companies are filtered by id).
func loadBookingGaps(ctx context.Context, tx pgx.Tx, companyID string) (enabled bool, g bookingGaps, err error) {
	err = tx.QueryRow(ctx, `
		SELECT booking_enabled,
		       NOT EXISTS (SELECT 1 FROM business_hours),
		       NOT EXISTS (SELECT 1 FROM services WHERE is_active),
		       NOT EXISTS (SELECT 1 FROM memberships WHERE company_id = $1 AND removed_at IS NULL AND bookable)
		FROM companies WHERE id = $1`, companyID).Scan(&enabled, &g.hours, &g.service, &g.staff)
	return enabled, g, err
}

// ensureBookingReady is called at the end of a transaction that changed hours, services, staff or the
// booking switch: if online booking is (now) on and something is missing, it returns an *httpError so the
// whole change rolls back. turningOn picks the message: "set it up first" vs "keep at least one".
func ensureBookingReady(ctx context.Context, tx pgx.Tx, companyID string, turningOn bool) error {
	enabled, g, err := loadBookingGaps(ctx, tx, companyID)
	if err != nil || !enabled {
		return err
	}
	switch {
	case g.hours && turningOn:
		return newHTTPError(http.StatusBadRequest, errBookingNeedsHours)
	case g.hours:
		return newHTTPError(http.StatusConflict, errBookingKeepHours)
	case g.service && turningOn:
		return newHTTPError(http.StatusBadRequest, errBookingNeedsService)
	case g.service:
		return newHTTPError(http.StatusConflict, errBookingKeepService)
	case g.staff && turningOn:
		return newHTTPError(http.StatusBadRequest, errBookingNeedsStaff)
	case g.staff:
		return newHTTPError(http.StatusConflict, errBookingKeepStaff)
	}
	return nil
}

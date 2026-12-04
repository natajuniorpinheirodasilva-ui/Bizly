package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"
	"github.com/jackc/pgx/v5"
)

// Web push: a phone or browser where someone turned on notifications gets one when a client books
// through the public link. push_subscriptions has no RLS: always filtered by the token's ids.

type pushConfig struct {
	publicKey, privateKey, subject string
	client                         *http.Client
}

const (
	pushMaxPerUser = 10               // oldest devices dropped beyond this
	pushTTL        = 12 * 60 * 60     // seconds the push service keeps an undelivered message
	pushTimeout    = 30 * time.Second // whole fan-out for one booking
)

// EnableWebPush turns notifications on; empty keys = off (GET /push/key answers 404).
func (s *Server) EnableWebPush(publicKey, privateKey, subject string) {
	if publicKey == "" || privateKey == "" {
		return
	}
	s.push = &pushConfig{publicKey: publicKey, privateKey: privateKey, subject: subject,
		client: &http.Client{Timeout: 10 * time.Second}}
}

// handlePushKey: GET /push/key → {"publicKey"} for PushManager.subscribe.
func (s *Server) handlePushKey(w http.ResponseWriter, _ *http.Request) {
	if s.push == nil {
		writeError(w, http.StatusNotFound, errPushOff)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"publicKey": s.push.publicKey})
}

// Push services the browsers use. The server POSTs to the endpoint, so anything else is refused
// (otherwise a signed-in user could make the API call internal addresses).
var pushHosts = []string{
	"fcm.googleapis.com", "updates.push.services.mozilla.com", ".push.services.mozilla.com",
	".notify.windows.com", "web.push.apple.com", ".push.apple.com",
}

func validPushEndpoint(raw string) bool {
	if len(raw) > 1000 {
		return false
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Port() != "" {
		return false
	}
	host := strings.ToLower(u.Hostname())
	for _, h := range pushHosts {
		if host == h || (strings.HasPrefix(h, ".") && strings.HasSuffix(host, h)) {
			return true
		}
	}
	return false
}

type pushSubscriptionInput struct {
	Endpoint       string `json:"endpoint"`
	ExpirationTime *int64 `json:"expirationTime"` // sent by the browser's toJSON(); unused
	Keys           struct {
		P256dh string `json:"p256dh"`
		Auth   string `json:"auth"`
	} `json:"keys"`
}

// handlePushSubscribe: POST /push/subscriptions (PushSubscription.toJSON()) → 204.
// The same browser signing in to another account moves the subscription to it.
func (s *Server) handlePushSubscribe(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if s.push == nil {
		writeError(w, http.StatusNotFound, errPushOff)
		return
	}
	var in pushSubscriptionInput
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	if !validPushEndpoint(in.Endpoint) || in.Keys.P256dh == "" || len(in.Keys.P256dh) > 200 ||
		in.Keys.Auth == "" || len(in.Keys.Auth) > 100 {
		writeError(w, http.StatusBadRequest, errPushInvalid)
		return
	}
	ctx := r.Context()
	err := pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `
			INSERT INTO push_subscriptions (company_id, user_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4, $5)
			ON CONFLICT (endpoint) DO UPDATE SET company_id = $1, user_id = $2, p256dh = $4, auth = $5, created_at = now()`,
			claims.CompanyID, claims.Subject, in.Endpoint, in.Keys.P256dh, in.Keys.Auth)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `
			DELETE FROM push_subscriptions WHERE user_id = $1 AND id NOT IN (
				SELECT id FROM push_subscriptions WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2)`,
			claims.Subject, pushMaxPerUser)
		return err
	})
	if err != nil {
		s.logger.Error("push subscribe", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// handlePushUnsubscribe: DELETE /push/subscriptions {"endpoint"} → 204 (only the caller's own).
func (s *Server) handlePushUnsubscribe(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	var in struct {
		Endpoint string `json:"endpoint"`
	}
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	if _, err := s.db.Exec(r.Context(), "DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2",
		in.Endpoint, claims.Subject); err != nil {
		s.logger.Error("push unsubscribe", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// Kinds of bookingEvent; also the notifications.kind values.
const (
	eventBooking    = "booking"    // a client booked through the link
	eventCancel     = "cancel"     // the client cancelled through their link
	eventReschedule = "reschedule" // the client moved it through their link
)

// bookingEvent is something a client did through the public link, times in the company's zone.
type bookingEvent struct {
	kind                   string
	companyID, staffID     string
	client, service, staff string
	start                  time.Time
	oldStart               time.Time // reschedule only
}

type pushMessage struct {
	Title string `json:"title"`
	Body  string `json:"body"`
	URL   string `json:"url"`
	Tag   string `json:"tag"`
}

// notifyBookingEvent sends in the background to the professional and the company's owners and admins.
// Failures are only logged: the change is already saved.
func (s *Server) notifyBookingEvent(b bookingEvent) {
	if s.push == nil {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), pushTimeout)
		defer cancel()
		rows, err := s.db.Query(ctx, `
			SELECT p.endpoint, p.p256dh, p.auth, u.locale
			FROM push_subscriptions p
			JOIN memberships m ON m.user_id = p.user_id AND m.company_id = p.company_id
			JOIN users u ON u.id = p.user_id
			WHERE p.company_id = $1 AND (p.user_id = $2 OR m.role IN ('OWNER', 'ADMIN'))`,
			b.companyID, b.staffID)
		if err != nil {
			s.logger.Error("push: recipients", "err", err)
			return
		}
		type target struct {
			sub    webpush.Subscription
			locale string
		}
		targets, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (target, error) {
			var t target
			err := row.Scan(&t.sub.Endpoint, &t.sub.Keys.P256dh, &t.sub.Keys.Auth, &t.locale)
			return t, err
		})
		if err != nil {
			s.logger.Error("push: recipients scan", "err", err)
			return
		}
		for _, t := range targets {
			msg, _ := json.Marshal(bookingPushMessage(b, t.locale))
			s.sendPush(ctx, &t.sub, msg)
		}
	}()
}

func (s *Server) sendPush(ctx context.Context, sub *webpush.Subscription, msg []byte) {
	resp, err := webpush.SendNotificationWithContext(ctx, msg, sub, &webpush.Options{
		HTTPClient: s.push.client, Subscriber: s.push.subject, TTL: pushTTL, Urgency: webpush.UrgencyHigh,
		VAPIDPublicKey: s.push.publicKey, VAPIDPrivateKey: s.push.privateKey,
	})
	if err != nil {
		s.logger.Warn("push: send", "err", err)
		return
	}
	resp.Body.Close()
	switch {
	case resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusGone:
		// the browser dropped the subscription (app uninstalled, permission removed)
		if _, err := s.db.Exec(ctx, "DELETE FROM push_subscriptions WHERE endpoint = $1", sub.Endpoint); err != nil {
			s.logger.Warn("push: drop expired", "err", err)
		} else {
			s.logger.Info("push: subscription gone, removed", "status", resp.StatusCode)
		}
	case resp.StatusCode >= 400:
		s.logger.Warn("push: rejected", "status", resp.StatusCode)
	}
}

var (
	weekdaysPT = [7]string{"dom", "seg", "ter", "qua", "qui", "sex", "sáb"}
	monthsEN   = [12]string{"Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"}
)

func whenPT(t time.Time) string {
	return fmt.Sprintf("%s, %s às %s", weekdaysPT[t.Weekday()], t.Format("02/01"), t.Format("15:04"))
}

func whenEN(t time.Time) string {
	return fmt.Sprintf("%s, %s %d at %s", t.Weekday().String()[:3], monthsEN[t.Month()-1], t.Day(), t.Format("15:04"))
}

func bookingPushMessage(b bookingEvent, locale string) pushMessage {
	m := pushMessage{URL: "/dashboard/schedule?date=" + b.start.Format(dateLayout), Tag: b.kind}
	pt := normalizeLocale(locale) == "pt-BR"
	when, with := whenEN(b.start), "with"
	if pt {
		when, with = whenPT(b.start), "com"
	}
	switch {
	case b.kind == eventCancel && pt:
		m.Title = "Cliente cancelou"
	case b.kind == eventCancel:
		m.Title = "Client cancelled"
	case b.kind == eventReschedule && pt:
		m.Title = "Cliente remarcou"
		when = whenPT(b.oldStart) + " → " + when
	case b.kind == eventReschedule:
		m.Title = "Client rescheduled"
		when = whenEN(b.oldStart) + " → " + when
	case pt:
		m.Title = "Novo agendamento pelo link"
	default:
		m.Title = "New booking from your link"
	}
	m.Body = fmt.Sprintf("%s · %s\n%s %s %s", b.client, b.service, when, with, b.staff)
	return m
}

package httpapi

import (
	"context"
	"errors"
	"math"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"bizly-api/internal/database"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// Online booking: a public page where clients pick a service, a professional (or anyone), a day and a
// free time. Generic: it works for any business that books appointments, not only barbershops.
// The public routes have no token: the company comes from its slug, and everything runs inside
// WithTenant(company id), so RLS still applies.

var bookingSteps = map[int]bool{10: true, 15: true, 20: true, 30: true, 60: true}

// ---------- rate limiting (public routes) ----------

// rateLimiter allows `limit` hits per key in a sliding `window`. In memory, per server instance.
type rateLimiter struct {
	mu     sync.Mutex
	hits   map[string][]time.Time
	limit  int
	window time.Duration
	now    func() time.Time
	off    bool // NO_RATE_LIMITS, local tests only
}

func newRateLimiter(limit int, window time.Duration) *rateLimiter {
	return &rateLimiter{hits: map[string][]time.Time{}, limit: limit, window: window, now: time.Now}
}

func (l *rateLimiter) allow(key string) bool {
	if l.off {
		return true
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	cutoff := now.Add(-l.window)
	// keep the map small: drop everyone's old hits now and then
	if len(l.hits) > 10_000 {
		for k, ts := range l.hits {
			if len(ts) == 0 || ts[len(ts)-1].Before(cutoff) {
				delete(l.hits, k)
			}
		}
	}
	recent := l.hits[key][:0]
	for _, t := range l.hits[key] {
		if t.After(cutoff) {
			recent = append(recent, t)
		}
	}
	if len(recent) >= l.limit {
		l.hits[key] = recent
		return false
	}
	l.hits[key] = append(recent, now)
	return true
}

// ---------- availability ----------

type busyInterval struct{ start, end time.Time }

type bookingSlot struct {
	Time  string   // HH:MM, company time zone
	staff []string // professionals free at this time
}

// computeSlots lists the start times of a day where at least one of `staff` is free for `duration`.
// day is midnight in the company's time zone; open/close are "HH:MM"; earliest is the first allowed start
// (now + lead time). busy holds each professional's active appointments that touch the day.
func computeSlots(day time.Time, open, close string, duration, step time.Duration, staff []string,
	busy map[string][]busyInterval, earliest time.Time) []bookingSlot {
	openAt, err1 := time.ParseInLocation(dateLayout+" "+timeLayout, day.Format(dateLayout)+" "+open, day.Location())
	closeAt, err2 := time.ParseInLocation(dateLayout+" "+timeLayout, day.Format(dateLayout)+" "+close, day.Location())
	if err1 != nil || err2 != nil || step <= 0 || duration <= 0 {
		return nil
	}
	var slots []bookingSlot
	for start := openAt; !start.Add(duration).After(closeAt); start = start.Add(step) {
		if start.Before(earliest) {
			continue
		}
		end := start.Add(duration)
		var free []string
		for _, id := range staff {
			taken := false
			for _, b := range busy[id] {
				if start.Before(b.end) && b.start.Before(end) { // [start, end) overlaps [b.start, b.end)
					taken = true
					break
				}
			}
			if !taken {
				free = append(free, id)
			}
		}
		if len(free) > 0 {
			slots = append(slots, bookingSlot{Time: start.Format(timeLayout), staff: free})
		}
	}
	return slots
}

// ---------- settings (owner/admin) ----------

type bookingStaff struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Bookable bool   `json:"bookable"`
}

type bookingSettings struct {
	Enabled      bool           `json:"enabled"`
	Slug         string         `json:"slug"`
	LeadMinutes  int            `json:"leadMinutes"`
	MaxDaysAhead int            `json:"maxDaysAhead"`
	StepMinutes  int            `json:"stepMinutes"`
	HasHours     bool           `json:"hasHours"`    // business hours are set (needed to offer times)
	HasServices  bool           `json:"hasServices"` // at least one active service (needed to book)
	Staff        []bookingStaff `json:"staff"`
	Usage        bookingUsage   `json:"usage"` // this month's quota (bookingquota.go)
}

func (s *Server) loadBookingSettings(ctx context.Context, companyID string) (bookingSettings, error) {
	var b bookingSettings
	err := database.WithTenant(ctx, s.db, companyID, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			SELECT booking_enabled, slug, booking_lead_min, booking_max_days, booking_step_min,
			       EXISTS (SELECT 1 FROM business_hours), EXISTS (SELECT 1 FROM services WHERE is_active)
			FROM companies WHERE id = $1`, companyID).
			Scan(&b.Enabled, &b.Slug, &b.LeadMinutes, &b.MaxDaysAhead, &b.StepMinutes, &b.HasHours, &b.HasServices)
		if err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `
			SELECT u.id, u.name, m.bookable FROM memberships m JOIN users u ON u.id = m.user_id
			WHERE m.company_id = $1 AND m.removed_at IS NULL
			ORDER BY u.name, u.id`, companyID)
		if err != nil {
			return err
		}
		if b.Staff, err = pgx.CollectRows(rows, pgx.RowToStructByPos[bookingStaff]); err != nil {
			return err
		}
		b.Usage, err = s.loadBookingUsage(ctx, tx, companyID)
		return err
	})
	return b, err
}

func (s *Server) handleGetBookingSettings(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	b, err := s.loadBookingSettings(r.Context(), claims.CompanyID)
	if err != nil {
		s.logger.Error("get booking settings", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, b)
}

type bookingSettingsInput struct {
	Enabled      bool `json:"enabled"`
	LeadMinutes  int  `json:"leadMinutes"`
	MaxDaysAhead int  `json:"maxDaysAhead"`
	StepMinutes  int  `json:"stepMinutes"`
	Staff        []struct {
		ID       string `json:"id"`
		Bookable bool   `json:"bookable"`
	} `json:"staff"`
}

func (in bookingSettingsInput) validate() error {
	if in.LeadMinutes < 0 || in.LeadMinutes > 10080 || in.MaxDaysAhead < 1 || in.MaxDaysAhead > 180 || !bookingSteps[in.StepMinutes] {
		return errBookingInvalidSettings
	}
	return nil
}

// handlePutBookingSettings: owner/admin, active subscription. Every plan has online booking (with a quota).
func (s *Server) handlePutBookingSettings(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	var in bookingSettingsInput
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	if err := in.validate(); err != nil {
		writeError(w, http.StatusBadRequest, asAPIError(err))
		return
	}
	ctx := r.Context()

	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `
			UPDATE companies SET booking_enabled = $1, booking_lead_min = $2, booking_max_days = $3, booking_step_min = $4
			WHERE id = $5`, in.Enabled, in.LeadMinutes, in.MaxDaysAhead, in.StepMinutes, claims.CompanyID)
		if err != nil {
			return err
		}
		for _, st := range in.Staff {
			// memberships has no RLS: filter by company; unknown ids are ignored
			if _, err := tx.Exec(ctx, "UPDATE memberships SET bookable = $1 WHERE company_id = $2 AND user_id = $3",
				st.Bookable, claims.CompanyID, st.ID); err != nil && !isNotFound(err) {
				return err
			}
		}
		return ensureBookingReady(ctx, tx, claims.CompanyID, true)
	})
	if writeHTTPError(w, err) {
		return
	}
	if err != nil {
		s.logger.Error("put booking settings", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	b, err := s.loadBookingSettings(ctx, claims.CompanyID)
	if err != nil {
		s.logger.Error("put booking settings: reload", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, b)
}

// ---------- public page ----------

type publicCompany struct {
	id, name, currency string
	phone, address     *string
	loc                *time.Location
	lead               time.Duration
	maxDays, stepMin   int
}

// loadPublicCompany returns ok=false when the page must not exist: unknown slug, booking off, plan without
// the feature or a read-only subscription. The client can't tell these apart (always 404).
func (s *Server) loadPublicCompany(ctx context.Context, slug string) (publicCompany, bool, error) {
	var c publicCompany
	var tz string
	var enabled bool
	var leadMin int
	// companies has no RLS: read by slug
	err := s.db.QueryRow(ctx, `
		SELECT id, name, currency, phone, address, timezone, booking_enabled, booking_lead_min, booking_max_days, booking_step_min
		FROM companies WHERE slug = $1`, strings.ToLower(slug)).
		Scan(&c.id, &c.name, &c.currency, &c.phone, &c.address, &tz, &enabled, &leadMin, &c.maxDays, &c.stepMin)
	if errors.Is(err, pgx.ErrNoRows) {
		return c, false, nil
	}
	if err != nil || !enabled {
		return c, false, err
	}
	sub, err := s.loadSubscription(ctx, c.id)
	if errors.Is(err, errNoSubscription) {
		return c, false, nil
	}
	if err != nil {
		return c, false, err
	}
	if sub.Access != accessFull {
		return c, false, nil
	}
	if c.loc, err = time.LoadLocation(tz); err != nil {
		c.loc = time.UTC
	}
	c.lead = time.Duration(leadMin) * time.Minute
	return c, true, nil
}

// publicRequest runs the checks every public route shares. On failure it has written the response.
func (s *Server) publicRequest(w http.ResponseWriter, r *http.Request, limiter *rateLimiter) (publicCompany, bool) {
	if !limiter.allow(s.clientIP(r)) {
		w.Header().Set("Retry-After", "60")
		writeError(w, http.StatusTooManyRequests, errBookingTooManyRequests)
		return publicCompany{}, false
	}
	c, ok, err := s.loadPublicCompany(r.Context(), r.PathValue("slug"))
	if err != nil {
		s.logger.Error("public booking: company", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return c, false
	}
	if !ok {
		writeError(w, http.StatusNotFound, errBookingNotFound)
		return c, false
	}
	return c, true
}

type publicService struct {
	ID          string  `json:"id"`
	Name        string  `json:"name"`
	Description *string `json:"description"`
	Duration    int     `json:"duration"`
	Price       float64 `json:"price"`
}

type publicStaff struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type publicBookingPage struct {
	Company struct {
		Name    string  `json:"name"`
		Phone   *string `json:"phone"`
		Address *string `json:"address"`
	} `json:"company"`
	Currency     string `json:"currency"`
	TimeZone     string `json:"timeZone"` // IANA name, for "add to calendar"
	Today        string `json:"today"`    // in the company's time zone
	MaxDaysAhead int    `json:"maxDaysAhead"`
	OpenDays     []int  `json:"openDays"` // 0 = Sunday
	// false when the monthly quota is used up (and no pay as you go): the page says to contact the business
	Accepting bool            `json:"accepting"`
	Services  []publicService `json:"services"`
	Staff     []publicStaff   `json:"staff"`
	// set only for an old address the owner replaced: the page moves to the new one and warns the client
	Moved *movedLink `json:"moved,omitempty"`
}

type movedLink struct {
	Slug     string `json:"slug"`
	DaysLeft int    `json:"daysLeft"` // until the old address stops working
}

// slugRedirectDays: how long an old address keeps leading to the new one.
const slugRedirectDays = 30

// loadMovedLink finds an old address still within its redirect window.
func (s *Server) loadMovedLink(ctx context.Context, slug string) (*movedLink, error) {
	var m movedLink
	var expires time.Time
	// slug_redirects and companies have no RLS: read by address
	err := s.db.QueryRow(ctx, `
		SELECT c.slug, r.expires_at FROM slug_redirects r JOIN companies c ON c.id = r.company_id
		WHERE r.old_slug = $1 AND r.expires_at > now()`, strings.ToLower(slug)).Scan(&m.Slug, &expires)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	m.DaysLeft = max(1, int(math.Ceil(time.Until(expires).Hours()/24)))
	return &m, nil
}

// bookableStaff: active members that take clients.
func bookableStaff(ctx context.Context, tx pgx.Tx, companyID string) ([]publicStaff, error) {
	rows, err := tx.Query(ctx, `
		SELECT u.id, u.name FROM memberships m JOIN users u ON u.id = m.user_id
		WHERE m.company_id = $1 AND m.removed_at IS NULL AND m.bookable
		ORDER BY u.name, u.id`, companyID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[publicStaff])
}

// handlePublicBookingPage: GET /public/booking/{slug}.
func (s *Server) handlePublicBookingPage(w http.ResponseWriter, r *http.Request) {
	if !s.publicReads.allow(s.clientIP(r)) {
		w.Header().Set("Retry-After", "60")
		writeError(w, http.StatusTooManyRequests, errBookingTooManyRequests)
		return
	}
	c, ok, err := s.loadPublicCompany(r.Context(), r.PathValue("slug"))
	if err != nil {
		s.logger.Error("public booking: company", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	if !ok && c.id == "" {
		moved, err := s.loadMovedLink(r.Context(), r.PathValue("slug"))
		if err != nil {
			s.logger.Error("public booking: moved link", "err", err)
			writeError(w, http.StatusInternalServerError, errInternal)
			return
		}
		if moved != nil {
			writeJSON(w, http.StatusOK, publicBookingPage{Moved: moved, OpenDays: []int{}, Services: []publicService{}, Staff: []publicStaff{}})
			return
		}
		writeError(w, http.StatusNotFound, errBookingNotFound) // unknown address
		return
	}
	if !ok {
		// the business exists but isn't taking online bookings (link off, read-only plan): only its name and
		// contact info, and the page says to contact the business, without telling why
		off := publicBookingPage{Currency: c.currency, OpenDays: []int{}, Services: []publicService{}, Staff: []publicStaff{}}
		off.Company.Name, off.Company.Phone, off.Company.Address = c.name, c.phone, c.address
		writeJSON(w, http.StatusOK, off)
		return
	}
	ctx := r.Context()
	page := publicBookingPage{Currency: c.currency, TimeZone: c.loc.String(), MaxDaysAhead: c.maxDays, Today: time.Now().In(c.loc).Format(dateLayout)}
	page.Company.Name, page.Company.Phone, page.Company.Address = c.name, c.phone, c.address
	err = database.WithTenant(ctx, s.db, c.id, func(tx pgx.Tx) error {
		usage, err := s.loadBookingUsage(ctx, tx, c.id)
		if err != nil {
			return err
		}
		page.Accepting = usage.Accepting
		rows, err := tx.Query(ctx, "SELECT id, name, description, duration_min, price_cents FROM services WHERE is_active ORDER BY name, id")
		if err != nil {
			return err
		}
		var id, name string
		var desc *string
		var dur int
		var cents int64
		page.Services = []publicService{}
		if _, err := pgx.ForEachRow(rows, []any{&id, &name, &desc, &dur, &cents}, func() error {
			page.Services = append(page.Services, publicService{ID: id, Name: name, Description: desc, Duration: dur, Price: centsToAmount(cents)})
			return nil
		}); err != nil {
			return err
		}
		if page.Staff, err = bookableStaff(ctx, tx, c.id); err != nil {
			return err
		}
		rows, err = tx.Query(ctx, "SELECT day_of_week FROM business_hours ORDER BY day_of_week")
		if err != nil {
			return err
		}
		page.OpenDays, err = pgx.CollectRows(rows, pgx.RowTo[int])
		return err
	})
	if err != nil {
		s.logger.Error("public booking page", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, page)
}

// dayAvailability computes the free times of one day for a service and the chosen professional (or anyone).
type dayAvailability struct {
	date     time.Time // midnight, company time zone
	duration time.Duration
	slots    []bookingSlot
	busy     map[string][]busyInterval
	service  struct {
		id, name   string
		priceCents int64
	}
	staffNames map[string]string
}

func loadDayAvailability(ctx context.Context, tx pgx.Tx, c publicCompany, serviceID, staffID, dateStr string) (dayAvailability, error) {
	var a dayAvailability
	date, err := time.ParseInLocation(dateLayout, dateStr, c.loc)
	now := time.Now().In(c.loc)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, c.loc)
	if err != nil || date.Before(today) || date.After(today.AddDate(0, 0, c.maxDays)) {
		return a, newHTTPError(http.StatusBadRequest, errBookingInvalidDate)
	}
	a.date = date

	var durMin int
	err = tx.QueryRow(ctx, "SELECT id, name, duration_min, price_cents FROM services WHERE id = $1 AND is_active", serviceID).
		Scan(&a.service.id, &a.service.name, &durMin, &a.service.priceCents)
	if isNotFound(err) {
		return a, newHTTPError(http.StatusNotFound, errBookingServiceNotFound)
	}
	if err != nil {
		return a, err
	}
	a.duration = time.Duration(durMin) * time.Minute

	staff, err := bookableStaff(ctx, tx, c.id)
	if err != nil {
		return a, err
	}
	a.staffNames = map[string]string{}
	var ids []string
	for _, st := range staff {
		if staffID == "" || st.ID == staffID {
			ids = append(ids, st.ID)
			a.staffNames[st.ID] = st.Name
		}
	}
	if staffID != "" && len(ids) == 0 {
		return a, newHTTPError(http.StatusBadRequest, errBookingStaffNotFound)
	}

	var open, close string
	err = tx.QueryRow(ctx, "SELECT to_char(opens_at, 'HH24:MI'), to_char(closes_at, 'HH24:MI') FROM business_hours WHERE day_of_week = $1",
		int(date.Weekday())).Scan(&open, &close)
	if errors.Is(err, pgx.ErrNoRows) || len(ids) == 0 {
		return a, nil // closed that day, or nobody takes clients: no times
	}
	if err != nil {
		return a, err
	}

	rows, err := tx.Query(ctx, `
		SELECT staff_user_id, starts_at, ends_at FROM appointments
		WHERE staff_user_id = ANY ($1) AND status NOT IN ('CANCELLED', 'NO_SHOW')
		  AND starts_at < $3 AND ends_at > $2`, ids, date, date.AddDate(0, 0, 1))
	if err != nil {
		return a, err
	}
	a.busy = map[string][]busyInterval{}
	var id string
	var b busyInterval
	if _, err := pgx.ForEachRow(rows, []any{&id, &b.start, &b.end}, func() error {
		a.busy[id] = append(a.busy[id], b)
		return nil
	}); err != nil {
		return a, err
	}
	// professionals' own hours, breaks and days off count as busy
	if err := staffUnavailability(ctx, tx, date, ids, a.busy); err != nil {
		return a, err
	}
	a.slots = computeSlots(date, open, close, a.duration, time.Duration(c.stepMin)*time.Minute, ids, a.busy, now.Add(c.lead))
	return a, nil
}

// handlePublicSlots: GET /public/booking/{slug}/slots?service_id=&date=&staff_id= → {"date", "slots": ["09:00", ...]}
func (s *Server) handlePublicSlots(w http.ResponseWriter, r *http.Request) {
	c, ok := s.publicRequest(w, r, s.publicReads)
	if !ok {
		return
	}
	q := r.URL.Query()
	ctx := r.Context()
	var a dayAvailability
	err := database.WithTenant(ctx, s.db, c.id, func(tx pgx.Tx) error {
		var err error
		if err := s.checkBookingQuota(ctx, tx, c.id); err != nil {
			return err
		}
		a, err = loadDayAvailability(ctx, tx, c, q.Get("service_id"), strings.TrimSpace(q.Get("staff_id")), q.Get("date"))
		return err
	})
	if writeHTTPError(w, err) {
		return
	}
	if isNotFound(err) { // malformed service or staff id
		writeError(w, http.StatusNotFound, errBookingServiceNotFound)
		return
	}
	if err != nil {
		s.logger.Error("public slots", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	times := make([]string, len(a.slots))
	for i, sl := range a.slots {
		times[i] = sl.Time
	}
	writeJSON(w, http.StatusOK, map[string]any{"date": a.date.Format(dateLayout), "slots": times})
}

// handlePublicDays: GET /public/booking/{slug}/days?service_id=&staff_id= → {"days": ["2026-12-03", ...]},
// the days in the booking window that still have at least one free time, so the page only offers those
// and opens on the first one.
func (s *Server) handlePublicDays(w http.ResponseWriter, r *http.Request) {
	c, ok := s.publicRequest(w, r, s.publicReads)
	if !ok {
		return
	}
	q := r.URL.Query()
	serviceID, staffID := q.Get("service_id"), strings.TrimSpace(q.Get("staff_id"))
	ctx := r.Context()
	days := []string{}
	err := database.WithTenant(ctx, s.db, c.id, func(tx pgx.Tx) error {
		if err := s.checkBookingQuota(ctx, tx, c.id); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, "SELECT day_of_week FROM business_hours")
		if err != nil {
			return err
		}
		openDays, err := pgx.CollectRows(rows, pgx.RowTo[int])
		if err != nil {
			return err
		}
		open := map[int]bool{}
		for _, d := range openDays {
			open[d] = true
		}
		now := time.Now().In(c.loc)
		today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, c.loc)
		for i := 0; i <= c.maxDays; i++ {
			day := today.AddDate(0, 0, i)
			if !open[int(day.Weekday())] {
				continue // closed: skip the queries
			}
			a, err := loadDayAvailability(ctx, tx, c, serviceID, staffID, day.Format(dateLayout))
			if err != nil {
				return err
			}
			if len(a.slots) > 0 {
				days = append(days, day.Format(dateLayout))
			}
		}
		return nil
	})
	if writeHTTPError(w, err) {
		return
	}
	if isNotFound(err) { // malformed service or staff id
		writeError(w, http.StatusNotFound, errBookingServiceNotFound)
		return
	}
	if err != nil {
		s.logger.Error("public days", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"days": days})
}

type publicBookingInput struct {
	ServiceID string `json:"serviceId"`
	StaffID   string `json:"staffId"` // "" = anyone
	Date      string `json:"date"`
	Time      string `json:"time"`
	Name      string `json:"name"`
	Phone     string `json:"phone"`
	Email     string `json:"email"`
	Notes     string `json:"notes"`
	Website   string `json:"website"` // honeypot: hidden on the page, only bots fill it
	// the client's link of the appointment being moved (/a/{token}); the new one keeps its client
	Reschedule string `json:"reschedule"`
}

var nonDigits = regexp.MustCompile(`\D`)

func (in *publicBookingInput) normalize() {
	in.StaffID = strings.TrimSpace(in.StaffID)
	in.Name = strings.Join(strings.Fields(in.Name), " ")
	in.Phone = strings.TrimSpace(in.Phone)
	in.Email = strings.ToLower(strings.TrimSpace(in.Email))
	in.Notes = strings.TrimSpace(in.Notes)
}

func (in publicBookingInput) validate() error {
	digits := len(nonDigits.ReplaceAllString(in.Phone, ""))
	if in.Reschedule != "" { // name and contact come from the appointment being moved
		if utf8.RuneCountInString(in.Notes) > 500 {
			return errAppointmentNotesTooLong
		}
		return nil
	}
	switch {
	case in.Name == "":
		return errBookingNameRequired
	case utf8.RuneCountInString(in.Name) > 120:
		return errBookingNameTooLong
	case in.Phone == "" && in.Email == "":
		return errBookingContactRequired
	case in.Phone != "" && (digits < 8 || digits > 15 || utf8.RuneCountInString(in.Phone) > 30):
		return errBookingInvalidPhone
	case in.Email != "" && !validEmail(in.Email):
		return errInvalidEmail
	case utf8.RuneCountInString(in.Notes) > 500:
		return errAppointmentNotesTooLong
	}
	return nil
}

type bookingConfirmation struct {
	Company  string  `json:"company"`
	Service  string  `json:"service"`
	Staff    string  `json:"staff"`
	Date     string  `json:"date"`
	Time     string  `json:"time"`
	EndTime  string  `json:"endTime"`
	Price    float64 `json:"price"`
	Currency string  `json:"currency"`
	// the client's link to cancel or move it (/a/{token})
	ManageToken string `json:"manageToken"`
}

// handlePublicBook: POST /public/booking/{slug}/appointments. Re-checks the time against the current
// schedule (never trusts the page), picks the least busy free professional for "anyone", reuses an
// existing client with the same email or phone, and relies on the database to refuse a double booking.
func (s *Server) handlePublicBook(w http.ResponseWriter, r *http.Request) {
	c, ok := s.publicRequest(w, r, s.publicBookings)
	if !ok {
		return
	}
	var in publicBookingInput
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	in.normalize()
	if in.Website != "" { // a bot: answer like a success, store nothing
		writeJSON(w, http.StatusCreated, bookingConfirmation{Company: c.name, Date: in.Date, Time: in.Time})
		return
	}
	if err := in.validate(); err != nil {
		writeError(w, http.StatusBadRequest, asAPIError(err))
		return
	}

	ctx := r.Context()
	var conf bookingConfirmation
	var push bookingEvent
	err := database.WithTenant(ctx, s.db, c.id, func(tx pgx.Tx) error {
		var moved *managed
		if in.Reschedule != "" {
			m, err := s.rescheduleFrom(ctx, tx, in.Reschedule, c.id)
			if err != nil {
				return err
			}
			moved = &m
		} else if err := s.checkBookingQuota(ctx, tx, c.id); err != nil {
			// the quota is checked in the same transaction as the insert; moving one isn't a new booking
			return err
		}
		a, err := loadDayAvailability(ctx, tx, c, in.ServiceID, in.StaffID, in.Date)
		if err != nil {
			return err
		}
		idx := slices.IndexFunc(a.slots, func(sl bookingSlot) bool { return sl.Time == in.Time })
		if idx < 0 {
			return newHTTPError(http.StatusConflict, errBookingSlotUnavailable)
		}
		// "anyone": the free professional with the fewest appointments that day
		staffID := a.slots[idx].staff[0]
		for _, id := range a.slots[idx].staff {
			if len(a.busy[id]) < len(a.busy[staffID]) {
				staffID = id
			}
		}
		start, err := time.ParseInLocation(dateLayout+" "+timeLayout, in.Date+" "+in.Time, c.loc)
		if err != nil {
			return newHTTPError(http.StatusBadRequest, errBookingInvalidDate)
		}
		end := start.Add(a.duration)

		var customerID *string
		name, notes := in.Name, nullIfEmpty(in.Notes)
		if moved != nil {
			customerID, name = moved.row.CustomerID, moved.row.ClientName
			if notes == nil {
				notes = moved.row.Notes
			}
		} else if customerID, err = bookingCustomer(ctx, tx, c.id, in); err != nil {
			return err
		}

		var appointmentID string
		var movedFrom *string // a reschedule: not counted in the quota
		if moved != nil {
			movedFrom = &moved.row.ID
		}
		err = tx.QueryRow(ctx, `
			INSERT INTO appointments (company_id, customer_id, client_name, service_id, staff_user_id,
			                          starts_at, ends_at, status, price_cents, notes, source, rescheduled_from)
			VALUES ($1, $2, $3, $4, $5, $6, $7, 'SCHEDULED', $8, $9, 'ONLINE', $10) RETURNING id`,
			c.id, customerID, name, a.service.id, staffID, start, end, a.service.priceCents, notes, movedFrom).Scan(&appointmentID)
		if err != nil {
			return err
		}
		conf = bookingConfirmation{
			Company: c.name, Service: a.service.name, Staff: a.staffNames[staffID],
			Date: in.Date, Time: in.Time, EndTime: end.In(c.loc).Format(timeLayout),
			Price: centsToAmount(a.service.priceCents), Currency: c.currency,
			ManageToken: s.manageToken(c.id, appointmentID),
		}
		push = bookingEvent{kind: eventBooking, companyID: c.id, staffID: staffID, client: name, service: a.service.name,
			staff: a.staffNames[staffID], start: start}
		if moved != nil {
			push.kind, push.oldStart = eventReschedule, moved.row.StartsAt.In(moved.loc)
		}
		return addBookingNotifications(ctx, tx, push)
	})
	if writeHTTPError(w, err) {
		return
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23P01" { // someone booked the same time a moment earlier
		writeError(w, http.StatusConflict, errBookingSlotTaken)
		return
	}
	if isNotFound(err) {
		writeError(w, http.StatusNotFound, errBookingServiceNotFound)
		return
	}
	if err != nil {
		s.logger.Error("public book", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	s.notifyBookingEvent(push)
	writeJSON(w, http.StatusCreated, conf)
}

// bookingCustomer finds the client by contact and first name, or creates them; one who was inactive is back.
func bookingCustomer(ctx context.Context, tx pgx.Tx, companyID string, in publicBookingInput) (*string, error) {
	customerID, err := findBookingCustomer(ctx, tx, in.Email, in.Phone, in.Name)
	if errors.Is(err, pgx.ErrNoRows) {
		err = tx.QueryRow(ctx, "INSERT INTO customers (company_id, name, email, phone) VALUES ($1, $2, $3, $4) RETURNING id",
			companyID, in.Name, nullIfEmpty(in.Email), nullIfEmpty(in.Phone)).Scan(&customerID)
	} else if err == nil {
		_, err = tx.Exec(ctx, "UPDATE customers SET status = 'ACTIVE' WHERE id = $1 AND status = 'INACTIVE'", customerID)
	}
	if err != nil {
		return nil, err
	}
	return &customerID, nil
}

// findBookingCustomer: who is booking. Same email = that client. Same phone only counts with the same first
// name (a parent and a child may share a phone): "Rafael Souza" and "rafael" match, "Ana" doesn't.
// pgx.ErrNoRows = nobody matched, create a new client.
func findBookingCustomer(ctx context.Context, tx pgx.Tx, email, phone, name string) (string, error) {
	var id string
	if email != "" {
		err := tx.QueryRow(ctx, "SELECT id FROM customers WHERE email = $1", email).Scan(&id)
		if !errors.Is(err, pgx.ErrNoRows) {
			return id, err
		}
	}
	digits := nonDigits.ReplaceAllString(phone, "")
	if digits == "" {
		return "", pgx.ErrNoRows
	}
	rows, err := tx.Query(ctx, `
		SELECT id, name FROM customers
		WHERE regexp_replace(COALESCE(phone, ''), '\D', '', 'g') = $1
		ORDER BY created_at`, digits)
	if err != nil {
		return "", err
	}
	var candID, candName string
	want := firstNameKey(name)
	found := ""
	_, err = pgx.ForEachRow(rows, []any{&candID, &candName}, func() error {
		if found == "" && want != "" && firstNameKey(candName) == want {
			found = candID
		}
		return nil
	})
	if err != nil {
		return "", err
	}
	if found == "" {
		return "", pgx.ErrNoRows
	}
	return found, nil
}

// firstNameKey: first word, lower case, without accents ("Júlia Lima" -> "julia").
func firstNameKey(name string) string {
	fields := strings.Fields(strings.ToLower(name))
	if len(fields) == 0 {
		return ""
	}
	return strings.Map(func(r rune) rune {
		if plain, ok := accentFold[r]; ok {
			return plain
		}
		return r
	}, fields[0])
}

var accentFold = map[rune]rune{
	'á': 'a', 'à': 'a', 'â': 'a', 'ã': 'a', 'ä': 'a', 'é': 'e', 'è': 'e', 'ê': 'e', 'ë': 'e',
	'í': 'i', 'ì': 'i', 'î': 'i', 'ï': 'i', 'ó': 'o', 'ò': 'o', 'ô': 'o', 'õ': 'o', 'ö': 'o',
	'ú': 'u', 'ù': 'u', 'û': 'u', 'ü': 'u', 'ç': 'c', 'ñ': 'n',
}

// slugPattern: 3–40 chars, lower-case letters, digits and inner hyphens ("barbearia-navalha").
var slugPattern = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$`)

// handlePutBookingSlug: PUT /settings/booking/slug {"slug"}: the owner picks the link's address.
// The old address keeps leading to the new one for slugRedirectDays, and nobody else can take it meanwhile.
func (s *Server) handlePutBookingSlug(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	var in struct {
		Slug string `json:"slug"`
	}
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	slug := strings.ToLower(strings.TrimSpace(in.Slug))
	if !slugPattern.MatchString(slug) || strings.Contains(slug, "--") {
		writeError(w, http.StatusBadRequest, errBookingSlugInvalid)
		return
	}
	// companies and slug_redirects have no RLS: always filter by id
	err := pgx.BeginFunc(r.Context(), s.db, func(tx pgx.Tx) error {
		ctx := r.Context()
		var old string
		if err := tx.QueryRow(ctx, "SELECT slug FROM companies WHERE id = $1 FOR UPDATE", claims.CompanyID).Scan(&old); err != nil {
			return err
		}
		if old == slug {
			return nil
		}
		// another business's old address is reserved while it still redirects; ours can be taken back
		var reserved bool
		err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM slug_redirects
			WHERE old_slug = $1 AND company_id <> $2 AND expires_at > now())`, slug, claims.CompanyID).Scan(&reserved)
		if err != nil {
			return err
		}
		if reserved {
			return newHTTPError(http.StatusConflict, errBookingSlugTaken)
		}
		if _, err := tx.Exec(ctx, "DELETE FROM slug_redirects WHERE old_slug = $1 OR expires_at <= now()", slug); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "UPDATE companies SET slug = $1 WHERE id = $2", slug, claims.CompanyID); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO slug_redirects (old_slug, company_id, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))
			ON CONFLICT (old_slug) DO UPDATE SET company_id = EXCLUDED.company_id, expires_at = EXCLUDED.expires_at`,
			old, claims.CompanyID, slugRedirectDays)
		return err
	})
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		writeError(w, http.StatusConflict, errBookingSlugTaken)
		return
	}
	if writeHTTPError(w, err) {
		return
	}
	if err != nil {
		s.logger.Error("booking: save slug", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"slug": slug})
}

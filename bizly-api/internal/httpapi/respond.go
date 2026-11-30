package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
)

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func writeError(w http.ResponseWriter, status int, e apiError) {
	writeJSON(w, status, map[string]string{"code": e.Code, "detail": e.Detail})
}

// writeErrorParams adds values the frontend interpolates into the translated message
// (e.g. {"name": "Maria", "start": "10:00"}). Detail keeps the English text already filled in.
func writeErrorParams(w http.ResponseWriter, status int, e apiError, detail string, params map[string]string) {
	writeJSON(w, status, map[string]any{"code": e.Code, "detail": detail, "params": params})
}

// httpError lets code running inside a transaction return a client-facing error
// that the handler writes once the transaction is over.
type httpError struct {
	status int
	err    apiError
	detail string            // filled English text; empty = err.Detail
	params map[string]string // optional, see writeErrorParams
}

func (e *httpError) Error() string { return e.err.Detail }

func newHTTPError(status int, err apiError) *httpError {
	return &httpError{status: status, err: err}
}

// writeHTTPError writes err if it is an *httpError and reports whether it did.
func writeHTTPError(w http.ResponseWriter, err error) bool {
	var he *httpError
	if !errors.As(err, &he) {
		return false
	}
	if he.params == nil {
		writeError(w, he.status, he.err)
		return true
	}
	detail := he.detail
	if detail == "" {
		detail = he.err.Detail
	}
	writeErrorParams(w, he.status, he.err, detail, he.params)
	return true
}

func decodeJSON(w http.ResponseWriter, r *http.Request, dst any) error {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)

	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()

	if err := dec.Decode(dst); err != nil {
		return err
	}

	if err := dec.Decode(&struct{}{}); err != io.EOF {
		return errors.New("request body must have only one JSON object")
	}

	return nil
}

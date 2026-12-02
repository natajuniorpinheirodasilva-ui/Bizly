# API image for hosts that build from a Dockerfile (Render free tier, see deploy/free).
FROM golang:1.27.4-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/bizly-api ./cmd/api

# static binary + CA certificates (TLS to the database); time zones are embedded in the binary
FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/bizly-api /bizly-api
ENV APP_ENV=production EMBEDDED_PG=false
USER nonroot
ENTRYPOINT ["/bizly-api"]

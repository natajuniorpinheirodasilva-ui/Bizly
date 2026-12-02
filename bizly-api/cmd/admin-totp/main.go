// Prints a new admin 2FA secret. Put it in ADMIN_TOTP_SECRET (server env only) and add it to an
// authenticator app (Google Authenticator, 1Password...) by typing the secret or opening the otpauth link.
//
//	go run ./cmd/admin-totp you@example.com
package main

import (
	"fmt"
	"os"

	"bizly-api/internal/auth"
)

func main() {
	account := "admin"
	if len(os.Args) > 1 {
		account = os.Args[1]
	}
	secret, err := auth.NewTOTPSecret()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	fmt.Println("ADMIN_TOTP_SECRET=" + secret)
	fmt.Println()
	fmt.Println("Authenticator app (type the secret, or open this link on the phone):")
	fmt.Println(auth.TOTPURI(secret, account))
	fmt.Println()
	fmt.Println("Keep it only in the server environment and in the app. Anyone with it can pass the admin 2FA.")
}

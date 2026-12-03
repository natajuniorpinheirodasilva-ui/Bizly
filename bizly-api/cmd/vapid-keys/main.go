// Prints a new key pair for web push notifications. Put both in the server environment
// (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY). Changing them later makes every phone turn notifications on again.
//
//	go run ./cmd/vapid-keys
package main

import (
	"fmt"
	"os"

	webpush "github.com/SherClockHolmes/webpush-go"
)

func main() {
	private, public, err := webpush.GenerateVAPIDKeys()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	fmt.Println("VAPID_PUBLIC_KEY=" + public)
	fmt.Println("VAPID_PRIVATE_KEY=" + private)
	fmt.Println()
	fmt.Println("Keep the private key only in the server environment. Anyone with it can send notifications as Bizly.")
}

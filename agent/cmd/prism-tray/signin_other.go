//go:build (darwin && cgo) || (linux && cgo)

package main

import "errors"

func windowsTicket(string) (string, error) {
	return "", errors.New("only on Windows")
}

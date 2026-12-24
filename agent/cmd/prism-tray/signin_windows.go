package main

import (
	"encoding/base64"

	"github.com/alexbrainman/sspi/kerberos"
)

// windowsTicket asks Windows for a Kerberos ticket from the signed-in person
// to PRISM ("HTTP/prism.corp.com"). Only a domain account gets one, and only
// where the setup in Settings › Directory is done. No password is involved.
func windowsTicket(service string) (string, error) {
	cred, err := kerberos.AcquireCurrentUserCredentials()
	if err != nil {
		return "", err
	}
	defer cred.Release()
	c, _, ticket, err := kerberos.NewClientContext(cred, service)
	if err != nil {
		return "", err
	}
	defer c.Release()
	return base64.StdEncoding.EncodeToString(ticket), nil
}

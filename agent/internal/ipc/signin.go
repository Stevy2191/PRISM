package ipc

import (
	"sync"
	"time"
)

// SignIn proves who the person is by their Windows sign-in, so a domain
// computer shows their tickets with nothing for them to do.
type SignIn struct {
	// Ticket gets a Kerberos ticket for a service ("HTTP/prism.corp.com").
	Ticket func(service string) (string, error)
	// Call asks the service (ipc.Call).
	Call func(req, answer any, timeout time.Duration) error

	mu    sync.Mutex
	after time.Time // don't try again before this
}

// A sign-in that didn't work is tried again this much later: the computer may
// have been away from the domain.
const signInRetry = 10 * time.Minute

// Home is the home, after confirming the person if PRISM can do it this way.
// Whatever goes wrong, the home still comes back and offers the other ways.
func (s *SignIn) Home() (HomeAnswer, error) {
	h, err := s.home()
	if err != nil || h.Offline || h.Matched || h.Service == "" || s.Ticket == nil {
		return h, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if time.Now().Before(s.after) {
		return h, nil
	}
	s.after = time.Now().Add(signInRetry)
	ticket, err := s.Ticket(h.Service)
	if err != nil {
		return h, nil
	}
	var a ConfirmAnswer
	if err := s.Call(Request{Op: "windows", Ticket: ticket}, &a, 30*time.Second); err != nil || !a.OK {
		return h, nil
	}
	if again, err := s.home(); err == nil && !again.Offline {
		return again, nil
	}
	return h, nil
}

func (s *SignIn) home() (HomeAnswer, error) {
	h := HomeAnswer{Notices: []Notice{}, Tickets: []HomeTicket{}, Offline: true}
	err := s.Call(map[string]string{"op": "home"}, &h, 30*time.Second)
	return h, err
}

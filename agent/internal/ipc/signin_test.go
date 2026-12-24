package ipc

import (
	"encoding/json"
	"errors"
	"testing"
	"time"
)

type fakeService struct {
	confirmed, refuse bool
	service           string
	ops               []string
}

func (f *fakeService) call(req, answer any, _ time.Duration) error {
	b, _ := json.Marshal(req)
	var r Request
	_ = json.Unmarshal(b, &r)
	f.ops = append(f.ops, r.Op+r.Ticket)
	switch a := answer.(type) {
	case *HomeAnswer:
		*a = HomeAnswer{Matched: f.confirmed}
		if !f.confirmed {
			a.Confirm, a.Service = "code", f.service
		}
	case *ConfirmAnswer:
		f.confirmed = !f.refuse
		a.OK = f.confirmed
	}
	return nil
}

func TestSignInConfirmsAndLoadsTheHomeAgain(t *testing.T) {
	f := &fakeService{service: "HTTP/prism.corp.com"}
	asked := ""
	s := &SignIn{Call: f.call, Ticket: func(service string) (string, error) { asked = service; return "TICKET", nil }}
	h, err := s.Home()
	if err != nil || !h.Matched || asked != "HTTP/prism.corp.com" {
		t.Fatalf("home %+v, %v, asked for %q", h, err, asked)
	}
	if len(f.ops) != 3 || f.ops[1] != "windowsTICKET" {
		t.Fatalf("ops %v", f.ops)
	}
	_, _ = s.Home()
	if len(f.ops) != 4 {
		t.Fatalf("a confirmed person is asked again: %v", f.ops)
	}
}

func TestSignInFallsBackToTheOtherWays(t *testing.T) {
	// No ticket (off the domain), refused by PRISM, or not set up at all.
	noTicket := func(string) (string, error) { return "", errors.New("no logon servers") }
	ticket := func(string) (string, error) { return "T", nil }
	for name, tc := range map[string]struct {
		f      *fakeService
		ticket func(string) (string, error)
		ops    int
	}{
		"off the domain": {&fakeService{service: "HTTP/p"}, noTicket, 1},
		"refused":        {&fakeService{service: "HTTP/p", refuse: true}, ticket, 2},
		"not set up":     {&fakeService{}, ticket, 1},
	} {
		s := &SignIn{Call: tc.f.call, Ticket: tc.ticket}
		h, err := s.Home()
		if err != nil || h.Matched || h.Confirm != "code" || len(tc.f.ops) != tc.ops {
			t.Errorf("%s: %+v, %v, ops %v", name, h, err, tc.f.ops)
		}
		before := len(tc.f.ops)
		_, _ = s.Home() // not tried again right away
		if len(tc.f.ops) != before+1 {
			t.Errorf("%s: tried again at once: %v", name, tc.f.ops)
		}
	}
}

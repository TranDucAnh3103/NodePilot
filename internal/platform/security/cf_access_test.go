package security

import (
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"math/big"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func signTestNodePilotCFJWT(t *testing.T, priv *rsa.PrivateKey, kid string, claims map[string]any) string {
	t.Helper()
	hdrJSON, _ := json.Marshal(map[string]string{"alg": "RS256", "kid": kid, "typ": "JWT"})
	payJSON, _ := json.Marshal(claims)
	signingInput := base64.RawURLEncoding.EncodeToString(hdrJSON) + "." + base64.RawURLEncoding.EncodeToString(payJSON)
	sum := sha256.Sum256([]byte(signingInput))
	sig, err := rsa.SignPKCS1v15(rand.Reader, priv, crypto.SHA256, sum[:])
	if err != nil {
		t.Fatalf("sign jwt: %v", err)
	}
	return signingInput + "." + base64.RawURLEncoding.EncodeToString(sig)
}

func TestCFAccessVerifier(t *testing.T) {
	priv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("generate rsa key: %v", err)
	}
	const kid = "np-kid-1"
	const teamDomain = "royal-field-d8c6.cloudflareaccess.com"
	const aud = "aud-nodepilot-test"

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"keys": []map[string]any{
				{
					"kid": kid,
					"kty": "RSA",
					"n":   base64.RawURLEncoding.EncodeToString(priv.N.Bytes()),
					"e":   base64.RawURLEncoding.EncodeToString(big.NewInt(int64(priv.E)).Bytes()),
				},
			},
		})
	}))
	defer srv.Close()

	v := NewCFAccessVerifier(teamDomain, aud, []string{"tranducanh31032006@gmail.com", "piganh408@gmail.com"})
	v.certsURL = srv.URL

	now := time.Now()
	tok := signTestNodePilotCFJWT(t, priv, kid, map[string]any{
		"iss":   "https://" + teamDomain,
		"aud":   []string{aud},
		"email": "Piganh408@gmail.com",
		"exp":   now.Unix() + 3600,
	})

	email, ok := v.VerifyHeaderOrCookie(tok, "")
	if !ok || email != "piganh408@gmail.com" {
		t.Fatalf("expected valid verification, got ok=%v email=%q", ok, email)
	}

	if _, ok := v.VerifyHeaderOrCookie(tok+"bad", ""); ok {
		t.Fatalf("expected tampered jwt to fail")
	}

	disallowed := signTestNodePilotCFJWT(t, priv, kid, map[string]any{
		"iss":   "https://" + teamDomain,
		"aud":   aud,
		"email": "hacker@example.com",
		"exp":   now.Unix() + 3600,
	})
	if _, ok := v.VerifyHeaderOrCookie(disallowed, ""); ok {
		t.Fatalf("expected disallowed email to fail")
	}

	disabled := NewCFAccessVerifier("", aud, nil)
	if disabled.Enabled() {
		t.Fatalf("expected disabled verifier")
	}
}

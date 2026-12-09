package security

import (
	"crypto"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"strings"
	"sync"
	"time"
)

const (
	cfJWKSRefreshTTL  = 10 * time.Minute
	cfMinForceRefresh = 30 * time.Second
)

// CFAccessVerifier validates Cloudflare Access JWT assertions using RS256 JWKS.
type CFAccessVerifier struct {
	teamDomain    string
	aud           string
	allowedEmails map[string]struct{}
	certsURL      string
	httpClient    *http.Client
	now           func() time.Time

	mu        sync.RWMutex
	keys      map[string]*rsa.PublicKey
	fetchedAt time.Time
	forceAt   time.Time
}

// NewCFAccessVerifier constructs a Cloudflare Access JWT verifier.
// When teamDomain or aud is empty, Enabled() returns false.
func NewCFAccessVerifier(teamDomain, aud string, allowedEmails []string) *CFAccessVerifier {
	domain := strings.TrimRight(strings.TrimPrefix(strings.TrimPrefix(strings.TrimSpace(teamDomain), "https://"), "http://"), "/")
	trimmedAUD := strings.TrimSpace(aud)
	allowed := make(map[string]struct{})
	for _, item := range allowedEmails {
		if e := strings.ToLower(strings.TrimSpace(item)); e != "" {
			allowed[e] = struct{}{}
		}
	}
	certsURL := ""
	if domain != "" {
		certsURL = "https://" + domain + "/cdn-cgi/access/certs"
	}
	return &CFAccessVerifier{
		teamDomain:    domain,
		aud:           trimmedAUD,
		allowedEmails: allowed,
		certsURL:      certsURL,
		httpClient:    &http.Client{Timeout: 5 * time.Second},
		now:           time.Now,
	}
}

// Enabled reports whether Cloudflare Access verification is configured.
func (v *CFAccessVerifier) Enabled() bool {
	return v != nil && v.teamDomain != "" && v.aud != ""
}

// VerifyHeaderOrCookie extracts and verifies a token from Cf-Access-Jwt-Assertion
// or falls back to the CF_Authorization cookie value.
func (v *CFAccessVerifier) VerifyHeaderOrCookie(headerVal, cookieVal string) (string, bool) {
	if !v.Enabled() {
		return "", false
	}
	tok := strings.TrimSpace(headerVal)
	if tok == "" {
		tok = strings.TrimSpace(cookieVal)
	}
	if tok == "" {
		return "", false
	}
	email, err := v.VerifyToken(tok)
	if err != nil {
		return "", false
	}
	return email, true
}

type cfJWTHeader struct {
	Alg string `json:"alg"`
	Kid string `json:"kid"`
}

type cfJWTClaims struct {
	Iss   string `json:"iss"`
	Aud   any    `json:"aud"`
	Email string `json:"email"`
	Nbf   int64  `json:"nbf"`
	Exp   int64  `json:"exp"`
}

// VerifyToken verifies the RS256 signature, issuer, audience, expiry, and email allowlist.
func (v *CFAccessVerifier) VerifyToken(token string) (string, error) {
	if !v.Enabled() {
		return "", errors.New("cloudflare access verifier disabled")
	}
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return "", errors.New("malformed jwt")
	}

	hdrBytes, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return "", err
	}
	var hdr cfJWTHeader
	if err := json.Unmarshal(hdrBytes, &hdr); err != nil {
		return "", err
	}
	if hdr.Alg != "RS256" || strings.TrimSpace(hdr.Kid) == "" {
		return "", errors.New("unsupported jwt header")
	}

	payBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return "", err
	}
	var claims cfJWTClaims
	if err := json.Unmarshal(payBytes, &claims); err != nil {
		return "", err
	}

	nowUnix := v.now().Unix()
	if claims.Exp <= nowUnix {
		return "", errors.New("jwt expired")
	}
	if claims.Nbf > 0 && claims.Nbf > nowUnix+30 {
		return "", errors.New("jwt not valid yet")
	}

	expectedIss := "https://" + strings.ToLower(v.teamDomain)
	if strings.ToLower(strings.TrimRight(claims.Iss, "/")) != expectedIss {
		return "", errors.New("issuer mismatch")
	}

	if !matchCFAud(claims.Aud, v.aud) {
		return "", errors.New("audience mismatch")
	}

	email := strings.ToLower(strings.TrimSpace(claims.Email))
	if email == "" {
		return "", errors.New("missing email claim")
	}
	if len(v.allowedEmails) > 0 {
		if _, ok := v.allowedEmails[email]; !ok {
			return "", errors.New("email not allowed")
		}
	}

	sigBytes, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return "", err
	}

	pubKey, err := v.lookupKey(hdr.Kid)
	if err != nil {
		return "", err
	}

	sum := sha256.Sum256([]byte(parts[0] + "." + parts[1]))
	if err := rsa.VerifyPKCS1v15(pubKey, crypto.SHA256, sum[:], sigBytes); err != nil {
		return "", err
	}
	return email, nil
}

func matchCFAud(raw any, expected string) bool {
	switch a := raw.(type) {
	case string:
		return strings.TrimSpace(a) == expected
	case []any:
		for _, item := range a {
			if s, ok := item.(string); ok && strings.TrimSpace(s) == expected {
				return true
			}
		}
	case []string:
		for _, s := range a {
			if strings.TrimSpace(s) == expected {
				return true
			}
		}
	}
	return false
}

func (v *CFAccessVerifier) lookupKey(kid string) (*rsa.PublicKey, error) {
	now := v.now()
	v.mu.RLock()
	fresh := v.keys != nil && now.Sub(v.fetchedAt) < cfJWKSRefreshTTL
	var cached *rsa.PublicKey
	if fresh {
		cached = v.keys[kid]
	}
	v.mu.RUnlock()

	if cached != nil {
		return cached, nil
	}

	v.mu.Lock()
	defer v.mu.Unlock()

	now = v.now()
	fresh = v.keys != nil && now.Sub(v.fetchedAt) < cfJWKSRefreshTTL
	if fresh {
		if k := v.keys[kid]; k != nil {
			return k, nil
		}
		if now.Sub(v.forceAt) < cfMinForceRefresh {
			return nil, fmt.Errorf("unknown jwk kid %q", kid)
		}
	}

	keys, err := v.fetchJWKS()
	if err != nil {
		return nil, err
	}
	v.keys = keys
	v.fetchedAt = now
	v.forceAt = now

	k := keys[kid]
	if k == nil {
		return nil, fmt.Errorf("unknown jwk kid %q", kid)
	}
	return k, nil
}

type cfJWKSResponse struct {
	Keys []struct {
		Kid string `json:"kid"`
		Kty string `json:"kty"`
		N   string `json:"n"`
		E   string `json:"e"`
	} `json:"keys"`
}

func (v *CFAccessVerifier) fetchJWKS() (map[string]*rsa.PublicKey, error) {
	resp, err := v.httpClient.Get(v.certsURL)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("certs endpoint status %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, err
	}
	var parsed cfJWKSResponse
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, err
	}
	out := make(map[string]*rsa.PublicKey, len(parsed.Keys))
	for _, jwk := range parsed.Keys {
		if jwk.Kty != "RSA" || jwk.Kid == "" || jwk.N == "" || jwk.E == "" {
			continue
		}
		nBytes, err := base64.RawURLEncoding.DecodeString(jwk.N)
		if err != nil {
			continue
		}
		eBytes, err := base64.RawURLEncoding.DecodeString(jwk.E)
		if err != nil {
			continue
		}
		eVal := 0
		for _, b := range eBytes {
			eVal = (eVal << 8) | int(b)
		}
		if eVal <= 0 {
			continue
		}
		out[jwk.Kid] = &rsa.PublicKey{
			N: new(big.Int).SetBytes(nBytes),
			E: eVal,
		}
	}
	if len(out) == 0 {
		return nil, errors.New("no valid rsa keys in jwks")
	}
	return out, nil
}

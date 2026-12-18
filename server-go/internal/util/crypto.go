package util

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
)

// NewUUIDv4 generates a random RFC 4122 v4 UUID string.
func NewUUIDv4() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%08x-%04x-%04x-%04x-%012x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

// RandomHex returns n random bytes encoded as lowercase hex.
func RandomHex(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// SHA256Hex returns the lowercase hex SHA-256 digest of s.
func SHA256Hex(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

// GenerateTokenPair generates a 256-bit random raw token and its SHA-256 hash.
func GenerateTokenPair() (raw string, hash string, err error) {
	b := make([]byte, 32)
	if _, err = rand.Read(b); err != nil {
		return "", "", fmt.Errorf("generate random token: %w", err)
	}
	raw = hex.EncodeToString(b)
	return raw, SHA256Hex(raw), nil
}

// ConstantTimeEqual compares two strings without timing leaks.
func ConstantTimeEqual(a, b string) bool {
	return hmac.Equal([]byte(a), []byte(b))
}

// HMACSignBase64URL computes a raw URL-safe base64 HMAC-SHA256 signature.
func HMACSignBase64URL(message, secret string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	_, _ = mac.Write([]byte(message))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// MaskEmail obscures local-part characters for safe display.
func MaskEmail(email string) string {
	parts := strings.SplitN(strings.TrimSpace(email), "@", 2)
	if len(parts) != 2 || len(parts[0]) == 0 {
		return "***"
	}
	local := parts[0]
	if len(local) <= 2 {
		return fmt.Sprintf("%c***@%s", local[0], parts[1])
	}
	return fmt.Sprintf("%s***%c@%s", local[:2], local[len(local)-1], parts[1])
}

// IsUUID reports whether s is a standard 36-character hyphenated hexadecimal UUID.
func IsUUID(s string) bool {
	if len(s) != 36 {
		return false
	}
	for i := 0; i < 36; i++ {
		c := s[i]
		switch i {
		case 8, 13, 18, 23:
			if c != '-' {
				return false
			}
		default:
			if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')) {
				return false
			}
		}
	}
	return true
}

const passcodePBKDF2Iterations = 10000

func pbkdf2SHA256(password, salt []byte, iter, keyLen int) []byte {
	prf := func(key, data []byte) []byte {
		h := hmac.New(sha256.New, key)
		_, _ = h.Write(data)
		return h.Sum(nil)
	}
	hashLen := 32
	numBlocks := (keyLen + hashLen - 1) / hashLen
	dk := make([]byte, 0, numBlocks*hashLen)
	var blockBuf [4]byte
	for block := 1; block <= numBlocks; block++ {
		binary.BigEndian.PutUint32(blockBuf[:], uint32(block))
		h := hmac.New(sha256.New, password)
		_, _ = h.Write(salt)
		_, _ = h.Write(blockBuf[:])
		u := h.Sum(nil)
		t := make([]byte, len(u))
		copy(t, u)
		for i := 2; i <= iter; i++ {
			u = prf(password, u)
			for j := range t {
				t[j] ^= u[j]
			}
		}
		dk = append(dk, t...)
	}
	return dk[:keyLen]
}

// HashPasscode hashes a passcode with a 16-byte random salt and PBKDF2-HMAC-SHA256.
func HashPasscode(passcode string) (string, error) {
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return "", fmt.Errorf("generate passcode salt: %w", err)
	}
	dk := pbkdf2SHA256([]byte(passcode), salt, passcodePBKDF2Iterations, 32)
	return fmt.Sprintf("pbkdf2$%d$%s$%s", passcodePBKDF2Iterations, hex.EncodeToString(salt), hex.EncodeToString(dk)), nil
}

// VerifyPasscode verifies a passcode against a PBKDF2 hash or legacy 64-hex SHA-256 digest.
func VerifyPasscode(passcode, stored string) bool {
	if strings.HasPrefix(stored, "pbkdf2$") {
		parts := strings.Split(stored, "$")
		if len(parts) != 4 {
			return false
		}
		iter, err := strconv.Atoi(parts[1])
		if err != nil || iter < 1000 || iter > 1000000 {
			return false
		}
		salt, err := hex.DecodeString(parts[2])
		if err != nil || len(salt) < 8 {
			return false
		}
		expected, err := hex.DecodeString(parts[3])
		if err != nil || len(expected) == 0 {
			return false
		}
		actual := pbkdf2SHA256([]byte(passcode), salt, iter, len(expected))
		return hmac.Equal(actual, expected)
	}
	return ConstantTimeEqual(SHA256Hex(passcode), stored)
}

var cgnatCIDR = func() *net.IPNet {
	_, cidr, _ := net.ParseCIDR("100.64.0.0/10")
	return cidr
}()

// IsDisallowedIP reports whether ip points to loopback, private, link-local, multicast, unspecified, or CGNAT space.
func IsDisallowedIP(ip net.IP) bool {
	if ip == nil {
		return true
	}
	return ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsMulticast() || ip.IsUnspecified() || cgnatCIDR.Contains(ip)
}

// ClientIP extracts the client IP from RemoteAddr, honoring proxy headers only when RemoteAddr is a local/private reverse proxy hop.
func ClientIP(r *http.Request) string {
	remote := strings.TrimSpace(r.RemoteAddr)
	host, _, err := net.SplitHostPort(remote)
	if err != nil || host == "" {
		host = remote
	}
	peerIP := net.ParseIP(host)
	trustedProxy := peerIP != nil && (peerIP.IsLoopback() || peerIP.IsPrivate() || peerIP.IsLinkLocalUnicast())
	if trustedProxy {
		if cfIP := strings.TrimSpace(r.Header.Get("CF-Connecting-IP")); cfIP != "" {
			if ip := net.ParseIP(cfIP); ip != nil {
				return ip.String()
			}
		}
		if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
			first, _, _ := strings.Cut(xff, ",")
			if ip := net.ParseIP(strings.TrimSpace(first)); ip != nil {
				return ip.String()
			}
		}
	}
	if peerIP != nil {
		return peerIP.String()
	}
	return host
}

// NormalizeOrigin strictly validates an HTTP/HTTPS origin (`scheme://host[:port]`) and rejects whitespace, semicolons, credentials, paths, or query/fragments.
func NormalizeOrigin(raw string) (string, bool) {
	trimmed := strings.TrimRight(strings.TrimSpace(raw), "/")
	if trimmed == "" || strings.ContainsAny(trimmed, "; \t\r\n") {
		return "", false
	}
	u, err := url.Parse(trimmed)
	if err != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || (u.Path != "" && u.Path != "/") {
		return "", false
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", false
	}
	return scheme + "://" + strings.ToLower(u.Host), true
}

// ValidateOutboundURL enforces safe http/https URLs and blocks loopback, link-local, CGNAT, and private network targets (SSRF).
func ValidateOutboundURL(rawURL string, requireHTTPS bool) error {
	u, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || u.Host == "" {
		return errors.New("invalid URL")
	}
	scheme := strings.ToLower(u.Scheme)
	if requireHTTPS && scheme != "https" {
		return errors.New("URL must use https")
	}
	if scheme != "http" && scheme != "https" {
		return errors.New("URL must use http or https")
	}
	if u.User != nil {
		return errors.New("URL must not contain credentials")
	}
	host := strings.ToLower(u.Hostname())
	if host == "" || host == "localhost" || strings.HasSuffix(host, ".localhost") || strings.HasSuffix(host, ".local") || strings.HasSuffix(host, ".internal") {
		return errors.New("private or local host is not allowed")
	}
	if ip := net.ParseIP(host); ip != nil {
		if IsDisallowedIP(ip) {
			return errors.New("private or loopback IP is not allowed")
		}
		return nil
	}
	ips, err := net.LookupIP(host)
	if err != nil || len(ips) == 0 {
		return errors.New("failed to resolve host")
	}
	for _, ip := range ips {
		if IsDisallowedIP(ip) {
			return errors.New("host resolves to a private or loopback IP")
		}
	}
	return nil
}

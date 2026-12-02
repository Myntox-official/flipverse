package util

import "strings"

// Slugify produces a lowercase URL-safe slug with a random 6-hex suffix for collision safety.
func Slugify(input, fallback string) string {
	s := strings.ToLower(strings.TrimSpace(input))
	var out strings.Builder
	prevDash := false
	for _, r := range s {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			out.WriteRune(r)
			prevDash = false
		} else if !prevDash && out.Len() > 0 {
			out.WriteByte('-')
			prevDash = true
		}
	}
	res := strings.Trim(out.String(), "-")
	if res == "" {
		res = fallback
	}
	return res + "-" + RandomHex(3)
}

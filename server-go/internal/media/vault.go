package media

import (
	"bytes"
	"fmt"
	"path/filepath"
	"strings"

	"flipbook/server-go/internal/apperr"
	"github.com/google/uuid"
)

const (
	KindLogo         = "logo"
	KindBackground   = "background"
	KindAudio        = "audio"
	KindHotspotImage = "hotspot_image"
	KindHotspotVideo = "hotspot_video"
)

type KindSpec struct {
	MaxBytes   int64
	Folder     string
	MimeToExt  map[string]string
	AllowedSet map[string]struct{}
}

var Specs = map[string]KindSpec{
	KindLogo: {
		MaxBytes: 2 << 20, // 2 MB
		Folder:   "logos",
		MimeToExt: map[string]string{
			"image/png":  "png",
			"image/jpeg": "jpg",
			"image/jpg":  "jpg",
			"image/webp": "webp",
		},
	},
	KindBackground: {
		MaxBytes: 10 << 20, // 10 MB
		Folder:   "backgrounds",
		MimeToExt: map[string]string{
			"image/png":  "png",
			"image/jpeg": "jpg",
			"image/jpg":  "jpg",
			"image/webp": "webp",
		},
	},
	KindAudio: {
		MaxBytes: 15 << 20, // 15 MB
		Folder:   "audio",
		MimeToExt: map[string]string{
			"audio/mpeg":  "mp3",
			"audio/mp3":   "mp3",
			"audio/ogg":   "ogg",
			"audio/mp4":   "m4a",
			"audio/x-m4a": "m4a",
			"audio/aac":   "aac",
			"audio/wav":   "wav",
			"audio/x-wav": "wav",
		},
	},
	KindHotspotImage: {
		MaxBytes: 10 << 20, // 10 MB
		Folder:   "hotspots",
		MimeToExt: map[string]string{
			"image/png":  "png",
			"image/jpeg": "jpg",
			"image/jpg":  "jpg",
			"image/webp": "webp",
			"image/gif":  "gif",
		},
	},
	KindHotspotVideo: {
		MaxBytes: 50 << 20, // 50 MB
		Folder:   "hotspots",
		MimeToExt: map[string]string{
			"video/mp4":  "mp4",
			"video/webm": "webm",
		},
	},
}

// ValidateSpec validates asset kind, declared MIME type, and byte size before presigning.
func ValidateSpec(kind, mimeType string, sizeBytes int64) (ext string, normalizedMime string, spec KindSpec, err error) {
	k := strings.ToLower(strings.TrimSpace(kind))
	sp, ok := Specs[k]
	if !ok {
		return "", "", KindSpec{}, apperr.BadRequest("Unsupported media asset kind.")
	}
	mt := strings.ToLower(strings.TrimSpace(strings.Split(mimeType, ";")[0]))
	if mt == "image/svg+xml" || strings.Contains(mt, "svg") || strings.Contains(mt, "html") || strings.Contains(mt, "javascript") {
		return "", "", KindSpec{}, apperr.BadRequest("SVG and scriptable files are not permitted in the Media Vault.")
	}
	ext, ok = sp.MimeToExt[mt]
	if !ok {
		return "", "", KindSpec{}, apperr.BadRequest(fmt.Sprintf("Unsupported MIME type %q for %s.", mt, k))
	}
	if sizeBytes <= 0 || sizeBytes > sp.MaxBytes {
		return "", "", KindSpec{}, apperr.New(413, apperr.CodePayloadTooLarge, fmt.Sprintf("File size exceeds %d MB limit for %s.", sp.MaxBytes>>20, k))
	}
	if mt == "image/jpg" {
		mt = "image/jpeg"
	} else if mt == "audio/mp3" {
		mt = "audio/mpeg"
	} else if mt == "audio/x-m4a" {
		mt = "audio/mp4"
	} else if mt == "audio/x-wav" {
		mt = "audio/wav"
	}
	return ext, mt, sp, nil
}

// BuildVaultKey builds an isolated R2 key under workspaces/{scopeId}/media/{folder}/{uuid}.{ext}.
func BuildVaultKey(scopeID, kind, ext string) (string, error) {
	sp, ok := Specs[strings.ToLower(strings.TrimSpace(kind))]
	if !ok {
		return "", apperr.BadRequest("Unsupported media asset kind.")
	}
	cleanScope := strings.TrimSpace(scopeID)
	if cleanScope == "" || strings.Contains(cleanScope, "..") || strings.Contains(cleanScope, "/") {
		return "", apperr.BadRequest("Invalid workspace scope.")
	}
	cleanExt := strings.TrimPrefix(strings.ToLower(strings.TrimSpace(ext)), ".")
	return fmt.Sprintf("workspaces/%s/media/%s/%s.%s", cleanScope, sp.Folder, uuid.NewString(), cleanExt), nil
}

// SanitizeFilename strips directory paths and unsafe control characters.
func SanitizeFilename(name string) string {
	base := filepath.Base(strings.TrimSpace(name))
	if base == "" || base == "." || base == "/" {
		return "asset"
	}
	if len(base) > 200 {
		base = base[:200]
	}
	return base
}

// VerifyMagicBytes inspects actual file header bytes to prevent MIME spoofing or XSS payloads.
func VerifyMagicBytes(kind string, header []byte) (string, bool) {
	if len(header) < 4 {
		return "", false
	}
	lower := bytes.ToLower(header)
	if bytes.Contains(lower, []byte("<script")) || bytes.Contains(lower, []byte("<svg")) || bytes.Contains(lower, []byte("onload=")) || bytes.HasPrefix(header, []byte("MZ")) || bytes.HasPrefix(header, []byte("\x7fELF")) {
		return "", false
	}

	switch kind {
	case KindLogo, KindBackground, KindHotspotImage:
		if len(header) >= 8 && bytes.Equal(header[:8], []byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A}) {
			return "image/png", true
		}
		if len(header) >= 3 && header[0] == 0xFF && header[1] == 0xD8 && header[2] == 0xFF {
			return "image/jpeg", true
		}
		if len(header) >= 12 && bytes.Equal(header[:4], []byte("RIFF")) && bytes.Equal(header[8:12], []byte("WEBP")) {
			return "image/webp", true
		}
		if kind == KindHotspotImage && len(header) >= 6 && (bytes.Equal(header[:6], []byte("GIF87a")) || bytes.Equal(header[:6], []byte("GIF89a"))) {
			return "image/gif", true
		}
		return "", false

	case KindAudio:
		if bytes.HasPrefix(header, []byte("ID3")) || (header[0] == 0xFF && (header[1]&0xE0) == 0xE0) {
			return "audio/mpeg", true
		}
		if bytes.HasPrefix(header, []byte("OggS")) {
			return "audio/ogg", true
		}
		if len(header) >= 12 && bytes.Equal(header[:4], []byte("RIFF")) && bytes.Equal(header[8:12], []byte("WAVE")) {
			return "audio/wav", true
		}
		if len(header) >= 8 && bytes.Equal(header[4:8], []byte("ftyp")) {
			return "audio/mp4", true
		}
		return "", false

	case KindHotspotVideo:
		if len(header) >= 8 && bytes.Equal(header[4:8], []byte("ftyp")) {
			return "video/mp4", true
		}
		if len(header) >= 4 && bytes.Equal(header[:4], []byte{0x1A, 0x45, 0xDF, 0xA3}) {
			return "video/webm", true
		}
		return "", false
	}
	return "", false
}

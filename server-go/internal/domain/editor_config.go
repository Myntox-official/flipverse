package domain

import (
	"encoding/json"
	"fmt"
	"net/url"
	"regexp"
	"strings"

	"flipbook/server-go/internal/apperr"
)

var hexColorRegex = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

var ValidPageEffectModes = map[string]bool{
	"magazine":       true,
	"book":           true,
	"hardcover_3d":   true,
	"realistic_curl": true,
	"album":          true,
	"slider":         true,
	"coverflow":      true,
	"cards":          true,
	"one_page":       true,
	"onepage":        true, // legacy alias
	"vertical_flip":  true,
	"scroll":         true,
	"editorial_fade": true,
}

type EditorTitleConfig struct {
	ShowFloatingTitleCard bool   `json:"showFloatingTitleCard"`
	Visible               *bool  `json:"visible,omitempty"` // compat alias
	Title                 string `json:"title"`
	Subtitle              string `json:"subtitle"`
	Alignment             string `json:"alignment"` // "left" | "center"
	CardBackdrop          bool   `json:"cardBackdrop"`
}

type EditorPageEffectConfig struct {
	Mode             string `json:"mode"`
	FlipSpeedMs      int    `json:"flipSpeedMs"`
	PageTurnSound    bool   `json:"pageTurnSound"`
	HardcoverSpine   bool   `json:"hardcoverSpine"`
	ReadingDirection string `json:"readingDirection"` // "ltr" | "rtl"
	PaperHardness    string `json:"paperHardness"`    // "soft" | "medium" | "stiff"
	PaperFinish      string `json:"paperFinish"`      // "matte" | "satin" | "glossy"
}

type EditorBackgroundConfig struct {
	Type           string  `json:"type"` // "solid" | "gradient" | "image"
	Color          string  `json:"color"`
	GradientPreset string  `json:"gradientPreset,omitempty"`
	GradientFrom   string  `json:"gradientFrom,omitempty"`
	GradientTo     string  `json:"gradientTo,omitempty"`
	GradientAngle  int     `json:"gradientAngle,omitempty"`
	ImageAssetID   *string `json:"imageAssetId,omitempty"`
	ImageURL       string  `json:"imageUrl,omitempty"`
	ImageFit       string  `json:"imageFit,omitempty"` // "cover" | "contain"
	BlurPx         int     `json:"blurPx"`
	OverlayOpacity float64 `json:"overlayOpacity"`
}

type EditorLogoConfig struct {
	Enabled  bool    `json:"enabled"`
	AssetID  *string `json:"assetId,omitempty"`
	ImageURL string  `json:"imageUrl,omitempty"`
	Position string  `json:"position"` // "top-left" | "top-right" | "bottom-left" | "bottom-right"
	Size     string  `json:"size"`     // "sm" | "md" | "lg"
	WidthPx  int     `json:"widthPx,omitempty"`
	LinkURL  string  `json:"linkUrl,omitempty"`
}

type EditorControlsConfig struct {
	ShowZoom        bool `json:"showZoom"`
	ShowThumbnails  bool `json:"showThumbnails"`
	ShowFullscreen  bool `json:"showFullscreen"`
	ShowToc         bool `json:"showToc"`
	ShowPageNumbers bool `json:"showPageNumbers"`
	ShowDownload    bool `json:"showDownload"`
	ShowPrint       bool `json:"showPrint"`
	ShowShare       bool `json:"showShare"`
	ShowAudioToggle bool `json:"showAudioToggle"`
	AutoHideToolbar bool `json:"autoHideToolbar"`
}

type EditorTocItem struct {
	ID         string `json:"id"`
	Title      string `json:"title"`
	PageNumber int    `json:"pageNumber"`
	Level      int    `json:"level"`
}

type EditorBackgroundAudioConfig struct {
	Enabled               bool    `json:"enabled"`
	AssetID               *string `json:"assetId,omitempty"`
	AudioURL              string  `json:"audioUrl,omitempty"`
	Filename              string  `json:"filename,omitempty"`
	DurationMs            *int    `json:"durationMs,omitempty"`
	Volume                float64 `json:"volume"`
	Loop                  bool    `json:"loop"`
	AutoplayOnInteraction bool    `json:"autoplayOnInteraction"`
}

// EditorConfig is the canonical versioned schema shared across server-go, Editor, Quick Preview, and Readers.
type EditorConfig struct {
	Version         int                         `json:"version,omitempty"`
	TitleCard       EditorTitleConfig           `json:"titleCard"`
	PageEffect      EditorPageEffectConfig      `json:"pageEffect"`
	Background      EditorBackgroundConfig      `json:"background"`
	Logo            EditorLogoConfig            `json:"logo"`
	Controls        EditorControlsConfig        `json:"controls"`
	Toc             []EditorTocItem             `json:"toc"`
	BackgroundAudio EditorBackgroundAudioConfig `json:"backgroundAudio"`
}

func (c *EditorConfig) ValidateAndNormalize(pageCount int) error {
	if c.Version <= 0 {
		c.Version = 2
	}

	// Title Card
	c.TitleCard.Title = strings.TrimSpace(c.TitleCard.Title)
	c.TitleCard.Subtitle = strings.TrimSpace(c.TitleCard.Subtitle)
	if len([]rune(c.TitleCard.Title)) > 140 {
		return apperr.Validation("Title must be 140 characters or fewer.")
	}
	if len([]rune(c.TitleCard.Subtitle)) > 180 {
		return apperr.Validation("Subtitle must be 180 characters or fewer.")
	}
	if c.TitleCard.Visible != nil {
		c.TitleCard.ShowFloatingTitleCard = *c.TitleCard.Visible
	}
	if c.TitleCard.Alignment != "left" && c.TitleCard.Alignment != "center" {
		c.TitleCard.Alignment = "left"
	}

	// Page Effect
	if c.PageEffect.Mode == "" {
		c.PageEffect.Mode = "magazine"
	}
	if !ValidPageEffectModes[c.PageEffect.Mode] {
		return apperr.Validation(fmt.Sprintf("Invalid page effect mode %q.", c.PageEffect.Mode))
	}
	if c.PageEffect.FlipSpeedMs == 0 {
		c.PageEffect.FlipSpeedMs = 620
	}
	if c.PageEffect.FlipSpeedMs < 250 || c.PageEffect.FlipSpeedMs > 1400 {
		return apperr.Validation("flipSpeedMs must be between 250 and 1400.")
	}
	if c.PageEffect.ReadingDirection != "rtl" {
		c.PageEffect.ReadingDirection = "ltr"
	}
	switch c.PageEffect.PaperHardness {
	case "soft", "medium", "stiff":
	default:
		c.PageEffect.PaperHardness = "medium"
	}
	switch c.PageEffect.PaperFinish {
	case "matte", "satin", "glossy":
	default:
		c.PageEffect.PaperFinish = "satin"
	}

	// Background
	switch c.Background.Type {
	case "solid", "gradient", "image":
	default:
		c.Background.Type = "solid"
	}
	if c.Background.Color == "" {
		c.Background.Color = "#EDF1F5"
	}
	if !hexColorRegex.MatchString(c.Background.Color) {
		return apperr.Validation("background.color must be a 6-digit hex color.")
	}
	if c.Background.ImageFit != "contain" {
		c.Background.ImageFit = "cover"
	}
	if c.Background.BlurPx < 0 || c.Background.BlurPx > 20 {
		return apperr.Validation("background.blurPx must be between 0 and 20.")
	}
	if c.Background.OverlayOpacity < 0 || c.Background.OverlayOpacity > 0.6 {
		return apperr.Validation("background.overlayOpacity must be between 0 and 0.6.")
	}

	// Logo
	switch c.Logo.Position {
	case "top-left", "top-right", "bottom-left", "bottom-right":
	default:
		c.Logo.Position = "top-left"
	}
	switch c.Logo.Size {
	case "sm", "md", "lg":
	default:
		c.Logo.Size = "md"
	}
	if c.Logo.WidthPx == 0 {
		switch c.Logo.Size {
		case "sm":
			c.Logo.WidthPx = 84
		case "lg":
			c.Logo.WidthPx = 148
		default:
			c.Logo.WidthPx = 112
		}
	}
	if c.Logo.WidthPx < 48 || c.Logo.WidthPx > 260 {
		return apperr.Validation("logo.widthPx must be between 48 and 260.")
	}
	c.Logo.LinkURL = strings.TrimSpace(c.Logo.LinkURL)
	if c.Logo.LinkURL != "" {
		lower := strings.ToLower(c.Logo.LinkURL)
		if strings.HasPrefix(lower, "javascript:") || strings.HasPrefix(lower, "data:") || strings.HasPrefix(lower, "vbscript:") {
			return apperr.Validation("logo.linkUrl must use http:// or https://.")
		}
		parsed, err := url.Parse(c.Logo.LinkURL)
		if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
			return apperr.Validation("logo.linkUrl must be a valid http:// or https:// URL.")
		}
	}

	// TOC
	maxPage := pageCount
	if maxPage < 1 {
		maxPage = 10000
	}
	for i := range c.Toc {
		c.Toc[i].Title = strings.TrimSpace(c.Toc[i].Title)
		if c.Toc[i].Title == "" || len([]rune(c.Toc[i].Title)) > 100 {
			return apperr.Validation("Each TOC item title must be 1 to 100 characters.")
		}
		if c.Toc[i].PageNumber < 1 || c.Toc[i].PageNumber > maxPage {
			return apperr.Validation(fmt.Sprintf("TOC pageNumber must be between 1 and %d.", maxPage))
		}
		if c.Toc[i].Level != 1 {
			c.Toc[i].Level = 0
		}
	}

	// Background Audio
	if c.BackgroundAudio.Volume < 0 || c.BackgroundAudio.Volume > 1 {
		return apperr.Validation("backgroundAudio.volume must be between 0 and 1.")
	}
	return nil
}

// ToMap converts EditorConfig to map[string]any for storage in Flipbook.StyleConfig / EditorConfig.
func (c EditorConfig) ToMap() map[string]any {
	raw, _ := json.Marshal(c)
	var out map[string]any
	_ = json.Unmarshal(raw, &out)
	return out
}

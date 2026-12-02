package r2

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"strings"

	"flipbook/server-go/internal/config"
	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
)

// Client wraps a reusable thread-safe Cloudflare R2 S3 client and presigner.
type Client struct {
	s3         *s3.Client
	presigner  *s3.PresignClient
	bucket     string
	publicBase string
	configured bool
}

// NewClient initializes a single reusable R2 S3 client when credentials are configured.
func NewClient(cfg config.Config) *Client {
	if !cfg.IsR2Configured() {
		return &Client{configured: false}
	}

	endpoint := fmt.Sprintf("https://%s.r2.cloudflarestorage.com", cfg.R2AccountID)
	awsCfg := aws.Config{
		Region:      cfg.R2Region,
		Credentials: credentials.NewStaticCredentialsProvider(cfg.R2AccessKeyID, cfg.R2SecretAccessKey, ""),
	}

	s3Client := s3.NewFromConfig(awsCfg, func(o *s3.Options) {
		o.BaseEndpoint = aws.String(endpoint)
		o.UsePathStyle = true
	})

	return &Client{
		s3:         s3Client,
		presigner:  s3.NewPresignClient(s3Client),
		bucket:     cfg.R2BucketName,
		publicBase: cfg.R2PublicBaseURL,
		configured: true,
	}
}

func (c *Client) IsConfigured() bool { return c != nil && c.configured }
func (c *Client) Bucket() string     { return c.bucket }
func (c *Client) PublicBase() string { return c.publicBase }

// PublicURL returns the public R2 URL for key when R2_PUBLIC_BASE_URL is configured.
func (c *Client) PublicURL(key string) string {
	if c == nil || c.publicBase == "" {
		return ""
	}
	return strings.TrimRight(c.publicBase, "/") + "/" + strings.TrimLeft(key, "/")
}

// PutObject uploads data to R2 under key.
func (c *Client) PutObject(ctx context.Context, key, contentType string, data []byte) error {
	if !c.IsConfigured() {
		return fmt.Errorf("cloudflare R2 is not configured")
	}
	_, err := c.s3.PutObject(ctx, &s3.PutObjectInput{
		Bucket:      aws.String(c.bucket),
		Key:         aws.String(key),
		Body:        bytes.NewReader(data),
		ContentType: aws.String(contentType),
	})
	if err != nil {
		return fmt.Errorf("r2 PutObject(%s): %w", key, err)
	}
	return nil
}

// GetObject streams an object from R2; caller must close the returned ReadCloser.
func (c *Client) GetObject(ctx context.Context, key string) (io.ReadCloser, string, error) {
	if !c.IsConfigured() {
		return nil, "", fmt.Errorf("cloudflare R2 is not configured")
	}
	out, err := c.s3.GetObject(ctx, &s3.GetObjectInput{
		Bucket: aws.String(c.bucket),
		Key:    aws.String(key),
	})
	if err != nil {
		return nil, "", fmt.Errorf("r2 GetObject(%s): %w", key, err)
	}
	ct := "application/octet-stream"
	if out.ContentType != nil && *out.ContentType != "" {
		ct = *out.ContentType
	}
	return out.Body, ct, nil
}

// HeadObject verifies object existence and returns its content length and content type.
func (c *Client) HeadObject(ctx context.Context, key string) (int64, string, error) {
	if !c.IsConfigured() {
		return 0, "", fmt.Errorf("cloudflare R2 is not configured")
	}
	out, err := c.s3.HeadObject(ctx, &s3.HeadObjectInput{
		Bucket: aws.String(c.bucket),
		Key:    aws.String(key),
	})
	if err != nil {
		return 0, "", fmt.Errorf("r2 HeadObject(%s): %w", key, err)
	}
	var size int64
	if out.ContentLength != nil {
		size = *out.ContentLength
	}
	ct := "application/octet-stream"
	if out.ContentType != nil && *out.ContentType != "" {
		ct = *out.ContentType
	}
	return size, ct, nil
}

// DeleteObject removes an object from R2.
func (c *Client) DeleteObject(ctx context.Context, key string) error {
	if !c.IsConfigured() {
		return nil
	}
	_, err := c.s3.DeleteObject(ctx, &s3.DeleteObjectInput{
		Bucket: aws.String(c.bucket),
		Key:    aws.String(key),
	})
	if err != nil {
		return fmt.Errorf("r2 DeleteObject(%s): %w", key, err)
	}
	return nil
}

// HeadBucket checks R2 bucket reachability for readiness probes.
func (c *Client) HeadBucket(ctx context.Context) error {
	if !c.IsConfigured() {
		return nil
	}
	_, err := c.s3.HeadBucket(ctx, &s3.HeadBucketInput{Bucket: aws.String(c.bucket)})
	if err != nil {
		return fmt.Errorf("r2 HeadBucket: %w", err)
	}
	return nil
}

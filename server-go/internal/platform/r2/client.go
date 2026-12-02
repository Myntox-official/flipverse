package r2

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"strings"
	"time"

	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/util"
	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"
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
		o.HTTPClient = util.SharedHTTPClient(30 * time.Second)
		o.RequestChecksumCalculation = aws.RequestChecksumCalculationWhenRequired
		o.ResponseChecksumValidation = aws.ResponseChecksumValidationWhenRequired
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
	return c.PutObjectStream(ctx, key, contentType, bytes.NewReader(data), int64(len(data)))
}

// PutObjectStream streams an io.ReadSeeker directly to R2 without buffering the full object in RAM.
func (c *Client) PutObjectStream(ctx context.Context, key, contentType string, body io.ReadSeeker, size int64) error {
	if !c.IsConfigured() {
		return fmt.Errorf("cloudflare R2 is not configured")
	}
	input := &s3.PutObjectInput{
		Bucket:      aws.String(c.bucket),
		Key:         aws.String(key),
		Body:        body,
		ContentType: aws.String(contentType),
	}
	if size >= 0 {
		input.ContentLength = aws.Int64(size)
	}
	if _, err := c.s3.PutObject(ctx, input); err != nil {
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

// DeleteObjects removes up to 1,000 objects per R2 batch API call.
func (c *Client) DeleteObjects(ctx context.Context, keys []string) error {
	if !c.IsConfigured() || len(keys) == 0 {
		return nil
	}
	const maxBatch = 1000
	for start := 0; start < len(keys); start += maxBatch {
		end := min(start+maxBatch, len(keys))
		objs := make([]types.ObjectIdentifier, 0, end-start)
		for _, k := range keys[start:end] {
			if k != "" {
				objs = append(objs, types.ObjectIdentifier{Key: aws.String(k)})
			}
		}
		if len(objs) == 0 {
			continue
		}
		if _, err := c.s3.DeleteObjects(ctx, &s3.DeleteObjectsInput{
			Bucket: aws.String(c.bucket),
			Delete: &types.Delete{Objects: objs, Quiet: aws.Bool(true)},
		}); err != nil {
			return fmt.Errorf("r2 DeleteObjects(batch=%d): %w", len(objs), err)
		}
	}
	return nil
}

// DeletePrefix removes all objects stored under a key prefix (e.g., flipbooks/{id}/).
func (c *Client) DeletePrefix(ctx context.Context, prefix string) error {
	if !c.IsConfigured() || strings.TrimSpace(prefix) == "" {
		return nil
	}
	var token *string
	for {
		out, err := c.s3.ListObjectsV2(ctx, &s3.ListObjectsV2Input{
			Bucket:            aws.String(c.bucket),
			Prefix:            aws.String(prefix),
			ContinuationToken: token,
		})
		if err != nil {
			return fmt.Errorf("r2 ListObjectsV2(%s): %w", prefix, err)
		}
		if len(out.Contents) > 0 {
			keys := make([]string, 0, len(out.Contents))
			for _, obj := range out.Contents {
				if obj.Key != nil && *obj.Key != "" {
					keys = append(keys, *obj.Key)
				}
			}
			if err := c.DeleteObjects(ctx, keys); err != nil {
				return err
			}
		}
		if out.IsTruncated == nil || !*out.IsTruncated || out.NextContinuationToken == nil {
			break
		}
		token = out.NextContinuationToken
	}
	return nil
}

// GetObjectRange streams an object (or byte range) from R2 with Content-Type, Content-Range, and Content-Length.
func (c *Client) GetObjectRange(ctx context.Context, key, rangeHeader string) (io.ReadCloser, string, string, int64, error) {
	if !c.IsConfigured() {
		return nil, "", "", 0, fmt.Errorf("cloudflare R2 is not configured")
	}
	in := &s3.GetObjectInput{
		Bucket: aws.String(c.bucket),
		Key:    aws.String(key),
	}
	if strings.TrimSpace(rangeHeader) != "" {
		in.Range = aws.String(strings.TrimSpace(rangeHeader))
	}
	out, err := c.s3.GetObject(ctx, in)
	if err != nil {
		return nil, "", "", 0, fmt.Errorf("r2 GetObject(%s): %w", key, err)
	}
	ct := "application/octet-stream"
	if out.ContentType != nil && *out.ContentType != "" {
		ct = *out.ContentType
	}
	var cr string
	if out.ContentRange != nil {
		cr = *out.ContentRange
	}
	var cl int64 = -1
	if out.ContentLength != nil {
		cl = *out.ContentLength
	}
	return out.Body, ct, cr, cl, nil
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

import crypto from 'node:crypto';

export interface SigV4SignParams {
  method: string;
  path: string;
  host: string;
  region?: string;
  service?: string;
  accessKeyId: string;
  secretAccessKey: string;
  payload?: Buffer | string;
  extraHeaders?: Record<string, string>;
  date?: Date;
}

export interface SigV4SignResult {
  headers: Record<string, string>;
  authorization: string;
  amzDate: string;
  dateStamp: string;
  payloadHash: string;
  signature: string;
  stringToSign: string;
  canonicalRequest: string;
  credentialScope: string;
  signedHeaders: string;
}

export function getSignatureKey(key: string, dateStamp: string, regionName: string, serviceName: string): Buffer {
  const kDate = crypto.createHmac('sha256', `AWS4${key}`).update(dateStamp).digest();
  const kRegion = crypto.createHmac('sha256', kDate).update(regionName).digest();
  const kService = crypto.createHmac('sha256', kRegion).update(serviceName).digest();
  return crypto.createHmac('sha256', kService).update('aws4_request').digest();
}

export function signS3Request({
  method,
  path: uriPath,
  host,
  region = 'auto',
  service = 's3',
  accessKeyId,
  secretAccessKey,
  payload,
  extraHeaders = {},
  date = new Date()
}: SigV4SignParams): SigV4SignResult {
  const amzDate = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);

  const payloadBuffer = payload
    ? Buffer.isBuffer(payload)
      ? payload
      : Buffer.from(payload)
    : Buffer.alloc(0);
  const payloadHash = crypto.createHash('sha256').update(payloadBuffer).digest('hex');
  const canonicalUri = uriPath.startsWith('/') ? uriPath : `/${uriPath}`;

  const headersToSign: Record<string, string> = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate
  };

  for (const [key, value] of Object.entries(extraHeaders)) {
    headersToSign[key.toLowerCase()] = value.trim();
  }

  const sortedHeaderKeys = Object.keys(headersToSign).sort();
  const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${headersToSign[k]}\n`).join('');
  const signedHeaders = sortedHeaderKeys.join(';');
  const canonicalRequest = `${method.toUpperCase()}\n${canonicalUri}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const canonicalRequestHash = crypto.createHash('sha256').update(canonicalRequest).digest('hex');
  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${credentialScope}\n${canonicalRequestHash}`;
  const signingKey = getSignatureKey(secretAccessKey, dateStamp, region, service);
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign).digest('hex');
  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    headers: {
      ...headersToSign,
      Authorization: authorization
    },
    authorization,
    amzDate,
    dateStamp,
    payloadHash,
    signature,
    stringToSign,
    canonicalRequest,
    credentialScope,
    signedHeaders
  };
}

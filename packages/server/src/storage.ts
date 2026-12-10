import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/** Where encrypted item files live. Files go straight between the browser and storage. */
export interface ObjectStore {
  /** A link that accepts one PUT of exactly `size` bytes. */
  uploadUrl(key: string, size: number, expiresInSeconds: number): Promise<string>;
  downloadUrl(key: string, expiresInSeconds: number): Promise<string>;
  /** The stored size in bytes, or null when there is no such object. */
  size(key: string): Promise<number | null>;
  /** Removes the object; does nothing if it is already gone. */
  remove(key: string): Promise<void>;
}

export type S3Settings = {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
};

/** Any S3-compatible service: MinIO locally, Cloudflare R2 or similar in production. */
export function s3ObjectStore(settings: S3Settings) {
  const client = new S3Client({
    endpoint: settings.endpoint,
    region: settings.region,
    forcePathStyle: true,
    credentials: { accessKeyId: settings.accessKeyId, secretAccessKey: settings.secretAccessKey },
    // Presigned uploads must not demand checksum headers the browser does not send.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  const Bucket = settings.bucket;

  return {
    uploadUrl: (key, size, expiresIn) =>
      getSignedUrl(client, new PutObjectCommand({ Bucket, Key: key, ContentLength: size }), {
        expiresIn,
        // Signing the length means storage itself refuses a file of another size.
        signableHeaders: new Set(["content-length"]),
      }),
    downloadUrl: (key, expiresIn) =>
      getSignedUrl(client, new GetObjectCommand({ Bucket, Key: key }), { expiresIn }),
    async size(key) {
      try {
        const head = await client.send(new HeadObjectCommand({ Bucket, Key: key }));
        return head.ContentLength ?? null;
      } catch (error) {
        if (
          (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404
        )
          return null;
        throw error;
      }
    },
    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket, Key: key }));
    },
    /** For local development and tests; production buckets are made by infrastructure. */
    async ensureBucket() {
      try {
        await client.send(new HeadBucketCommand({ Bucket }));
      } catch {
        await client.send(new CreateBucketCommand({ Bucket }));
      }
    },
  } satisfies ObjectStore & { ensureBucket(): Promise<void> };
}

/** An in-memory store for tests. Its links are `memory:<key>?size=<n>`. */
export function memoryObjectStore() {
  const objects = new Map<string, Uint8Array>();
  const parse = (url: string) => {
    const match = /^memory:([^?]+)(?:\?size=(\d+))?$/.exec(url);
    if (!match) throw new Error(`not a memory link: ${url}`);
    return { key: match[1]!, size: match[2] === undefined ? null : Number(match[2]) };
  };
  return {
    objects,
    uploadUrl: async (key, size) => `memory:${key}?size=${size}`,
    downloadUrl: async (key) => `memory:${key}`,
    size: async (key) => objects.get(key)?.length ?? null,
    remove: async (key) => void objects.delete(key),
    /** Plays the browser's upload: returns the HTTP status storage would give. */
    put(url: string, body: Uint8Array) {
      const { key, size } = parse(url);
      if (size !== body.length) return 403;
      objects.set(key, body);
      return 200;
    },
    get: (url: string) => objects.get(parse(url).key),
  } satisfies ObjectStore & Record<string, unknown>;
}

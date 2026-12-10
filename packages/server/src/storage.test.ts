import { GenericContainer, Wait, type StartedTestContainer } from "testcontainers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { memoryObjectStore, s3ObjectStore, type ObjectStore } from "./storage";

let minio: StartedTestContainer;
let store: ReturnType<typeof s3ObjectStore>;

beforeAll(async () => {
  minio = await new GenericContainer("minio/minio:latest")
    .withCommand(["server", "/data"])
    .withEnvironment({ MINIO_ROOT_USER: "test", MINIO_ROOT_PASSWORD: "test-secret" })
    .withExposedPorts(9000)
    .withWaitStrategy(Wait.forHttp("/minio/health/ready", 9000))
    .start();
  store = s3ObjectStore({
    endpoint: `http://${minio.getHost()}:${minio.getMappedPort(9000)}`,
    region: "us-east-1",
    bucket: "items",
    accessKeyId: "test",
    secretAccessKey: "test-secret",
  });
  await store.ensureBucket();
}, 120_000);

afterAll(async () => {
  await minio?.stop();
});

const bytes = (n: number) => new Uint8Array(n).fill(7);

function behavesLikeAnObjectStore(
  name: string,
  make: () => ObjectStore,
  put: (url: string, body: Uint8Array) => Promise<number>,
) {
  describe(name, () => {
    it("accepts an upload of the declared size, reports its size, serves it and removes it", async () => {
      const s = make();
      const key = crypto.randomUUID();
      expect(await s.size(key)).toBeNull();
      expect(await put(await s.uploadUrl(key, 1000, 60), bytes(1000))).toBe(200);
      expect(await s.size(key)).toBe(1000);
      const res = await fetchOrMemory(s, await s.downloadUrl(key, 60));
      expect(res.length).toBe(1000);
      await s.remove(key);
      expect(await s.size(key)).toBeNull();
      await s.remove(key); // removing twice is fine
    });

    it("refuses an upload of any other size", async () => {
      const s = make();
      const key = crypto.randomUUID();
      expect(await put(await s.uploadUrl(key, 1000, 60), bytes(1001))).not.toBe(200);
      expect(await s.size(key)).toBeNull();
    });
  });
}

const memory = memoryObjectStore();
behavesLikeAnObjectStore(
  "memoryObjectStore",
  () => memory,
  async (url, body) => memory.put(url, body),
);
behavesLikeAnObjectStore(
  "s3ObjectStore (MinIO)",
  () => store,
  async (url, body) => (await fetch(url, { method: "PUT", body })).status,
);

async function fetchOrMemory(s: ObjectStore, url: string) {
  if (s === memory) return memory.get(url)!;
  return new Uint8Array(await (await fetch(url)).arrayBuffer());
}

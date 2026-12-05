import { createHash, webcrypto } from 'node:crypto';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { BoardDurableImageSession } from '@/components/whiteboard/board-session-image-assets';
import { toBoardFabricObjects } from '@/components/whiteboard/whiteboard-fabric-projection';
vi.mock('@/lib/api-client',()=>({apiUrl:(path:string)=>`https://api.test${path}`,getStoredSessionToken:()=> 'test-token'}));
const bytes=new Uint8Array([1,2,3,4]);
const digest=createHash('sha256').update(bytes).digest('hex');
const metadata={assetId:`board-image-${digest}`,mimeType:'image/png' as const,magicMimeType:'image/png' as const,byteSize:bytes.length,contentDigest:`sha256:${digest}`,intrinsicWidth:20,intrinsicHeight:10,persistence:'durable' as const};
const object={id:'image',schemaVersion:1 as const,kind:'image' as const,geometry:{x:0,y:0,width:200,height:100,rotation:0},text:'Image',style:{},parentId:null,orderKey:'',extensionData:{contentObject:{version:1,type:'image',status:'ready',...metadata,sourceUrl:null,crop:{x:0,y:0,width:1,height:1},opacity:1,borderColor:'#000000',borderWidth:0,cornerRadius:0,fileName:'image.png',replacementOf:null,failureCode:null}}};
let urls=0;
beforeEach(()=>{vi.stubGlobal('crypto',webcrypto);vi.spyOn(URL,'createObjectURL').mockImplementation(()=>`blob:image-${++urls}`);vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{});});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
const content=()=>new Response(bytes,{headers:{'content-type':'image/png'}});
describe('durable image session',()=>{
 it('calls the default browser fetch with its global receiver for upload and authenticated readback',async()=>{
  const receivers:unknown[]=[];
  vi.stubGlobal('fetch',function(this:unknown,_url:RequestInfo|URL,init?:RequestInit){
   receivers.push(this);if(this!==globalThis)throw new TypeError('Illegal invocation');
   return Promise.resolve(init?.method==='POST'?Response.json(metadata):content());
  });
  const session=new BoardDurableImageSession('board',()=>{});
  await expect(session.upload(new Blob([bytes],{type:'image/png'}),'image.png')).resolves.toEqual(metadata);
  expect(receivers).toEqual([globalThis,globalThis]);expect(session.get(metadata.assetId)).toBeDefined();session.dispose();
 });
 it('uploads authenticated multipart and verifies delivered bytes before returning ready metadata',async()=>{const fetcher=vi.fn(async(_url:RequestInfo|URL,init?:RequestInit)=>init?.method==='POST'?Response.json(metadata):content());const session=new BoardDurableImageSession('board',()=>{},fetcher);expect(await session.upload(new Blob([bytes],{type:'image/png'}),'image.png')).toEqual(metadata);expect(fetcher).toHaveBeenCalledTimes(2);expect(fetcher.mock.calls[0]?.[1]?.body).toBeInstanceOf(FormData);expect(fetcher.mock.calls[0]?.[1]?.headers).toMatchObject({Authorization:'Bearer test-token'});expect(session.get(metadata.assetId)?.objectUrl).toMatch(/^blob:/);session.dispose();});
 it('refresh and peer create new authenticated reads; canonical state has no transient URL',async()=>{const fetcher=vi.fn(async()=>content()),first=new BoardDurableImageSession('board',()=>{},fetcher);await first.ensure(metadata);const oldUrl=first.get(metadata.assetId)!.objectUrl;expect(toBoardFabricObjects([object],id=>first.get(id)?.objectUrl)[0]?.imageAssetUrl).toBe(oldUrl);first.dispose();const peer=new BoardDurableImageSession('board',()=>{},fetcher);expect(peer.get(metadata.assetId)).toBeUndefined();await peer.ensure(metadata);expect(fetcher).toHaveBeenCalledTimes(2);expect(peer.get(metadata.assetId)!.objectUrl).not.toBe(oldUrl);expect(JSON.stringify(object)).not.toContain('blob:');peer.dispose();});
 it('does not reuse a same-digest handle across boards',async()=>{const fetcher=vi.fn(async(_url:RequestInfo|URL)=>content()),a=new BoardDurableImageSession('a',()=>{},fetcher),b=new BoardDurableImageSession('b',()=>{},fetcher);await a.ensure(metadata);await b.ensure(metadata);expect(fetcher.mock.calls.map(call=>String(call[0]))).toEqual([expect.stringContaining('/whiteboards/a/'),expect.stringContaining('/whiteboards/b/')]);a.dispose();b.dispose();});
 it('fails closed on corruption and upload failure without installing a preview',async()=>{const corrupt=new BoardDurableImageSession('board',()=>{},vi.fn(async()=>new Response(new Uint8Array([9]),{headers:{'content-type':'image/png'}})));await expect(corrupt.ensure(metadata)).rejects.toThrow('IMAGE_ASSET_INTEGRITY');expect(corrupt.get(metadata.assetId)).toBeUndefined();const failed=new BoardDurableImageSession('board',()=>{},vi.fn(async()=>new Response(null,{status:503})));await expect(failed.upload(new Blob([bytes]),'a.png')).rejects.toThrow('IMAGE_ASSET_UNAVAILABLE');expect(failed.get(metadata.assetId)).toBeUndefined();corrupt.dispose();failed.dispose();});
 it('revocation clears existing previews, aborts pending reads and prevents further network requests',async()=>{const fetcher=vi.fn(async()=>content()),session=new BoardDurableImageSession('board',()=>{},fetcher);await session.ensure(metadata);fetcher.mockImplementationOnce(async()=>new Response(null,{status:403}));const other={...metadata,assetId:'board-image-'+'b'.repeat(64)};await expect(session.ensure(other)).rejects.toThrow('IMAGE_ACCESS_DENIED');expect(session.get(metadata.assetId)).toBeUndefined();await expect(session.ensure(metadata)).rejects.toThrow('IMAGE_SESSION_CLOSED');expect(fetcher).toHaveBeenCalledTimes(2);expect(URL.revokeObjectURL).toHaveBeenCalled();});
 it('an in-flight read cannot populate the cache after unmount',async()=>{let finish!:(r:Response)=>void;const session=new BoardDurableImageSession('board',()=>{},vi.fn(()=>new Promise<Response>(resolve=>{finish=resolve;})));const pending=session.ensure(metadata);session.dispose();finish(content());await expect(pending).rejects.toThrow('IMAGE_SESSION_CLOSED');expect(session.get(metadata.assetId)).toBeUndefined();});
});

describe("durable image download lifecycle", () => {
  it("skips a request cancelled before download starts", async () => {
    const fetcher = vi.fn(async () => content());
    const session = new BoardDurableImageSession("board", () => {}, fetcher);
    const controller = new AbortController();
    controller.abort();
    await expect(session.ensure(metadata, controller.signal)).rejects.toThrow("IMAGE_SESSION_CLOSED");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects a cancelled load even when the asset is cached", async () => {
    const session = new BoardDurableImageSession("board", () => {}, async () => content());
    await session.ensure(metadata);
    const controller = new AbortController();
    controller.abort();
    await expect(session.ensure(metadata, controller.signal)).rejects.toThrow("IMAGE_SESSION_CLOSED");
    session.dispose();
  });

  it("cancels body consumption when the caller cancels", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ cancel });
    const session = new BoardDurableImageSession("board", () => {},
      async () => new Response(body, { headers: { "content-type": "image/png" } }));
    const controller = new AbortController();
    const result = session.ensure(metadata, controller.signal).catch((error: Error) => error.message);
    await vi.waitFor(() => expect(body.locked).toBe(true));
    controller.abort();
    expect(cancel).toHaveBeenCalledOnce();
    expect(await result).toBe("IMAGE_SESSION_CLOSED");
  });

  it("cancels body consumption on board exit", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ cancel });
    const session = new BoardDurableImageSession("board", () => {},
      async () => new Response(body, { headers: { "content-type": "image/png" } }));
    const result = session.ensure(metadata).catch((error: Error) => error.message);
    await vi.waitFor(() => expect(body.locked).toBe(true));
    session.dispose();
    expect(cancel).toHaveBeenCalledOnce();
    expect(await result).toBe("IMAGE_SESSION_CLOSED");
  });

  it("validates dimensions when serving a cached reference", async () => {
    const session = new BoardDurableImageSession("board", () => {}, async () => content());
    await session.ensure(metadata);
    await expect(session.ensure({ ...metadata, intrinsicWidth: 50 })).rejects.toThrow("IMAGE_ASSET_INTEGRITY");
    session.dispose();
  });

  it("checks every reference that joins an in-flight download", async () => {
    const fetcher = vi.fn(async () => content());
    const session = new BoardDurableImageSession("board", () => {}, fetcher);
    const first = session.ensure(metadata);
    await expect(session.ensure({ ...metadata, byteSize: 2 })).rejects.toThrow("IMAGE_ASSET_INTEGRITY");
    await expect(first).resolves.toMatchObject(metadata);
    expect(fetcher).toHaveBeenCalledOnce();
    session.dispose();
  });

  it("accepts equivalent media type spelling and parameters", async () => {
    const session = new BoardDurableImageSession("board", () => {}, async () =>
      new Response(bytes, { headers: { "content-type": "Image/PNG ; charset=binary" } }));
    await expect(session.ensure(metadata)).resolves.toMatchObject(metadata);
    session.dispose();
  });

  it("stops before reading content served as the wrong type", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ start(stream) { stream.enqueue(bytes); stream.close(); }, cancel });
    const response = new Response(body, { headers: { "content-type": "text/html" } });
    const session = new BoardDurableImageSession("board", () => {}, async () => response);
    await expect(session.ensure(metadata)).rejects.toThrow("IMAGE_ASSET_INTEGRITY");
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("stops at the expected asset size without buffering extra bytes", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ start(stream) { stream.enqueue(new Uint8Array(5)); }, cancel });
    const session = new BoardDurableImageSession("board", () => {},
      async () => new Response(body, { headers: { "content-type": "image/png" } }));
    const result = session.ensure(metadata).catch((error: Error) => error.message);
    await expect(Promise.race([result, new Promise(resolve => setTimeout(resolve, 100, "stalled"))])).resolves.toBe("IMAGE_ASSET_INTEGRITY");
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("releases a failed request body before the user retries", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ cancel });
    const session = new BoardDurableImageSession("board", () => {}, async () => new Response(body, { status: 503 }));
    await expect(session.ensure(metadata)).rejects.toThrow("IMAGE_ASSET_UNAVAILABLE");
    expect(cancel).toHaveBeenCalledOnce();
  });
});

describe("durable image retries and concurrent downloads", () => {
  it("clears a stalled download waiting for headers", async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn<typeof fetch>((_, init) => new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      }));
      const session = new BoardDurableImageSession("board", () => {}, fetcher);
      const outcome = session.ensure(metadata).catch((error: Error) => error.message);
      await vi.advanceTimersByTimeAsync(30_000);
      await expect(Promise.race([outcome, Promise.resolve().then(() => "stalled")])).resolves.toBe("IMAGE_ASSET_TIMEOUT");
    } finally { vi.useRealTimers(); }
  });

  it("clears a stalled download waiting for remaining bytes", async () => {
    vi.useFakeTimers();
    try {
      const cancel = vi.fn();
      const body = new ReadableStream<Uint8Array>({ cancel });
      const session = new BoardDurableImageSession("board", () => {}, async () =>
        new Response(body, { headers: { "content-type": "image/png" } }));
      const outcome = session.ensure(metadata).catch((error: Error) => error.message);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(cancel).toHaveBeenCalledOnce();
      await expect(outcome).resolves.toBe("IMAGE_ASSET_TIMEOUT");
    } finally { vi.useRealTimers(); }
  });

  it("clears a stalled upload without running readback", async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn<typeof fetch>((_, init) => new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      }));
      const session = new BoardDurableImageSession("board", () => {}, fetcher);
      const outcome = session.upload(new Blob([bytes]), "photo.png").catch((error: Error) => error.message);
      await vi.advanceTimersByTimeAsync(30_000);
      await expect(Promise.race([outcome, Promise.resolve().then(() => "stalled")])).resolves.toBe("IMAGE_ASSET_TIMEOUT");
      expect(fetcher).toHaveBeenCalledOnce();
    } finally { vi.useRealTimers(); }
  });

  it("lets a joined caller cancel while the initiating caller continues", async () => {
    let finish!: (value: Response) => void;
    const session = new BoardDurableImageSession("board", () => {}, () => new Promise(resolve => { finish = resolve; }));
    const first = session.ensure(metadata);
    const controller = new AbortController();
    const second = session.ensure(metadata, controller.signal).catch((error: Error) => error.message);
    controller.abort();
    const outcome = await Promise.race([second, new Promise(resolve => setTimeout(resolve, 30, "stalled"))]);
    finish(content());
    await expect(first).resolves.toMatchObject(metadata);
    expect(outcome).toBe("IMAGE_SESSION_CLOSED");
  });

  it("preserves a joined caller when the initiating caller cancels", async () => {
    const fetcher = vi.fn<typeof fetch>((_, init) => new Promise((resolve, reject) => {
      const signal = init?.signal;
      signal?.addEventListener("abort", () => reject(new Error("upstream cancelled")), { once: true });
      setTimeout(() => resolve(content()), 20);
    }));
    const session = new BoardDurableImageSession("board", () => {}, fetcher);
    const controller = new AbortController();
    const first = session.ensure(metadata, controller.signal).catch((error: Error) => error.message);
    const second = session.ensure(metadata);
    controller.abort();
    await expect(first).resolves.toBe("IMAGE_SESSION_CLOSED");
    await expect(second).resolves.toMatchObject(metadata);
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("starts a new transfer when retry immediately follows cancellation", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementationOnce((_, init) => new Promise((_, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("upstream cancelled")), { once: true });
    })).mockImplementation(async () => content());
    const session = new BoardDurableImageSession("board", () => {}, fetcher);
    const controller = new AbortController();
    const old = session.ensure(metadata, controller.signal).catch(() => {});
    controller.abort();
    await expect(session.ensure(metadata)).resolves.toMatchObject(metadata);
    await old;
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("distinguishes storage rate limiting from a connectivity problem", async () => {
    const session = new BoardDurableImageSession("board", () => {}, async () => new Response(null, { status: 429 }));
    await expect(session.ensure(metadata)).rejects.toThrow("IMAGE_ASSET_RATE_LIMITED");
  });

  it("translates upload size rejection into the same error as local validation", async () => {
    const session = new BoardDurableImageSession("board", () => {}, async () => new Response(null, { status: 413 }));
    await expect(session.upload(new Blob([bytes]), "photo.png")).rejects.toThrow("IMAGE_TOO_LARGE");
  });

  it("reports rejected image content separately from server availability", async () => {
    const session = new BoardDurableImageSession("board", () => {}, async () => new Response(null, { status: 400 }));
    await expect(session.upload(new Blob([bytes]), "photo.png")).rejects.toThrow("IMAGE_DECODE_FAILED");
  });

  it("recognizes an invalid upload receipt and keeps the cache empty", async () => {
    const session = new BoardDurableImageSession("board", () => {}, async () => Response.json({ id: metadata.assetId }));
    await expect(session.upload(new Blob([bytes]), "photo.png")).rejects.toThrow("IMAGE_ASSET_INTEGRITY");
    expect(session.get(metadata.assetId)).toBeUndefined();
  });
});

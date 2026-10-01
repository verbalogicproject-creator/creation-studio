// Sample packs: what names claim (the real name shapes), the path guard (inside a root, outside, `..`, symlink escapes) on a temp folder, the index and paging on
// a small fixture pack, "use" (idempotent, by content), streaming with Range, forgetting, and the Origin guard through the real app. The user's real pack is never
// registered here, and the data folder is vitest's throwaway one.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { assetPath, getAsset } from "@creation-studio/core";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { decodeWav } from "../../../packages/synth/src/engine/sampler.ts";
import { claimText, folderType, nameClaims } from "../src/packnames.ts";

vi.mock("../src/jobs.ts", () => ({ startJob: () => "job-spy", jobStream: () => undefined }));
vi.mock("../src/realtime.ts", () => ({ realtimeSocket: () => ({}) }));

const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "packs-test-")));
const home = path.join(base, "home"); // the allowed root
const elsewhere = path.join(base, "elsewhere"); // outside it
const pack = path.join(home, "Download", "TEST KIT");
process.env.STUDIO_PACK_ROOTS = home;

/** A mono 16-bit 48 kHz WAV of `seconds`, a sine of `hz` (different hz, different bytes). */
function wav(seconds = 0.05, hz = 440): Buffer {
  const rate = 48000, n = Math.round(seconds * rate), data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 12000), i * 2);
  const head = Buffer.alloc(44);
  head.write("RIFF", 0); head.writeUInt32LE(36 + data.length, 4); head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write("data", 36); head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}
const put = (rel: string, bytes: Buffer | string) => {
  const file = path.join(pack, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
};

beforeAll(() => {
  fs.mkdirSync(elsewhere, { recursive: true });
  for (let i = 1; i <= 7; i++) put(`KICKS/@icceplugg KICK ${i}.wav`, wav(0.05, 50 + i));
  for (let i = 1; i <= 3; i++) put(`SNARES/@icceplugg SNARE ${i}.wav`, wav(0.1, 200 + i));
  put("HIHATS/@icceplugg HAT 1.wav", wav(0.03, 9000));
  put("OPENHATS/@icceplugg OPEN 1.wav", wav(0.2, 8000));
  put("CRASH/@icceplugg CRASH 1.wav", wav(0.3, 7000));
  put("CRASH/@icceplugg CRASH 2.wav", wav(0.3, 7100));
  put("PERCS/@icceplugg PERC 1.wav", wav(0.06, 700));
  put("808/MONO 808/@icceplugg 808 A#min 1.wav", wav(0.2, 55));
  put("808/STEREO 808/@icceplugg 808 2.wav", wav(0.2, 56));
  put("MELODIES/@icceplugg MELODY 140 BPM A# Phrygian KYOTO.wav", wav(0.5, 440));
  put("FX/@icceplugg FX 1.wav", wav(0.1, 3000));
  for (let i = 1; i <= 130; i++) put(`FOLEY/@icceplugg FOLEY ${i}.wav`, wav(0.02, 1000 + i));
  put("HAT PATTERNS/pattern 1.mid", "MThd");
  put("FL Studio folder.nfo", "[settings]");
  put("KICKS/notes.txt", "not audio");
  put(".hidden/secret.wav", wav());
  fs.writeFileSync(path.join(elsewhere, "outside.wav"), wav(0.05, 999));
  // links: a folder and a file inside the pack that point outside it
  fs.symlinkSync(elsewhere, path.join(pack, "LINKED"));
  fs.symlinkSync(path.join(elsewhere, "outside.wav"), path.join(pack, "KICKS", "escape.wav"));
});

const { packRoutes, allowedRoots, cleanRelative, isInside, resolveInPack, scanPack, wavSeconds } = await import("../src/packs.ts");
const send = (p: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) => packRoutes.request(p, { method, headers: { "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const json = async <T,>(res: Response) => (await res.json()) as T;
type Summary = { id: string; name: string; path: string; files: number; bytes: number; midi: number; folders: { dir: string; files: number; type: string | null; tag: string }[] };
type PageT = { total: number; offset: number; limit: number; files: { path: string; name: string; dir: string; type: string | null; tag: string; seconds: number | null; claim: string | null; claims: { bpm?: number; key?: { tonic: string; mode?: string; text: string } } }[] };

describe("what names claim", () => {
  it("reads the tempo and key a real file name says, as claims", () => {
    expect(nameClaims("@icceplugg CLAP 3GP.wav")).toEqual({});
    expect(nameClaims("@icceplugg AMBIENCE C#min TRAVIS.wav")).toEqual({ key: { tonic: "C#", mode: "minor", text: "C# minor" } });
    expect(nameClaims("@icceplugg MELODY 140 BPM A# Phrygian KYOTO.wav")).toEqual({ bpm: 140, key: { tonic: "A#", mode: "Phrygian", text: "A# Phrygian" } });
  });
  it("accepts the other usual spellings: Fmin, Am, a flat, a key and mode in two words, BPM with no space", () => {
    expect(nameClaims("pad Fmin.wav").key).toEqual({ tonic: "F", mode: "minor", text: "F minor" });
    expect(nameClaims("pad Am.wav").key?.mode).toBe("minor");
    expect(nameClaims("pad Eb major.wav").key).toEqual({ tonic: "Eb", mode: "major", text: "Eb major" });
    expect(nameClaims("pad C Dorian.wav").key).toEqual({ tonic: "C", mode: "Dorian", text: "C Dorian" });
    expect(nameClaims("loop 128BPM.wav").bpm).toBe(128);
  });
  it("a lone capital letter is not a key, and a name with no key or tempo says nothing", () => {
    expect(nameClaims("@icceplugg KICK B 4.wav")).toEqual({});
    expect(nameClaims("@icceplugg A.wav")).toEqual({});
    expect(nameClaims("808 hit 12.wav")).toEqual({});
  });
  it("ignores the producer tag and the extension, and a tempo out of range", () => {
    expect(nameClaims("@C#min KICK.wav")).toEqual({});
    expect(nameClaims("loop 9 BPM.wav").bpm).toBeUndefined();
    expect(nameClaims("loop 999 BPM.wav").bpm).toBeUndefined();
  });
  it("words them as claims, never as measured", () => {
    expect(claimText(nameClaims("@icceplugg MELODY 140 BPM A# Phrygian KYOTO.wav"))).toBe("name says: 140 BPM, A# Phrygian");
    expect(claimText(nameClaims("@icceplugg AMBIENCE C#min TRAVIS.wav"))).toBe("name says: C# minor");
    expect(claimText({})).toBeUndefined();
  });
  it("the top folder is the type: kicks, snares, claps and snaps, hats, open hats, crash, percs, FX; the rest keep their name as a free tag", () => {
    const t = (f: string) => folderType(f).type;
    expect([t("KICKS"), t("SNARES"), t("CLAPS"), t("SNAPS"), t("HIHATS"), t("OPENHATS"), t("CRASH"), t("PERCS"), t("FX")]).toEqual(["kick", "snare", "clap", "clap", "hat-closed", "hat-open", "cymbal", "perc", "other"]);
    expect(t("FOLEY")).toBeUndefined();
    expect(folderType("REECE BASS")).toEqual({ type: undefined, tag: "reece bass" });
    expect(t("Open Hats")).toBe("hat-open"); // spaces and case do not matter
  });
});

describe("the path guard", () => {
  it("only the allowed roots count: STUDIO_PACK_ROOTS replaces the defaults", () => {
    expect(allowedRoots()).toEqual([home].map((r) => fs.realpathSync(r)).filter((r) => fs.existsSync(r)));
  });
  it("a folder inside a root is accepted, outside, relative, missing, or a plain file are refused in plain words", async () => {
    fs.mkdirSync(pack, { recursive: true });
    expect((await send("/", "POST", { path: elsewhere })).status).toBe(403);
    const outside = await send("/", "POST", { path: elsewhere });
    expect((await json<{ error: string }>(outside)).error).toBe("That folder is outside the allowed places.");
    expect((await send("/", "POST", { path: "Download/TEST KIT" })).status).toBe(422);
    expect((await send("/", "POST", { path: path.join(home, "nope") })).status).toBe(404);
    expect((await send("/", "POST", { path: path.join(pack, "KICKS", "@icceplugg KICK 1.wav") })).status).toBe(422);
    expect((await send("/", "POST", {})).status).toBe(422);
  });
  it("a `..` that leaves the root, and a symlink that leaves it, are refused (the real path decides)", async () => {
    expect((await send("/", "POST", { path: `${pack}/../../../elsewhere` })).status).toBe(403);
    fs.symlinkSync(elsewhere, path.join(home, "sneaky"));
    expect((await send("/", "POST", { path: path.join(home, "sneaky") })).status).toBe(403);
  });
  it("isInside means equal or below, not just a shared prefix", () => {
    expect(isInside("/a/b", "/a/b")).toBe(true);
    expect(isInside("/a/b/c", "/a/b")).toBe(true);
    expect(isInside("/a/bc", "/a/b")).toBe(false);
  });
  it("a path in a pack is refused when it is absolute, has .., is empty or has a NUL", () => {
    for (const bad of ["", "/etc/passwd", "../x.wav", "KICKS/../../x.wav", "KICKS\\..\\..\\x.wav", "C:\\x.wav", "a\0b.wav"]) expect(cleanRelative(bad), JSON.stringify(bad)).toBeUndefined();
    expect(cleanRelative("KICKS/a b.wav")).toEqual(["KICKS", "a b.wav"]);
    expect(cleanRelative("./KICKS//a.wav")).toEqual(["KICKS", "a.wav"]);
  });
  it("a file whose real path leaves the pack is refused, a non-audio file too, a missing one is 404", () => {
    const root = fs.realpathSync(pack);
    expect(resolveInPack(root, "KICKS/@icceplugg KICK 1.wav")).toHaveProperty("file");
    expect(resolveInPack(root, "KICKS/escape.wav")).toMatchObject({ status: 403 });
    expect(resolveInPack(root, "LINKED/outside.wav")).toMatchObject({ status: 403 });
    expect(resolveInPack(root, "KICKS/notes.txt")).toMatchObject({ status: 400 });
    expect(resolveInPack(root, "KICKS/none.wav")).toMatchObject({ status: 404 });
    expect(resolveInPack(root, "../elsewhere/outside.wav")).toMatchObject({ status: 400 });
  });
  it("indexing does not follow symlinks and skips dot folders", () => {
    const { files } = scanPack(fs.realpathSync(pack));
    expect(files.some((f) => f.path.startsWith("LINKED/") || f.name === "escape.wav" || f.path.startsWith(".hidden/"))).toBe(false);
  });
});

describe("register, list and page", () => {
  let id = "";
  it("registers a folder once (again: the same pack), and remembers it in the data folder", async () => {
    const res = await send("/", "POST", { path: pack });
    expect(res.status).toBe(201);
    const body = await json<{ pack: Summary; reused: boolean }>(res);
    expect(body.reused).toBe(false);
    id = body.pack.id;
    expect(body.pack.name).toBe("TEST KIT");
    expect(id).toMatch(/^test-kit-[0-9a-f]{8}$/);
    const again = await send("/", "POST", { path: pack });
    expect(again.status).toBe(200);
    expect((await json<{ pack: Summary; reused: boolean }>(again)).pack.id).toBe(id);
    const listed = (await json<{ packs: Summary[] }>(await send("/"))).packs;
    expect(listed.filter((p) => p.id === id)).toHaveLength(1);
  });
  it("counts audio files only, MIDI apart, and the folders with their counts and types", async () => {
    const p = (await json<{ pack: Summary }>(await send(`/${id}`))).pack;
    expect(p.files).toBe(7 + 3 + 1 + 1 + 2 + 1 + 1 + 1 + 1 + 1 + 130);
    expect(p.midi).toBe(1);
    const dirs = Object.fromEntries(p.folders.map((f) => [f.dir, f]));
    expect(dirs.KICKS).toMatchObject({ files: 7, type: "kick", tag: "kicks" });
    expect(dirs.FOLEY).toMatchObject({ files: 130, type: null, tag: "foley" });
    expect(dirs["808/MONO 808"]).toMatchObject({ files: 1, type: null, tag: "808" });
    expect(dirs["808/STEREO 808"]!.files).toBe(1);
    expect(dirs.OPENHATS!.type).toBe("hat-open");
    expect(dirs.FX!.type).toBe("other");
    expect(Object.keys(dirs).some((d) => d.includes("LINKED") || d.includes(".hidden") || d.includes("HAT PATTERNS"))).toBe(false);
  });
  it("pages a big folder: 130 foley files in pages of 50", async () => {
    const page = async (offset: number, limit = 50) => json<PageT>(await send(`/${id}/files?dir=FOLEY&offset=${offset}&limit=${limit}`));
    const a = await page(0), b = await page(50), c = await page(100);
    expect([a.total, a.files.length, b.files.length, c.files.length]).toEqual([130, 50, 50, 30]);
    expect(new Set([...a.files, ...b.files, ...c.files].map((f) => f.path)).size).toBe(130);
    expect(a.files[0]!.name).toBe("@icceplugg FOLEY 1.wav");
    expect(a.files[9]!.name).toBe("@icceplugg FOLEY 10.wav"); // natural order: 10 comes after 9, not after 1
    expect((await send(`/${id}/files?limit=500`)).status).toBe(422);
  });
  it("filters by type and by words of the name, and gives the length of a WAV from its header", async () => {
    const kicks = await json<PageT>(await send(`/${id}/files?type=kick`));
    expect(kicks.total).toBe(7);
    expect(kicks.files.every((f) => f.type === "kick" && f.dir === "KICKS")).toBe(true);
    const cymbals = await json<PageT>(await send(`/${id}/files?type=cymbal`));
    expect(cymbals.files.map((f) => f.name)).toEqual(["@icceplugg CRASH 1.wav", "@icceplugg CRASH 2.wav"]);
    expect((await json<PageT>(await send(`/${id}/files?q=snare%202`))).files.map((f) => f.name)).toEqual(["@icceplugg SNARE 2.wav"]);
    const snare = (await json<PageT>(await send(`/${id}/files?dir=SNARES&limit=1`))).files[0]!;
    expect(snare.seconds).toBeCloseTo(0.1, 2);
  });
  it("carries the claims the names make, worded as claims", async () => {
    const melodies = await json<PageT>(await send(`/${id}/files?dir=MELODIES`));
    expect(melodies.files[0]!.claims).toMatchObject({ bpm: 140, key: { tonic: "A#", mode: "Phrygian" } });
    expect(melodies.files[0]!.claim).toBe("name says: 140 BPM, A# Phrygian");
    const mono = await json<PageT>(await send(`/${id}/files?dir=${encodeURIComponent("808/MONO 808")}`));
    expect(mono.files[0]!.claim).toBe("name says: A# minor");
    expect(mono.files[0]!.tag).toBe("808");
    const kick = (await json<PageT>(await send(`/${id}/files?dir=KICKS&limit=1`))).files[0]!;
    expect(kick.claim).toBeNull();
  });
  it("`under` takes a folder and everything below it, and `dir` only that folder", async () => {
    const under = await json<PageT>(await send(`/${id}/files?under=808`));
    expect(under.total).toBe(2);
    expect(under.files.map((f) => f.dir).sort()).toEqual(["808/MONO 808", "808/STEREO 808"]);
    expect((await json<PageT>(await send(`/${id}/files?under=${encodeURIComponent("808/MONO 808")}`))).total).toBe(1);
    expect((await json<PageT>(await send(`/${id}/files?dir=808`))).total).toBe(0);
    expect((await json<PageT>(await send(`/${id}/files?under=KICKS&q=kick%203`))).files.map((f) => f.name)).toEqual(["@icceplugg KICK 3.wav"]);
    expect((await json<PageT>(await send(`/${id}/files?under=KIC`))).total).toBe(0); // a name is not a prefix of a folder
  });
  it("finds a WAV's length even when a big metadata chunk comes before the audio (the length was missing for such files)", () => {
    const plain = wav(0.25, 300);
    const list = Buffer.alloc(8 + 9000);
    list.write("LIST", 0);
    list.writeUInt32LE(9000, 4);
    const withList = Buffer.concat([plain.subarray(0, 36), list, plain.subarray(36)]); // fmt chunk, then 9 KB of LIST, then data
    withList.writeUInt32LE(withList.length - 8, 4);
    const f = path.join(home, "biglist.wav");
    fs.writeFileSync(f, withList);
    expect(wavSeconds(f)).toBeCloseTo(0.25, 3);
    // a data size that claims more than the file holds is cut to the file
    const lying = Buffer.from(plain);
    lying.writeUInt32LE(0x7fffffff, 40);
    fs.writeFileSync(f, lying);
    expect(wavSeconds(f)).toBeCloseTo(0.25, 3);
    fs.rmSync(f);
  });
  it("reads a WAV's length from the header and nothing else", () => {
    expect(wavSeconds(path.join(pack, "KICKS", "@icceplugg KICK 1.wav"))).toBeCloseTo(0.05, 3);
    expect(wavSeconds(path.join(pack, "KICKS", "notes.txt"))).toBeNull();
  });

  describe("MIDI patterns", () => {
    it("lists the pack's .mid files (not as audio), and reads one with the same path guard, .mid only, up to 1 MB", async () => {
      const list = await json<{ files: { path: string; name: string; bytes: number }[] }>(await send(`/${id}/midi`));
      expect(list.files).toEqual([{ path: "HAT PATTERNS/pattern 1.mid", name: "pattern 1.mid", bytes: 4 }]);
      const file = await send(`/${id}/midi/file?path=${encodeURIComponent("HAT PATTERNS/pattern 1.mid")}`);
      expect(file.status).toBe(200);
      expect(Buffer.from(await file.arrayBuffer()).toString("ascii")).toBe("MThd");
      expect(file.headers.get("content-type")).toBe("audio/midi");
      // not audio, and audio is not MIDI
      expect((await send(`/${id}/file?path=${encodeURIComponent("HAT PATTERNS/pattern 1.mid")}`)).status).toBe(400);
      expect((await send(`/${id}/midi/file?path=${encodeURIComponent("KICKS/@icceplugg KICK 1.wav")}`)).status).toBe(400);
      // the guard
      for (const rel of ["../elsewhere/x.mid", "/etc/passwd", "HAT PATTERNS/none.mid", "KICKS/notes.txt"]) expect((await send(`/${id}/midi/file?path=${encodeURIComponent(rel)}`)).status, rel).toBeGreaterThanOrEqual(400);
      expect((await send("/no-such-pack/midi")).status).toBe(404);
    });
    it("refuses a MIDI file over 1 MB with a plain sentence, and a symlinked one that leaves the pack", async () => {
      const big = path.join(pack, "HAT PATTERNS", "big.mid");
      fs.writeFileSync(big, Buffer.alloc(1024 * 1024 + 1));
      try {
        const res = await send(`/${id}/midi/file?path=${encodeURIComponent("HAT PATTERNS/big.mid")}`);
        expect(res.status).toBe(413);
        expect((await json<{ error: string }>(res)).error).toContain("over the 1024 KB");
      } finally {
        fs.rmSync(big, { force: true });
      }
      fs.writeFileSync(path.join(elsewhere, "outside.mid"), "MThd");
      fs.symlinkSync(path.join(elsewhere, "outside.mid"), path.join(pack, "HAT PATTERNS", "escape.mid"));
      expect((await send(`/${id}/midi/file?path=${encodeURIComponent("HAT PATTERNS/escape.mid")}`)).status).toBe(403);
      fs.rmSync(path.join(pack, "HAT PATTERNS", "escape.mid"));
    });
  });

  describe("preview, use, forget", () => {
    it("streams a file, and a Range of it, with the right bytes", async () => {
      const rel = "KICKS/@icceplugg KICK 1.wav";
      const whole = Buffer.from(await (await send(`/${id}/file?path=${encodeURIComponent(rel)}`)).arrayBuffer());
      expect(whole.equals(fs.readFileSync(path.join(pack, rel)))).toBe(true);
      const part = await send(`/${id}/file?path=${encodeURIComponent(rel)}`, "GET", undefined, { range: "bytes=10-19" });
      expect(part.status).toBe(206);
      expect(part.headers.get("content-range")).toBe(`bytes 10-19/${whole.length}`);
      expect(part.headers.get("content-type")).toBe("audio/wav");
      expect(Buffer.from(await part.arrayBuffer()).equals(whole.subarray(10, 20))).toBe(true);
      expect((await send(`/${id}/file?path=${encodeURIComponent(rel)}`, "GET", undefined, { range: "bytes=99999999-" })).status).toBe(416);
    });
    it("refuses paths that escape, that are not audio, or that are missing, on the file route and the use route alike", async () => {
      for (const rel of ["../elsewhere/outside.wav", "KICKS/escape.wav", "LINKED/outside.wav", "KICKS/notes.txt", "KICKS/none.wav", "/etc/passwd"]) {
        const get = await send(`/${id}/file?path=${encodeURIComponent(rel)}`);
        const use = await send(`/${id}/use`, "POST", { path: rel });
        expect(get.status, rel).toBeGreaterThanOrEqual(400);
        expect(use.status, rel).toBe(get.status);
      }
      expect((await send("/no-such-pack/file?path=a.wav")).status).toBe(404);
    });
    it("use copies the file into the library as a 48 kHz WAV asset, with the pack as provenance and a licence that says the terms are unknown", async () => {
      const rel = "SNARES/@icceplugg SNARE 1.wav";
      const res = await send(`/${id}/use`, "POST", { path: rel });
      expect(res.status).toBe(201);
      const out = await json<{ asset: { id: string; kind: string; model: string; title: string; meta: { licence: string; pack: { id: string; name: string; path: string; type: string; sha1: string } } }; ref: { id: string; provider: string; licence: string }; reused: boolean }>(res);
      expect(out.reused).toBe(false);
      expect(out.asset).toMatchObject({ kind: "derived", model: "pack", title: "@icceplugg SNARE 1" });
      expect(out.asset.meta.licence).toBe("pack: TEST KIT, terms unknown");
      expect(out.asset.meta.pack).toMatchObject({ id, name: "TEST KIT", path: rel, type: "snare" });
      expect(out.ref).toEqual({ id: out.asset.id, provider: "pack", licence: "pack: TEST KIT, terms unknown" });
      const d = decodeWav(new Uint8Array(fs.readFileSync(assetPath(getAsset(out.asset.id)!))));
      expect(d.rate).toBe(48000);
      expect(fs.readFileSync(path.join(pack, rel)).length).toBeGreaterThan(0); // the pack's own file is untouched
    });
    it("using the same file again returns the same asset (200, reused), and so does another file with the same content", async () => {
      const rel = "SNARES/@icceplugg SNARE 2.wav";
      const first = await json<{ asset: { id: string }; reused: boolean }>(await send(`/${id}/use`, "POST", { path: rel }));
      const second = await send(`/${id}/use`, "POST", { path: rel });
      expect(second.status).toBe(200);
      const again = await json<{ asset: { id: string }; reused: boolean }>(second);
      expect(again.reused).toBe(true);
      expect(again.asset.id).toBe(first.asset.id);
      put("PERCS/copy of snare 2.wav", fs.readFileSync(path.join(pack, rel)));
      await send("/", "POST", { path: pack }); // (registered already: the index refreshes on its own after a minute; the file route reads the disk now)
      const copy = await json<{ asset: { id: string }; reused: boolean }>(await send(`/${id}/use`, "POST", { path: "PERCS/copy of snare 2.wav" }));
      expect(copy.asset.id).toBe(first.asset.id);
    });
    it("a file over the size a sample may be is refused with a hint", async () => {
      const big = path.join(pack, "FX", "huge.wav");
      fs.writeFileSync(big, Buffer.alloc(51 * 1024 * 1024));
      try {
        const res = await send(`/${id}/use`, "POST", { path: "FX/huge.wav" });
        expect(res.status).toBe(413);
        expect((await json<{ error: string }>(res)).error).toContain("Cut it first");
      } finally {
        fs.rmSync(big, { force: true });
      }
    });
    it("forgetting a pack forgets the index only: the folder and the assets made from it stay", async () => {
      const used = await json<{ asset: { id: string } }>(await send(`/${id}/use`, "POST", { path: "KICKS/@icceplugg KICK 3.wav" }));
      expect((await send(`/${id}`, "DELETE")).status).toBe(200);
      expect((await json<{ packs: Summary[] }>(await send("/"))).packs.some((p) => p.id === id)).toBe(false);
      expect((await send(`/${id}`)).status).toBe(404);
      expect((await send(`/${id}`, "DELETE")).status).toBe(404);
      expect(fs.existsSync(path.join(pack, "KICKS", "@icceplugg KICK 3.wav"))).toBe(true);
      expect(getAsset(used.asset.id)).not.toBeNull();
      expect(JSON.parse(fs.readFileSync(path.join(process.env.STUDIO_DATA!, "packs.json"), "utf8")).packs.some((p: { id: string }) => p.id === id)).toBe(false);
    });
    it("an empty folder is not a pack: no audio files found", async () => {
      const empty = path.join(home, "empty-folder");
      fs.mkdirSync(empty, { recursive: true });
      fs.writeFileSync(path.join(empty, "readme.txt"), "x");
      const res = await send("/", "POST", { path: empty });
      expect(res.status).toBe(422);
      expect((await json<{ error: string }>(res)).error).toBe("No audio files found in that folder.");
    });
  });
});

describe("behind the Origin guard (the real app)", () => {
  const THIS_DEVICE = { incoming: { socket: { remoteAddress: "127.0.0.1" } } };
  it("refuses a cross-site page before any handler runs, on every method, and lets a caller with no Origin through", async () => {
    const { app } = await import("../src/app.ts");
    const call = (p: string, init: RequestInit = {}) => app.request(p, init, THIS_DEVICE);
    const LOCAL = { host: "127.0.0.1:5174" };
    const evil = { ...LOCAL, origin: "https://evil.example", "content-type": "application/json" };
    expect((await call("/api/packs", { headers: evil })).status).toBe(403);
    expect((await call("/api/packs", { method: "POST", headers: evil, body: JSON.stringify({ path: pack }) })).status).toBe(403);
    expect((await call("/api/packs/x/use", { method: "POST", headers: evil, body: JSON.stringify({ path: "a.wav" }) })).status).toBe(403);
    expect((await call("/api/packs/x", { method: "DELETE", headers: evil })).status).toBe(403);
    expect((await call("/api/packs/x/file?path=a.wav", { headers: evil })).status).toBe(403);
    expect((await call("/api/packs", { headers: LOCAL })).status).toBe(200); // curl, the CLI: no Origin
    expect((await call("/api/packs", { headers: { ...LOCAL, origin: "http://127.0.0.1:5174" } })).status).toBe(200); // the built web app
  });
});

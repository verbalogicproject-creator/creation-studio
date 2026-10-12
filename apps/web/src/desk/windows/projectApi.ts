import { Song, VersionInfo, type Workspace } from "@creation-studio/synth";
export type ImportReport = { song: Song; missing: string[]; upgradedFrom?: number };
export type LibraryChoice = { id: string; title: string };
export interface ProjectApi {
  versions(id: string): Promise<VersionInfo[]>;
  saveVersion(id: string, label: string): Promise<VersionInfo>;
  restore(id: string, revision: number, asNew: boolean): Promise<Song>;
  missing(id: string): Promise<string[]>;
  library(): Promise<LibraryChoice[]>;
  relink(id: string, from: string, to: string): Promise<Song>;
  save(id: string, format: "csp" | "cspz", workspace?: Workspace, includeUser?: boolean): Promise<Blob>;
  open(file: File): Promise<ImportReport>;
}
export function createProjectApi(fetcher: typeof fetch = (input, init) => fetch(input, init)): ProjectApi {
  const songPath = (id: string) => `/api/songs/${encodeURIComponent(id)}`;
  async function request(url: string, init?: RequestInit): Promise<Response> {
    const response = await fetcher(url, init);
    if (!response.ok) {
      const body = await response.json().catch(() => undefined) as { error?: string } | undefined;
      throw new Error(body?.error ?? `The studio server answered ${response.status}. Try again.`);
    }
    return response;
  }
  const post = (url: string, body: unknown) => request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return {
    async versions(id) { return VersionInfo.array().parse(await (await request(`${songPath(id)}/versions`)).json()).sort((a, b) => b.revision - a.revision); },
    async saveVersion(id, label) { return VersionInfo.parse(await (await post(`${songPath(id)}/versions`, { label })).json()); },
    async restore(id, revision, asNew) { const result = await (await post(`${songPath(id)}/versions/${revision}/restore`, { asNew })).json() as { song: unknown }; return Song.parse(result.song); },
    async missing(id) { return (await (await request(`${songPath(id)}/missing`)).json() as { missing: string[] }).missing; },
    async library() { const assets = await (await request("/api/assets?limit=1000")).json() as { id: string; title: string; mime: string }[]; return assets.filter((a) => a.mime.startsWith("audio/")); },
    async relink(id, from, to) { const result = await (await post(`${songPath(id)}/relink`, { from, to })).json() as { song: unknown }; return Song.parse(result.song); },
    async save(id, format, workspace, includeUser) { return (await post(`${songPath(id)}/project`, { format, workspace, includeUser })).blob(); },
    async open(file) {
      const zipped = file.name.toLowerCase().endsWith(".cspz");
      if (!zipped && !file.name.toLowerCase().endsWith(".csp")) throw new Error("Open a .csp or .cspz project file.");
      const result = await (await request("/api/songs/import", { method: "POST", headers: { "content-type": zipped ? "application/zip" : "application/json" }, body: file })).json() as ImportReport;
      return { ...result, song: Song.parse(result.song) };
    },
  };
}
export const projectApi = createProjectApi();
export function downloadProject(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob), link = document.createElement("a");
  link.href = url; link.download = filename;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

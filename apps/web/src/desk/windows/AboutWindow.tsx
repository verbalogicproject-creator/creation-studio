import { APP_NAME, BRAND } from "../../brand.ts";
import { CREDITS, LICENCES, versionLine } from "../menu/about.ts";
import "../menu/menu.css";

/** About: the emblem, the version, credits and the licence notices of what ships. */
export function AboutWindow({ version = versionLine() }: { version?: string }) {
  return <div className="desk-help desk-about" aria-label={`About ${APP_NAME}`}>
    <img src={BRAND.emblem} alt={`${APP_NAME} emblem`} />
    <h2>{APP_NAME}</h2>
    <dl><dt>Version</dt><dd>{version}</dd></dl>
    <h2>Credits</h2>
    {CREDITS.map((c) => <p key={c}>{c}</p>)}
    <h2>Licence notices</h2>
    <ul>{LICENCES.map((l) => <li key={l.name}><strong>{l.name}</strong>, {l.licence}. {l.note}</li>)}</ul>
  </div>;
}
